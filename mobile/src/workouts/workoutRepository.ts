/**
 * Versioned local workout repository (STEP 6.1.5).
 *
 * Responsibilities:
 * - Persist completed workout history and unfinished workout recovery snapshots.
 * - Validate schema version and data shape before hydration.
 * - Handle missing storage, malformed JSON, unsupported schema versions, and
 *   read/write failures gracefully without crashing or corrupting valid history.
 * - Serialize asynchronous writes via an internal promise queue so older async
 *   writes cannot overwrite newer state.
 * - Keep `saveCompletedWorkout` strictly idempotent (no duplicate workout IDs).
 * - Never persist raw video, images, landmark frames, or squat telemetry.
 */

import {
  RestTimerStatus,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSessionStatus,
  WorkoutSetStatus,
} from '../types/workout.ts';
import type {
  WorkoutHistoryEntry,
  WorkoutSession,
  WorkoutSummary,
} from '../types/workout.ts';
import { createDefaultWorkoutStorage } from './workoutStorage.ts';
import type { KeyValueStorage } from './workoutStorage.ts';
import { devPerformanceDiagnostics } from '../diagnostics/performanceDiagnostics.ts';

export const WORKOUT_HISTORY_STORAGE_KEY = 'fitnessVision.workoutHistory.v1';
export const UNFINISHED_WORKOUT_STORAGE_KEY = 'fitnessVision.unfinishedWorkout.v1';

export interface WorkoutHistoryEnvelope {
  schemaVersion: number;
  updatedAtMs: number;
  entries: WorkoutHistoryEntry[];
}

export interface UnfinishedWorkoutEnvelope {
  schemaVersion: number;
  savedAtMs: number;
  session: WorkoutSession;
}

export interface RepositoryLoadHistoryResult {
  ok: boolean;
  entries: WorkoutHistoryEntry[];
  error?: string;
  corruptDataDetected?: boolean;
  unsupportedSchemaVersion?: number;
}

export interface RepositoryLoadUnfinishedResult {
  ok: boolean;
  session: WorkoutSession | null;
  error?: string;
  corruptDataDetected?: boolean;
  unsupportedSchemaVersion?: number;
}

export interface RepositoryWriteResult {
  ok: boolean;
  alreadyExists?: boolean;
  error?: string;
}

export interface RepositoryStartupReconciliationResult {
  history: RepositoryLoadHistoryResult;
  unfinished: RepositoryLoadUnfinishedResult;
  reconciledStaleUnfinishedId: string | null;
}

export interface WorkoutRepositoryOptions {
  storage?: KeyValueStorage;
  clock?: () => number;
  /** Optional authenticated account namespace; null/omitted uses Guest Mode keys. */
  accountNamespace?: string | null;
}

const VALID_SESSION_STATUSES = new Set<string>(Object.values(WorkoutSessionStatus));
const VALID_SET_STATUSES = new Set<string>(Object.values(WorkoutSetStatus));
const VALID_REST_STATUSES = new Set<string>(Object.values(RestTimerStatus));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNonNeg(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isValidWorkoutSet(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    isFiniteNonNeg(value.setNumber) &&
    typeof value.exerciseInstanceId === 'string' &&
    typeof value.exerciseId === 'string' &&
    isFiniteNonNeg(value.targetReps) &&
    isFiniteNonNeg(value.actualReps) &&
    (value.selectedSide === null ||
      value.selectedSide === 'LEFT' ||
      value.selectedSide === 'RIGHT') &&
    typeof value.status === 'string' &&
    VALID_SET_STATUSES.has(value.status) &&
    isFiniteNonNeg(value.activeDurationMs) &&
    isFiniteNonNeg(value.trackingInterruptions)
  );
}

function isValidPerformanceSummary(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (!isRecord(value)) return false;
  return (
    typeof value.exerciseId === 'string' &&
    isFiniteNonNeg(value.completedCyclesCount) &&
    isFiniteNonNeg(value.incompleteCyclesCount) &&
    isFiniteNonNeg(value.totalTrackingInterruptions) &&
    isFiniteNonNeg(value.overallMeasurementAvailabilityRatio)
  );
}

