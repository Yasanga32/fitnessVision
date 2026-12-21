/**
 * Offline-First Cloud Synchronization & Guest-to-Account Migration Service
 * (STEP 7.3, Sections 5, 6, 7 & 8).
 *
 * Guarantees:
 * - Local-first reads & writes: camera tracking and active workouts NEVER block
 *   on network calls.
 * - Per-account isolated persistent sync queues and deletion tombstones.
 * - Account-scoped generation counter: stale async sync responses arriving after
 *   sign-out or account switch are immediately discarded.
 * - Bounded exponential backoff retry + manual retry.
 * - Deterministic profile conflict resolution (never silently overwrites an
 *   existing cloud profile).
 * - User-confirmed, idempotent, retryable guest-to-account migration that never
 *   deletes local data before cloud confirmation.
 * - Never syncs unfinished workout recovery snapshots, raw frames, pose
 *   landmarks, or research datasets.
 */

import {
  OnboardingStatus,
  USER_PROFILE_SCHEMA_VERSION,
  type UserProfile,
} from '../types/profile.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  ProfileConflictStrategy,
  SyncOperationType,
  SyncStatus,
  type CloudProfileRecord,
  type CloudSyncTransport,
  type MigrationSummary,
  type SyncQueueItem,
  type SyncStateSnapshot,
} from '../types/sync.ts';
import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import { sanitizeWorkoutSummaryForCloud } from './supabaseCloudTransport.ts';

const SYNC_QUEUE_KEY_PREFIX = 'fitnessVision.syncQueue.v1.';
const DELETED_TOMBSTONES_KEY_PREFIX = 'fitnessVision.deletedWorkouts.v1.';
const LAST_SYNC_KEY_PREFIX = 'fitnessVision.lastSync.v1.';

const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 300_000; // 5 minutes cap

export function computeBackoffDelayMs(attempts: number): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const raw = BASE_BACKOFF_MS * Math.pow(2, safeAttempts - 1);
  return Math.min(MAX_BACKOFF_MS, raw);
}

/**
 * Deterministic conflict resolution between a local guest/device profile and
 * an existing cloud profile. Never silently overwrites cloud preferences.
 */
export function resolveProfileConflict(
  localProfile: UserProfile,
  cloudProfile: CloudProfileRecord,
  accountId: string,
  strategy: ProfileConflictStrategy = ProfileConflictStrategy.MERGE_PREFER_CLOUD,
): UserProfile {
  if (strategy === ProfileConflictStrategy.KEEP_LOCAL) {
    return {
      ...localProfile,
      accountId,
      updatedAtMs: Math.max(localProfile.updatedAtMs, cloudProfile.updatedAtMs) + 1,
    };
  }

  if (strategy === ProfileConflictStrategy.KEEP_CLOUD) {
    return {
      schemaVersion: USER_PROFILE_SCHEMA_VERSION,
      localProfileId: cloudProfile.localProfileId ?? localProfile.localProfileId,
      accountId,
      displayName: cloudProfile.displayName,
      preferences: {
        ...cloudProfile.preferences,
        preferredTrainingDays: [...cloudProfile.preferences.preferredTrainingDays],
      },
      onboardingStatus: cloudProfile.onboardingStatus,
      onboardingStepIndex: cloudProfile.onboardingStepIndex,
      createdAtMs: Math.min(localProfile.createdAtMs, cloudProfile.createdAtMs),
      updatedAtMs: cloudProfile.updatedAtMs,
    };
  }

  // MERGE_PREFER_CLOUD (default): preserve existing cloud preferences and
  // displayName while retaining COMPLETED onboarding if either side completed it.
  const onboardingCompleted =
    cloudProfile.onboardingStatus === OnboardingStatus.COMPLETED ||
    localProfile.onboardingStatus === OnboardingStatus.COMPLETED;

  return {
    schemaVersion: USER_PROFILE_SCHEMA_VERSION,
    localProfileId: cloudProfile.localProfileId ?? localProfile.localProfileId,
    accountId,
    displayName: cloudProfile.displayName ?? localProfile.displayName,
    preferences: {
      ...cloudProfile.preferences,
      preferredTrainingDays: [...cloudProfile.preferences.preferredTrainingDays],
    },
    onboardingStatus: onboardingCompleted
      ? OnboardingStatus.COMPLETED
      : cloudProfile.onboardingStatus,
    onboardingStepIndex: onboardingCompleted
      ? 5
      : Math.max(cloudProfile.onboardingStepIndex, localProfile.onboardingStepIndex),
    createdAtMs: Math.min(localProfile.createdAtMs, cloudProfile.createdAtMs),
    updatedAtMs: Math.max(localProfile.updatedAtMs, cloudProfile.updatedAtMs),
  };
}