function isValidWorkoutSummary(value: unknown): value is WorkoutSummary {
  if (!isRecord(value)) return false;
  if (
    value.schemaVersion !== WORKOUT_SCHEMA_VERSION ||
    typeof value.workoutId !== 'string' ||
    value.workoutId.length === 0 ||
    typeof value.name !== 'string' ||
    (value.status !== 'COMPLETED' && value.status !== 'CANCELLED') ||
    !isFiniteNonNeg(value.startedAtMs) ||
    !isFiniteNonNeg(value.finishedAtMs) ||
    !isFiniteNonNeg(value.totalElapsedMs) ||
    !isFiniteNonNeg(value.activeSetDurationMs) ||
    !isFiniteNonNeg(value.restDurationMs) ||
    !isFiniteNonNeg(value.pausedDurationMs) ||
    !isFiniteNonNeg(value.totalCompletedSets) ||
    !isFiniteNonNeg(value.totalCancelledSets) ||
    !isFiniteNonNeg(value.totalReps) ||
    !Array.isArray(value.exercises)
  ) {
    return false;
  }

  for (const ex of value.exercises) {
    if (
      !isRecord(ex) ||
      typeof ex.instanceId !== 'string' ||
      typeof ex.exerciseId !== 'string' ||
      typeof ex.displayName !== 'string' ||
      !isFiniteNonNeg(ex.completedSetsCount) ||
      !isFiniteNonNeg(ex.totalReps) ||
      !Array.isArray(ex.sets) ||
      !ex.sets.every(isValidWorkoutSet) ||
      !isValidPerformanceSummary(ex.performanceSummary)
    ) {
      return false;
    }
  }

  return true;
}

function isValidHistoryEntry(value: unknown): value is WorkoutHistoryEntry {
  if (!isRecord(value)) return false;
  return (
    value.schemaVersion === WORKOUT_SCHEMA_VERSION &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    isFiniteNonNeg(value.savedAtMs) &&
    isValidWorkoutSummary(value.summary)
  );
}

function isValidWorkoutSession(value: unknown): value is WorkoutSession {
  if (!isRecord(value)) return false;
  if (
    value.schemaVersion !== WORKOUT_SCHEMA_VERSION ||
    typeof value.id !== 'string' ||
    value.id.length === 0 ||
    typeof value.name !== 'string' ||
    typeof value.status !== 'string' ||
    !VALID_SESSION_STATUSES.has(value.status) ||
    !isFiniteNonNeg(value.createdAtMs) ||
    typeof value.activeExerciseIndex !== 'number' ||
    !Number.isInteger(value.activeExerciseIndex) ||
    value.activeExerciseIndex < 0 ||
    !Array.isArray(value.exercises) ||
    !Array.isArray(value.completedSets) ||
    !Array.isArray(value.cancelledSets) ||
    !isFiniteNonNeg(value.totalReps) ||
    !isRecord(value.durations) ||
    !isFiniteNonNeg(value.durations.totalElapsedMs) ||
    !isFiniteNonNeg(value.durations.activeSetDurationMs) ||
    !isFiniteNonNeg(value.durations.restDurationMs) ||
    !isFiniteNonNeg(value.durations.pausedDurationMs) ||
    !isRecord(value.restTimer) ||
    typeof value.restTimer.status !== 'string' ||
    !VALID_REST_STATUSES.has(value.restTimer.status)
  ) {
    return false;
  }

  if (value.activeSet !== null && !isValidWorkoutSet(value.activeSet)) {
    return false;
  }
  if (!value.completedSets.every(isValidWorkoutSet)) {
    return false;
  }
  if (!value.cancelledSets.every(isValidWorkoutSet)) {
    return false;
  }

  for (const ex of value.exercises) {
    if (
      !isRecord(ex) ||
      typeof ex.instanceId !== 'string' ||
      typeof ex.exerciseId !== 'string' ||
      typeof ex.displayName !== 'string' ||
      !isFiniteNonNeg(ex.targetSets) ||
      !isFiniteNonNeg(ex.targetRepsPerSet) ||
      !isFiniteNonNeg(ex.restDurationSec) ||
      !Array.isArray(ex.completedSets) ||
      !ex.completedSets.every(isValidWorkoutSet)
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Migration hook for future schema versions.
 * Currently only schema v1 exists; future versions can transform older
 * envelopes here before hydration.
 */
export function migrateWorkoutHistoryEnvelope(
  raw: Record<string, unknown>,
): { supported: boolean; envelope?: WorkoutHistoryEnvelope; foundVersion?: number } {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : NaN;
  if (version === WORKOUT_SCHEMA_VERSION) {
    if (!Array.isArray(raw.entries)) {
      return { supported: false, foundVersion: version };
    }
    const validEntries = raw.entries.filter(isValidHistoryEntry);
    return {
      supported: true,
      envelope: {
        schemaVersion: WORKOUT_SCHEMA_VERSION,
        updatedAtMs: isFiniteNonNeg(raw.updatedAtMs) ? raw.updatedAtMs : 0,
        entries: validEntries,
      },
    };
  }
  return {
    supported: false,
    foundVersion: Number.isFinite(version) ? version : undefined,
  };
}

function sortHistoryReverseChronological(
  entries: WorkoutHistoryEntry[],
): WorkoutHistoryEntry[] {
  return [...entries].sort((a, b) => {
    const finishDiff = b.summary.finishedAtMs - a.summary.finishedAtMs;
    if (finishDiff !== 0) {
      return finishDiff;
    }
    return b.savedAtMs - a.savedAtMs;
  });
}

export class WorkoutRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;
  private accountNamespace: string | null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: WorkoutRepositoryOptions = {}) {
    this.storage = options.storage ?? createDefaultWorkoutStorage();
    this.clock = options.clock ?? (() => Date.now());
    this.accountNamespace = options.accountNamespace ?? null;
  }

  private historyKey(): string {
    return this.accountNamespace
      ? `${WORKOUT_HISTORY_STORAGE_KEY}.account.${this.accountNamespace}`
      : WORKOUT_HISTORY_STORAGE_KEY;
  }

  private unfinishedKey(): string {
    return this.accountNamespace
      ? `${UNFINISHED_WORKOUT_STORAGE_KEY}.account.${this.accountNamespace}`
      : UNFINISHED_WORKOUT_STORAGE_KEY;
  }

  public setAccountNamespace(accountId: string | null): void {
    this.accountNamespace =
      accountId && accountId.trim().length > 0 ? accountId.trim() : null;
  }

  public getAccountNamespace(): string | null {
    return this.accountNamespace;
  }

  public getStorageInfo(): { backendName: string; isPersistent: boolean } {
    return {
      backendName: this.storage.backendName,
      isPersistent: this.storage.isPersistent,
    };
  }

  /**
   * Serializes all write operations so slower earlier writes cannot overwrite
   * newer state.
   */
  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(task, task);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  // -------------------------------------------------------------------------
  // Completed Workout History
  // -------------------------------------------------------------------------

  public async loadWorkoutHistory(): Promise<RepositoryLoadHistoryResult> {
    const t0 = performance.now();
    try {
      const rawText = await this.storage.getItem(this.historyKey());
      devPerformanceDiagnostics.recordStorageReadMs(performance.now() - t0);
      if (rawText === null || rawText.trim().length === 0) {
        return { ok: true, entries: [] };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return {
          ok: false,
          entries: [],
          corruptDataDetected: true,
          error: 'Stored workout history JSON is malformed.',
        };
      }

      if (!isRecord(parsed)) {
        return {
          ok: false,
          entries: [],
          corruptDataDetected: true,
          error: 'Stored workout history root is not an object.',
        };
      }

      const migrated = migrateWorkoutHistoryEnvelope(parsed);
      if (!migrated.supported || !migrated.envelope) {
        return {
          ok: false,
          entries: [],
          unsupportedSchemaVersion: migrated.foundVersion,
          error: `Unsupported workout history schema version: ${String(migrated.foundVersion)}.`,
        };
      }

      // Deduplicate by workoutId defensively while preserving newest copy
      const dedupMap = new Map<string, WorkoutHistoryEntry>();
      for (const entry of migrated.envelope.entries) {
        if (!dedupMap.has(entry.id)) {
          dedupMap.set(entry.id, entry);
        }
      }

      return {
        ok: true,
        entries: sortHistoryReverseChronological(Array.from(dedupMap.values())),
      };
    } catch (err) {
      return {
        ok: false,
        entries: [],
        error: err instanceof Error ? err.message : 'Failed to read workout history.',
      };
    }
  }

  /**
   * Saves a completed workout summary idempotently (duplicate workoutIds are
   * ignored) and clears any matching unfinished snapshot.
   */
  public saveCompletedWorkout(summary: WorkoutSummary): Promise<RepositoryWriteResult> {
    return this.enqueueWrite(async () => {
      if (!isValidWorkoutSummary(summary)) {
        return {
          ok: false,
          error: 'Workout summary failed validation before persistence.',
        };
      }

      try {
        const tWriteStart = performance.now();
        const existingResult = await this.loadWorkoutHistory();
        if (
          !existingResult.ok &&
          !existingResult.corruptDataDetected &&
          existingResult.unsupportedSchemaVersion === undefined
        ) {
          return {
            ok: false,
            error:
              existingResult.error ??
              'Aborted save to avoid overwriting history after storage read failure.',
          };
        }
        const existingEntries = existingResult.ok ? existingResult.entries : [];

        if (existingEntries.some((e) => e.id === summary.workoutId)) {
          await this.clearUnfinishedSnapshotIfMatching(summary.workoutId);
          return { ok: true, alreadyExists: true };
        }

        const now = this.clock();
        const newEntry: WorkoutHistoryEntry = {
          schemaVersion: WORKOUT_SCHEMA_VERSION,
          id: summary.workoutId,
          summary,
          savedAtMs: now,
        };

        const updatedEntries = sortHistoryReverseChronological([
          newEntry,
          ...existingEntries,
        ]);

        const envelope: WorkoutHistoryEnvelope = {
          schemaVersion: WORKOUT_SCHEMA_VERSION,
          updatedAtMs: now,
          entries: updatedEntries,
        };

        await this.storage.setItem(
          this.historyKey(),
          JSON.stringify(envelope),
        );
        await this.clearUnfinishedSnapshotIfMatching(summary.workoutId);
        devPerformanceDiagnostics.recordStorageWriteMs(
          performance.now() - tWriteStart,
        );

        return { ok: true, alreadyExists: false };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to save completed workout.',
        };
      }
    });
  }

  public deleteWorkout(workoutId: string): Promise<RepositoryWriteResult> {
    return this.enqueueWrite(async () => {
      try {
        const loaded = await this.loadWorkoutHistory();
        if (!loaded.ok) {
          return { ok: false, error: loaded.error };
        }
        const filtered = loaded.entries.filter((e) => e.id !== workoutId);
        const envelope: WorkoutHistoryEnvelope = {
          schemaVersion: WORKOUT_SCHEMA_VERSION,
          updatedAtMs: this.clock(),
          entries: filtered,
        };
        await this.storage.setItem(
          this.historyKey(),
          JSON.stringify(envelope),
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete workout.',
        };
      }
    });
  }

  // -------------------------------------------------------------------------
  // Unfinished Workout Recovery Snapshots
  // -------------------------------------------------------------------------

  public saveUnfinishedWorkout(session: WorkoutSession): Promise<RepositoryWriteResult> {
    return this.enqueueWrite(async () => {
      if (
        session.status === WorkoutSessionStatus.COMPLETED ||
        session.status === WorkoutSessionStatus.CANCELLED
      ) {
        return {
          ok: false,
          error: 'Completed or cancelled workouts cannot be saved as unfinished.',
        };
      }

      if (!isValidWorkoutSession(session)) {
        return {
          ok: false,
          error: 'Unfinished workout snapshot failed validation.',
        };
      }

      try {
        const envelope: UnfinishedWorkoutEnvelope = {
          schemaVersion: WORKOUT_SCHEMA_VERSION,
          savedAtMs: this.clock(),
          session,
        };
        await this.storage.setItem(
          this.unfinishedKey(),
          JSON.stringify(envelope),
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to save unfinished workout snapshot.',
        };
      }
    });
  }

  public async loadUnfinishedWorkout(): Promise<RepositoryLoadUnfinishedResult> {
    try {
      const rawText = await this.storage.getItem(this.unfinishedKey());
      if (rawText === null || rawText.trim().length === 0) {
        return { ok: true, session: null };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return {
          ok: false,
          session: null,
          corruptDataDetected: true,
          error: 'Unfinished workout snapshot JSON is malformed.',
        };
      }

      if (!isRecord(parsed)) {
        return {
          ok: false,
          session: null,
          corruptDataDetected: true,
          error: 'Unfinished workout snapshot root is not an object.',
        };
      }

      if (parsed.schemaVersion !== WORKOUT_SCHEMA_VERSION) {
        const found =
          typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : undefined;
        return {
          ok: false,
          session: null,
          unsupportedSchemaVersion: found,
          error: `Unsupported unfinished workout schema version: ${String(found)}.`,
        };
      }

      if (!isValidWorkoutSession(parsed.session)) {
        return {
          ok: false,
          session: null,
          corruptDataDetected: true,
          error: 'Unfinished workout snapshot failed structural validation.',
        };
      }

      if (
        parsed.session.status === WorkoutSessionStatus.COMPLETED ||
        parsed.session.status === WorkoutSessionStatus.CANCELLED
      ) {
        return { ok: true, session: null };
      }

      return { ok: true, session: parsed.session };
    } catch (err) {
      return {
        ok: false,
        session: null,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to read unfinished workout snapshot.',
      };
    }
  }

  public clearUnfinishedWorkout(): Promise<RepositoryWriteResult> {
    return this.enqueueWrite(async () => {
      try {
        await this.storage.removeItem(this.unfinishedKey());
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to clear unfinished workout snapshot.',
        };
      }
    });
  }

  /**
   * Loads completed history and unfinished workout snapshot on startup,
   * reconciling any interrupted finalization where the completed workout was
   * already persisted to history before the unfinished snapshot could be deleted.
   */
  public async reconcileStartupState(): Promise<RepositoryStartupReconciliationResult> {
    const [history, unfinished] = await Promise.all([
      this.loadWorkoutHistory(),
      this.loadUnfinishedWorkout(),
    ]);

    if (
      history.ok &&
      unfinished.ok &&
      unfinished.session !== null &&
      history.entries.some((entry) => entry.id === unfinished.session!.id)
    ) {
      const staleId = unfinished.session.id;
      await this.clearUnfinishedWorkout();
      return {
        history,
        unfinished: { ok: true, session: null },
        reconciledStaleUnfinishedId: staleId,
      };
    }

    return {
      history,
      unfinished,
      reconciledStaleUnfinishedId: null,
    };
  }

  private async clearUnfinishedSnapshotIfMatching(workoutId: string): Promise<void> {
    try {
      const current = await this.loadUnfinishedWorkout();
      if (current.ok && current.session && current.session.id === workoutId) {
        await this.storage.removeItem(this.unfinishedKey());
      }
    } catch {
      // Do not fail history save if clearing an unrelated/corrupt snapshot fails.
    }
  }
}