/**
 * Merges local and remote workout history deterministically by `workoutId`
 * while enforcing tombstone deletion precedence so stale devices cannot
 * recreate deleted records.
 */
export function mergeWorkoutHistoryWithTombstones(
  localEntries: readonly WorkoutHistoryEntry[],
  remoteEntries: readonly WorkoutHistoryEntry[],
  deletedIds: ReadonlySet<string>,
): WorkoutHistoryEntry[] {
  const merged = new Map<string, WorkoutHistoryEntry>();

  for (const entry of remoteEntries) {
    if (deletedIds.has(entry.id)) continue;
    merged.set(entry.id, entry);
  }
  for (const entry of localEntries) {
    if (deletedIds.has(entry.id)) continue;
    const existing = merged.get(entry.id);
    if (!existing || entry.savedAtMs > existing.savedAtMs) {
      merged.set(entry.id, entry);
    }
  }

  return Array.from(merged.values()).sort(
    (a, b) => b.summary.finishedAtMs - a.summary.finishedAtMs,
  );
}

export interface CloudSyncServiceOptions {
  transport: CloudSyncTransport;
  storage?: KeyValueStorage;
  clock?: () => number;
}

export class CloudSyncService {
  private readonly transport: CloudSyncTransport;
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;

  private activeAccountId: string | null = null;
  private sessionGeneration = 0;
  private status: SyncStatus = SyncStatus.DISABLED;
  private isOnline = true;
  private lastSyncedAtMs: number | null = null;
  private lastError: string | null = null;
  private pendingCount = 0;
  private isFlushing = false;

  constructor(options: CloudSyncServiceOptions) {
    this.transport = options.transport;
    this.storage = options.storage ?? createDefaultWorkoutStorage();
    this.clock = options.clock ?? (() => Date.now());
  }

  private queueKey(accountId: string): string {
    return `${SYNC_QUEUE_KEY_PREFIX}${accountId}`;
  }

  private tombstoneKey(accountId: string): string {
    return `${DELETED_TOMBSTONES_KEY_PREFIX}${accountId}`;
  }

  private lastSyncKey(accountId: string): string {
    return `${LAST_SYNC_KEY_PREFIX}${accountId}`;
  }

  public getSnapshot(): SyncStateSnapshot {
    return {
      status: this.status,
      accountId: this.activeAccountId,
      pendingCount: this.pendingCount,
      lastSyncedAtMs: this.lastSyncedAtMs,
      lastError: this.lastError,
      isOnline: this.isOnline,
    };
  }

  public setOnline(online: boolean): void {
    this.isOnline = online;
    if (!online && this.activeAccountId) {
      this.status = SyncStatus.OFFLINE;
    } else if (online && this.activeAccountId && this.status === SyncStatus.OFFLINE) {
      this.status = SyncStatus.IDLE;
    }
  }

  /**
   * Switches the active account context and increments `sessionGeneration` so
   * any in-flight sync from a previous account or before sign-out is ignored.
   */
  public async setActiveAccount(accountId: string | null): Promise<SyncStateSnapshot> {
    this.sessionGeneration += 1;
    this.activeAccountId = accountId;
    this.lastError = null;
    this.isFlushing = false;

    if (!accountId) {
      this.status = SyncStatus.DISABLED;
      this.pendingCount = 0;
      this.lastSyncedAtMs = null;
      return this.getSnapshot();
    }

    const [queue, lastSyncRaw] = await Promise.all([
      this.loadQueue(accountId),
      this.storage.getItem(this.lastSyncKey(accountId)),
    ]);
    this.pendingCount = queue.length;
    const parsedLastSync = lastSyncRaw ? Number(lastSyncRaw) : NaN;
    this.lastSyncedAtMs = Number.isFinite(parsedLastSync) ? parsedLastSync : null;
    this.status = this.isOnline
      ? queue.length > 0
        ? SyncStatus.IDLE
        : this.lastSyncedAtMs !== null
          ? SyncStatus.SYNCED
          : SyncStatus.IDLE
      : SyncStatus.OFFLINE;
    return this.getSnapshot();
  }

  public async loadQueue(accountId: string): Promise<SyncQueueItem[]> {
    try {
      const raw = await this.storage.getItem(this.queueKey(accountId));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as SyncQueueItem[]) : [];
    } catch {
      return [];
    }
  }

  private async saveQueue(accountId: string, queue: SyncQueueItem[]): Promise<void> {
    await this.storage.setItem(this.queueKey(accountId), JSON.stringify(queue));
    if (this.activeAccountId === accountId) {
      this.pendingCount = queue.length;
    }
  }

  public async loadTombstones(accountId: string): Promise<Set<string>> {
    try {
      const raw = await this.storage.getItem(this.tombstoneKey(accountId));
      if (!raw) return new Set();
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed)
        ? new Set(parsed.filter((x): x is string => typeof x === 'string'))
        : new Set();
    } catch {
      return new Set();
    }
  }

  private async addTombstone(accountId: string, workoutId: string): Promise<void> {
    const set = await this.loadTombstones(accountId);
    set.add(workoutId);
    await this.storage.setItem(
      this.tombstoneKey(accountId),
      JSON.stringify(Array.from(set)),
    );
  }

  /**
   * Enqueues a local change into the current account's persistent queue.
   * Deduplicates by `(operation, entityId)` so repeated edits coalesce cleanly.
   */
  public async enqueueProfileUpsert(profile: UserProfile): Promise<void> {
    if (!this.activeAccountId) return;
    const accountId = this.activeAccountId;
    const queue = await this.loadQueue(accountId);
    const filtered = queue.filter(
      (item) => item.operation !== SyncOperationType.UPSERT_PROFILE,
    );
    const linkedProfile: UserProfile = { ...profile, accountId };
    filtered.push({
      id: `op_profile_${this.clock()}`,
      accountId,
      operation: SyncOperationType.UPSERT_PROFILE,
      entityId: accountId,
      payload: linkedProfile,
      createdAtMs: this.clock(),
      attempts: 0,
      nextRetryAtMs: 0,
      lastError: null,
    });
    await this.saveQueue(accountId, filtered);
  }

  public async enqueueWorkoutUpsert(entry: WorkoutHistoryEntry): Promise<void> {
    if (!this.activeAccountId) return;
    const accountId = this.activeAccountId;
    const tombstones = await this.loadTombstones(accountId);
    if (tombstones.has(entry.id)) {
      // Never re-upload a workout that has been deleted.
      return;
    }
    const safeEntry: WorkoutHistoryEntry = {
      ...entry,
      summary: sanitizeWorkoutSummaryForCloud(entry.summary),
    };
    const queue = await this.loadQueue(accountId);
    const filtered = queue.filter(
      (item) =>
        !(
          item.entityId === entry.id &&
          item.operation === SyncOperationType.UPSERT_WORKOUT
        ),
    );
    filtered.push({
      id: `op_workout_${entry.id}_${this.clock()}`,
      accountId,
      operation: SyncOperationType.UPSERT_WORKOUT,
      entityId: entry.id,
      payload: safeEntry,
      createdAtMs: this.clock(),
      attempts: 0,
      nextRetryAtMs: 0,
      lastError: null,
    });
    await this.saveQueue(accountId, filtered);
  }

  public async enqueueWorkoutDelete(workoutId: string): Promise<void> {
    if (!this.activeAccountId) return;
    const accountId = this.activeAccountId;
    await this.addTombstone(accountId, workoutId);
    const queue = await this.loadQueue(accountId);
    // Remove any pending upsert for this deleted workout
    const filtered = queue.filter((item) => item.entityId !== workoutId);
    filtered.push({
      id: `op_delete_${workoutId}_${this.clock()}`,
      accountId,
      operation: SyncOperationType.DELETE_WORKOUT,
      entityId: workoutId,
      payload: { workoutId, deletedAtMs: this.clock() },
      createdAtMs: this.clock(),
      attempts: 0,
      nextRetryAtMs: 0,
      lastError: null,
    });
    await this.saveQueue(accountId, filtered);
  }

  /**
   * Flushes pending queued operations for the active account.
   * Respects `forceRetry` (manual retry ignores backoff timer) and discards
   * stale results if the account changes mid-flight.
   */
  public async flushQueue(
    accessToken: string,
    options: { forceRetry?: boolean } = {},
  ): Promise<SyncStateSnapshot> {
    const accountId = this.activeAccountId;
    const generation = this.sessionGeneration;

    if (!accountId) {
      this.status = SyncStatus.DISABLED;
      return this.getSnapshot();
    }
    if (!this.isOnline) {
      this.status = SyncStatus.OFFLINE;
      return this.getSnapshot();
    }
    if (this.isFlushing) {
      return this.getSnapshot();
    }

    this.isFlushing = true;
    this.status = SyncStatus.SYNCING;
    this.lastError = null;

    try {
      const queue = await this.loadQueue(accountId);
      const remaining: SyncQueueItem[] = [];
      let hadError = false;
      let latestError: string | null = null;
      const now = this.clock();

      for (const item of queue) {
        if (this.sessionGeneration !== generation || this.activeAccountId !== accountId) {
          // Account switched or signed out mid-flight — discard stale work!
          return this.getSnapshot();
        }
        if (item.accountId !== accountId) {
          // Defensive cross-account guard
          continue;
        }
        if (!options.forceRetry && item.nextRetryAtMs > now) {
          remaining.push(item);
          continue;
        }

        let res: { ok: boolean; error?: string };
        try {
          if (item.operation === SyncOperationType.UPSERT_PROFILE) {
            res = await this.transport.upsertProfile(
              accountId,
              accessToken,
              item.payload as UserProfile,
            );
          } else if (item.operation === SyncOperationType.UPSERT_WORKOUT) {
            res = await this.transport.upsertWorkout(
              accountId,
              accessToken,
              item.payload as WorkoutHistoryEntry,
            );
          } else {
            const del = item.payload as { workoutId: string; deletedAtMs: number };
            res = await this.transport.deleteWorkout(
              accountId,
              accessToken,
              del.workoutId,
              del.deletedAtMs,
            );
          }
        } catch (err) {
          res = {
            ok: false,
            error: err instanceof Error ? err.message : 'Network error during sync.',
          };
        }

        if (this.sessionGeneration !== generation || this.activeAccountId !== accountId) {
          return this.getSnapshot();
        }

        if (!res.ok) {
          hadError = true;
          latestError = res.error ?? 'Cloud sync operation failed.';
          const nextAttempts = item.attempts + 1;
          remaining.push({
            ...item,
            attempts: nextAttempts,
            nextRetryAtMs: this.clock() + computeBackoffDelayMs(nextAttempts),
            lastError: latestError,
          });
        }
      }

      if (this.sessionGeneration !== generation || this.activeAccountId !== accountId) {
        return this.getSnapshot();
      }

      await this.saveQueue(accountId, remaining);
      if (!hadError) {
        const syncedAt = this.clock();
        this.lastSyncedAtMs = syncedAt;
        await this.storage.setItem(this.lastSyncKey(accountId), String(syncedAt));
        this.status = remaining.length === 0 ? SyncStatus.SYNCED : SyncStatus.IDLE;
        this.lastError = null;
      } else {
        this.status = this.isOnline ? SyncStatus.ERROR : SyncStatus.OFFLINE;
        this.lastError = latestError;
      }
      return this.getSnapshot();
    } finally {
      if (this.sessionGeneration === generation) {
        this.isFlushing = false;
      }
    }
  }

  /**
   * Pulls cloud workouts and merges them with local entries while honoring
   * both local and remote deletion tombstones.
   */
  public async pullAndMergeWorkouts(
    accessToken: string,
    localEntries: readonly WorkoutHistoryEntry[],
  ): Promise<{ ok: boolean; entries: WorkoutHistoryEntry[]; staleIgnored?: boolean; error?: string }> {
    const accountId = this.activeAccountId;
    const generation = this.sessionGeneration;
    if (!accountId) {
      return { ok: false, entries: [...localEntries], error: 'Not signed in.' };
    }

    try {
      const res = await this.transport.fetchWorkouts(accountId, accessToken);
      if (this.sessionGeneration !== generation || this.activeAccountId !== accountId) {
        return { ok: false, entries: [...localEntries], staleIgnored: true };
      }
      if (!res.ok) {
        return { ok: false, entries: [...localEntries], error: res.error };
      }
      const localTombstones = await this.loadTombstones(accountId);
      const combinedTombstones = new Set<string>([
        ...localTombstones,
        ...res.deletedIds,
      ]);
      // Persist remote tombstones locally so deleted workouts never resurrect
      if (combinedTombstones.size > localTombstones.size) {
        await this.storage.setItem(
          this.tombstoneKey(accountId),
          JSON.stringify(Array.from(combinedTombstones)),
        );
      }
      const merged = mergeWorkoutHistoryWithTombstones(
        localEntries,
        res.entries,
        combinedTombstones,
      );
      return { ok: true, entries: merged };
    } catch (err) {
      return {
        ok: false,
        entries: [...localEntries],
        error: err instanceof Error ? err.message : 'Failed to fetch cloud workouts.',
      };
    }
  }

  /**
   * Guest-to-authenticated account migration (Section 5).
   * - Preserves local profile fields and links `localProfileId` -> `accountId`.
   * - Detects existing cloud profile and resolves deterministically without
   *   silently overwriting cloud data.
   * - Migrates local workout history ONLY when `includeWorkoutHistory === true`.
   * - Never deletes local data before cloud confirmation (`localDataPreserved: true`).
   */
  public async migrateGuestDataToAccount(params: {
    accountId: string;
    accessToken: string;
    localProfile: UserProfile;
    localWorkouts: readonly WorkoutHistoryEntry[];
    includeWorkoutHistory: boolean;
    conflictStrategy?: ProfileConflictStrategy;
  }): Promise<MigrationSummary> {
    const {
      accountId,
      accessToken,
      localProfile,
      localWorkouts,
      includeWorkoutHistory,
      conflictStrategy = ProfileConflictStrategy.MERGE_PREFER_CLOUD,
    } = params;

    await this.setActiveAccount(accountId);
    const generation = this.sessionGeneration;

    let cloudProfile: CloudProfileRecord | null = null;
    try {
      cloudProfile = await this.transport.fetchProfile(accountId, accessToken);
    } catch (err) {
      // Offline or error during check: preserve local data and queue profile safely
      const linkedLocal: UserProfile = { ...localProfile, accountId };
      await this.enqueueProfileUpsert(linkedLocal);
      if (includeWorkoutHistory) {
        for (const entry of localWorkouts) {
          await this.enqueueWorkoutUpsert(entry);
        }
      }
      return {
        ok: false,
        accountId,
        profileMigrated: false,
        profileConflictDetected: false,
        resolvedProfile: linkedLocal,
        workoutsQueuedCount: includeWorkoutHistory ? localWorkouts.length : 0,
        workoutsSyncedCount: 0,
        workoutsSkippedCount: includeWorkoutHistory ? 0 : localWorkouts.length,
        localDataPreserved: true,
        error:
          err instanceof Error
            ? `Queued migration for retry: ${err.message}`
            : 'Queued migration for retry.',
      };
    }

    if (this.sessionGeneration !== generation) {
      return {
        ok: false,
        accountId,
        profileMigrated: false,
        profileConflictDetected: false,
        resolvedProfile: localProfile,
        workoutsQueuedCount: 0,
        workoutsSyncedCount: 0,
        workoutsSkippedCount: localWorkouts.length,
        localDataPreserved: true,
        error: 'Account changed during migration.',
      };
    }

    const profileConflictDetected = cloudProfile !== null;
    const resolvedProfile: UserProfile = cloudProfile
      ? resolveProfileConflict(localProfile, cloudProfile, accountId, conflictStrategy)
      : { ...localProfile, accountId };

    // Only push profile up if no cloud profile existed or caller chose KEEP_LOCAL / merged link
    await this.enqueueProfileUpsert(resolvedProfile);

    let workoutsQueuedCount = 0;
    if (includeWorkoutHistory) {
      for (const entry of localWorkouts) {
        await this.enqueueWorkoutUpsert(entry);
        workoutsQueuedCount += 1;
      }
    }

    const beforeQueue = await this.loadQueue(accountId);
    const snapshot = await this.flushQueue(accessToken, { forceRetry: true });
    const afterQueue = await this.loadQueue(accountId);

    const remainingWorkoutOps = afterQueue.filter(
      (i) => i.operation === SyncOperationType.UPSERT_WORKOUT,
    ).length;
    const workoutsSyncedCount = Math.max(
      0,
      workoutsQueuedCount - remainingWorkoutOps,
    );
    const profileRemaining = afterQueue.some(
      (i) => i.operation === SyncOperationType.UPSERT_PROFILE,
    );

    return {
      ok: snapshot.status === SyncStatus.SYNCED || beforeQueue.length === 0,
      accountId,
      profileMigrated: !profileRemaining,
      profileConflictDetected,
      resolvedProfile,
      workoutsQueuedCount,
      workoutsSyncedCount,
      workoutsSkippedCount: includeWorkoutHistory ? 0 : localWorkouts.length,
      localDataPreserved: true,
      error: snapshot.lastError ?? undefined,
    };
  }

  /**
   * Clears sync queue & tombstones for a specific account (used after confirmed
   * account deletion; never touches Guest Mode workout history).
   */
  public async clearAccountSyncState(accountId: string): Promise<void> {
    await Promise.all([
      this.storage.removeItem(this.queueKey(accountId)),
      this.storage.removeItem(this.tombstoneKey(accountId)),
      this.storage.removeItem(this.lastSyncKey(accountId)),
    ]);
    if (this.activeAccountId === accountId) {
      this.pendingCount = 0;
      this.lastSyncedAtMs = null;
    }
  }
}
