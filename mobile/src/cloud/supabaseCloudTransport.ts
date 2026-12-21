/**
 * Supabase PostgREST Cloud Sync Transport (STEP 7.3, Sections 4, 6 & 8).
 *
 * Strictly enforces privacy boundaries:
 * - Only syncs `profiles`, `user_preferences`, `workout_sessions`, and
 *   `workout_exercise_sets`.
 * - Explicitly forbids and strips any raw frames, video URIs, MediaPipe
 *   landmarks, research datasets, debug logs, or unfinished recovery snapshots.
 * - Uses idempotent upserts (`on_conflict`) and `deleted_at` tombstones.
 */

import type { UserProfile } from '../types/profile.ts';
import type { WorkoutHistoryEntry, WorkoutSummary } from '../types/workout.ts';
import type { CloudProfileRecord, CloudSyncTransport } from '../types/sync.ts';
import type { FetchLike } from './supabaseAuthRepository.ts';
import type { SupabaseConfig } from './supabaseConfig.ts';

export const FORBIDDEN_CLOUD_PAYLOAD_KEYS = [
  'landmarks',
  'rawFrames',
  'videoUri',
  'frameBuffer',
  'researchDataset',
  'datasetRecordings',
  'unfinishedSession',
  'debugTelemetry',
  'poseFrames',
] as const;

/**
 * Recursively scans a payload object to verify that no forbidden biometric,
 * camera, research-dataset, or unfinished-recovery fields are present.
 */
export function containsForbiddenCloudPayload(value: unknown): string | null {
  if (value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenCloudPayload(item);
      if (hit) return hit;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (
      (FORBIDDEN_CLOUD_PAYLOAD_KEYS as readonly string[]).includes(key)
    ) {
      return key;
    }
    const nested = containsForbiddenCloudPayload(record[key]);
    if (nested) return nested;
  }
  return null;
}

/**
 * Produces a strictly allow-listed WorkoutSummary copy safe for cloud storage.
 */
export function sanitizeWorkoutSummaryForCloud(
  summary: WorkoutSummary,
): WorkoutSummary {
  const sanitized: WorkoutSummary = {
    schemaVersion: summary.schemaVersion,
    workoutId: summary.workoutId,
    name: summary.name.slice(0, 120),
    programId: summary.programId ?? null,
    programName: summary.programName ?? null,
    status: summary.status,
    completionKind: summary.completionKind,
    exercisesCompletedCount: summary.exercisesCompletedCount,
    exercisesSkippedCount: summary.exercisesSkippedCount,
    startedAtMs: summary.startedAtMs,
    finishedAtMs: summary.finishedAtMs,
    totalElapsedMs: summary.totalElapsedMs,
    activeSetDurationMs: summary.activeSetDurationMs,
    restDurationMs: summary.restDurationMs,
    pausedDurationMs: summary.pausedDurationMs,
    totalCompletedSets: summary.totalCompletedSets,
    totalCancelledSets: summary.totalCancelledSets,
    totalReps: summary.totalReps,
    totalHoldDurationSec: summary.totalHoldDurationSec,
    totalManualReps: summary.totalManualReps,
    totalManualHoldDurationSec: summary.totalManualHoldDurationSec,
    repCountDisclaimer: summary.repCountDisclaimer,
    exercises: summary.exercises.map((ex) => ({
      instanceId: ex.instanceId,
      exerciseId: ex.exerciseId,
      displayName: ex.displayName,
      trackingMode: ex.trackingMode,
      selectedSide: ex.selectedSide,
      targetSets: ex.targetSets,
      targetRepsPerSet: ex.targetRepsPerSet,
      targetHoldDurationSec: ex.targetHoldDurationSec,
      completedSetsCount: ex.completedSetsCount,
      cancelledSetsCount: ex.cancelledSetsCount,
      skipped: ex.skipped,
      totalReps: ex.totalReps,
      totalHoldDurationSec: ex.totalHoldDurationSec,
      manualReps: ex.manualReps,
      manualHoldDurationSec: ex.manualHoldDurationSec,
      performanceSummary: ex.performanceSummary ?? null,
      sets: ex.sets.map((s) => ({
        id: s.id,
        setNumber: s.setNumber,
        exerciseInstanceId: s.exerciseInstanceId,
        exerciseId: s.exerciseId,
        trackingMode: s.trackingMode,
        targetReps: s.targetReps,
        actualReps: s.actualReps,
        targetHoldDurationSec: s.targetHoldDurationSec,
        actualHoldDurationSec: s.actualHoldDurationSec,
        selectedSide: s.selectedSide,
        startedAtMs: s.startedAtMs,
        completedAtMs: s.completedAtMs,
        activeDurationMs: s.activeDurationMs,
        status: s.status,
        trackingInterruptions: s.trackingInterruptions,
        isManualCompletion: s.isManualCompletion,
        manualReps: s.manualReps,
        manualHoldDurationSec: s.manualHoldDurationSec,
        repCountDisclaimer: s.repCountDisclaimer,
      })),
    })),
  };

  const forbidden = containsForbiddenCloudPayload(sanitized);
  if (forbidden) {
    throw new Error(`Forbidden cloud sync field detected: ${forbidden}`);
  }
  return sanitized;
}

export const ALLOWED_PROFILE_CLOUD_KEYS = [
  'user_id',
  'local_profile_id',
  'schema_version',
  'display_name',
  'onboarding_status',
  'onboarding_step_index',
  'client_created_at_ms',
  'client_updated_at_ms',
] as const;

export const ALLOWED_PREFERENCES_CLOUD_KEYS = [
  'user_id',
  'schema_version',
  'fitness_goal',
  'experience_level',
  'available_equipment',
  'preferred_duration_min',
  'preferred_training_days',
  'client_updated_at_ms',
] as const;

export const ALLOWED_WORKOUT_SESSION_CLOUD_KEYS = [
  'user_id',
  'client_workout_id',
  'schema_version',
  'name',
  'program_id',
  'program_name',
  'status',
  'completion_kind',
  'exercises_completed_count',
  'exercises_skipped_count',
  'started_at_ms',
  'finished_at_ms',
  'saved_at_ms',
  'total_elapsed_ms',
  'active_set_duration_ms',
  'rest_duration_ms',
  'paused_duration_ms',
  'total_completed_sets',
  'total_cancelled_sets',
  'total_reps',
  'total_hold_duration_sec',
  'total_manual_reps',
  'total_manual_hold_duration_sec',
  'rep_count_disclaimer',
  'summary_payload',
  'deleted_at',
] as const;

/**
 * Verifies that every top-level key in a cloud payload is strictly within the
 * explicit allowlist and contains zero forbidden nested fields.
 */
export function assertCloudPayloadAllowlisted(
  payload: Record<string, unknown>,
  allowedKeys: readonly string[],
): void {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      throw new Error(`Disallowed cloud payload key: ${key}`);
    }
  }
  const forbidden = containsForbiddenCloudPayload(payload);
  if (forbidden) {
    throw new Error(`Forbidden cloud sync field detected: ${forbidden}`);
  }
}

export function buildAllowlistedProfilePayload(
  accountId: string,
  profile: UserProfile,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    user_id: accountId,
    local_profile_id: profile.localProfileId,
    schema_version: profile.schemaVersion,
    display_name: profile.displayName,
    onboarding_status: profile.onboardingStatus,
    onboarding_step_index: profile.onboardingStepIndex,
    client_created_at_ms: profile.createdAtMs,
    client_updated_at_ms: profile.updatedAtMs,
  };
  assertCloudPayloadAllowlisted(payload, ALLOWED_PROFILE_CLOUD_KEYS);
  return payload;
}

export function buildAllowlistedPreferencesPayload(
  accountId: string,
  profile: UserProfile,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    user_id: accountId,
    schema_version: profile.schemaVersion,
    fitness_goal: profile.preferences.fitnessGoal,
    experience_level: profile.preferences.experienceLevel,
    available_equipment: profile.preferences.availableEquipment,
    preferred_duration_min: profile.preferences.preferredDurationMin,
    preferred_training_days: [...profile.preferences.preferredTrainingDays],
    client_updated_at_ms: profile.updatedAtMs,
  };
  assertCloudPayloadAllowlisted(payload, ALLOWED_PREFERENCES_CLOUD_KEYS);
  return payload;
}

export function buildAllowlistedWorkoutSessionPayload(
  accountId: string,
  entry: WorkoutHistoryEntry,
): Record<string, unknown> {
  const safeSummary = sanitizeWorkoutSummaryForCloud(entry.summary);
  const payload: Record<string, unknown> = {
    user_id: accountId,
    client_workout_id: entry.id,
    schema_version: entry.schemaVersion,
    name: safeSummary.name,
    program_id: safeSummary.programId ?? null,
    program_name: safeSummary.programName ?? null,
    status: safeSummary.status,
    completion_kind: safeSummary.completionKind ?? null,
    exercises_completed_count: safeSummary.exercisesCompletedCount ?? 0,
    exercises_skipped_count: safeSummary.exercisesSkippedCount ?? 0,
    started_at_ms: safeSummary.startedAtMs,
    finished_at_ms: safeSummary.finishedAtMs,
    saved_at_ms: entry.savedAtMs,
    total_elapsed_ms: safeSummary.totalElapsedMs,
    active_set_duration_ms: safeSummary.activeSetDurationMs,
    rest_duration_ms: safeSummary.restDurationMs,
    paused_duration_ms: safeSummary.pausedDurationMs,
    total_completed_sets: safeSummary.totalCompletedSets,
    total_cancelled_sets: safeSummary.totalCancelledSets,
    total_reps: safeSummary.totalReps,
    total_hold_duration_sec: safeSummary.totalHoldDurationSec ?? 0,
    total_manual_reps: safeSummary.totalManualReps ?? 0,
    total_manual_hold_duration_sec: safeSummary.totalManualHoldDurationSec ?? 0,
    rep_count_disclaimer: safeSummary.repCountDisclaimer,
    summary_payload: safeSummary,
    deleted_at: null,
  };
  assertCloudPayloadAllowlisted(payload, ALLOWED_WORKOUT_SESSION_CLOUD_KEYS);
  return payload;
}

export class SupabaseCloudTransport implements CloudSyncTransport {
  private readonly config: SupabaseConfig;
  private readonly fetchImpl: FetchLike;

  constructor(config: SupabaseConfig, fetchImpl?: FetchLike) {
    this.config = config;
    this.fetchImpl =
      fetchImpl ??
      ((input, init) =>
        globalThis.fetch(input, init) as Promise<{
          ok: boolean;
          status: number;
          json(): Promise<unknown>;
        }>);
  }

  private headers(accessToken: string, extra?: Record<string, string>) {
    return {
      apikey: this.config.anonKey ?? '',
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(extra ?? {}),
    };
  }

  public async fetchProfile(
    accountId: string,
    accessToken: string,
  ): Promise<CloudProfileRecord | null> {
    if (!this.config.isConfigured || !this.config.url) return null;

    const [profResp, prefResp] = await Promise.all([
      this.fetchImpl(
        `${this.config.url}/rest/v1/profiles?user_id=eq.${encodeURIComponent(accountId)}&select=*&limit=1`,
        { method: 'GET', headers: this.headers(accessToken) },
      ),
      this.fetchImpl(
        `${this.config.url}/rest/v1/user_preferences?user_id=eq.${encodeURIComponent(accountId)}&select=*&limit=1`,
        { method: 'GET', headers: this.headers(accessToken) },
      ),
    ]);

    if (!profResp.ok) {
      throw new Error(`Failed to fetch cloud profile (HTTP ${profResp.status}).`);
    }
    const profRows = (await profResp.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(profRows) || profRows.length === 0) {
      return null;
    }
    const p = profRows[0];
    const prefRows = prefResp.ok
      ? ((await prefResp.json()) as Array<Record<string, unknown>>)
      : [];
    const pref = Array.isArray(prefRows) && prefRows.length > 0 ? prefRows[0] : null;

    return {
      userId: String(p.user_id),
      localProfileId:
        typeof p.local_profile_id === 'string' ? p.local_profile_id : null,
      schemaVersion: Number(p.schema_version ?? 1),
      displayName: typeof p.display_name === 'string' ? p.display_name : null,
      onboardingStatus:
        (p.onboarding_status as UserProfile['onboardingStatus']) ?? 'NOT_STARTED',
      onboardingStepIndex: Number(p.onboarding_step_index ?? 0),
      preferences: {
        fitnessGoal:
          (pref?.fitness_goal as UserProfile['preferences']['fitnessGoal']) ??
          'GENERAL_FITNESS',
        experienceLevel:
          (pref?.experience_level as UserProfile['preferences']['experienceLevel']) ??
          'BEGINNER',
        availableEquipment:
          (pref?.available_equipment as UserProfile['preferences']['availableEquipment']) ??
          'NO_EQUIPMENT',
        preferredDurationMin: (Number(pref?.preferred_duration_min ?? 15) as
          | 10
          | 15
          | 20
          | 30),
        preferredTrainingDays: Array.isArray(pref?.preferred_training_days)
          ? (pref.preferred_training_days as UserProfile['preferences']['preferredTrainingDays'])
          : [],
      },
      createdAtMs: Number(p.client_created_at_ms ?? Date.now()),
      updatedAtMs: Number(p.client_updated_at_ms ?? Date.now()),
    };
  }

  public async upsertProfile(
    accountId: string,
    accessToken: string,
    profile: UserProfile,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.config.isConfigured || !this.config.url) {
      return { ok: false, error: 'Cloud backend is not configured.' };
    }

    const profileBody = buildAllowlistedProfilePayload(accountId, profile);
    const prefBody = buildAllowlistedPreferencesPayload(accountId, profile);

    const [profResp, prefResp] = await Promise.all([
      this.fetchImpl(`${this.config.url}/rest/v1/profiles?on_conflict=user_id`, {
        method: 'POST',
        headers: this.headers(accessToken, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(profileBody),
      }),
      this.fetchImpl(
        `${this.config.url}/rest/v1/user_preferences?on_conflict=user_id`,
        {
          method: 'POST',
          headers: this.headers(accessToken, {
            Prefer: 'resolution=merge-duplicates,return=minimal',
          }),
          body: JSON.stringify(prefBody),
        },
      ),
    ]);

    if (!profResp.ok || !prefResp.ok) {
      return {
        ok: false,
        error: `Cloud profile sync failed (HTTP ${profResp.status}/${prefResp.status}).`,
      };
    }
    return { ok: true };
  }

  public async fetchWorkouts(
    accountId: string,
    accessToken: string,
  ): Promise<{
    ok: boolean;
    entries: WorkoutHistoryEntry[];
    deletedIds: string[];
    error?: string;
  }> {
    if (!this.config.isConfigured || !this.config.url) {
      return {
        ok: false,
        entries: [],
        deletedIds: [],
        error: 'Cloud backend is not configured.',
      };
    }

    const resp = await this.fetchImpl(
      `${this.config.url}/rest/v1/workout_sessions?user_id=eq.${encodeURIComponent(accountId)}&select=client_workout_id,schema_version,saved_at_ms,summary_payload,deleted_at&order=finished_at_ms.desc`,
      { method: 'GET', headers: this.headers(accessToken) },
    );
    if (!resp.ok) {
      return {
        ok: false,
        entries: [],
        deletedIds: [],
        error: `Failed to fetch cloud workouts (HTTP ${resp.status}).`,
      };
    }

    const rows = (await resp.json()) as Array<Record<string, unknown>>;
    const entries: WorkoutHistoryEntry[] = [];
    const deletedIds: string[] = [];

    for (const row of rows) {
      const clientWorkoutId = String(row.client_workout_id ?? '');
      if (!clientWorkoutId) continue;
      if (row.deleted_at !== null && row.deleted_at !== undefined) {
        deletedIds.push(clientWorkoutId);
        continue;
      }
      if (row.summary_payload && typeof row.summary_payload === 'object') {
        entries.push({
          schemaVersion: Number(row.schema_version ?? 1),
          id: clientWorkoutId,
          savedAtMs: Number(row.saved_at_ms ?? Date.now()),
          summary: row.summary_payload as WorkoutSummary,
        });
      }
    }

    return { ok: true, entries, deletedIds };
  }

  public async upsertWorkout(
    accountId: string,
    accessToken: string,
    entry: WorkoutHistoryEntry,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.config.isConfigured || !this.config.url) {
      return { ok: false, error: 'Cloud backend is not configured.' };
    }

    const safeSummary = sanitizeWorkoutSummaryForCloud(entry.summary);
    const sessionBody = buildAllowlistedWorkoutSessionPayload(accountId, entry);

    const resp = await this.fetchImpl(
      `${this.config.url}/rest/v1/workout_sessions?on_conflict=user_id,client_workout_id`,
      {
        method: 'POST',
        headers: this.headers(accessToken, {
          Prefer: 'resolution=merge-duplicates,return=representation',
        }),
        body: JSON.stringify(sessionBody),
      },
    );
    if (!resp.ok) {
      return {
        ok: false,
        error: `Cloud workout session upsert failed (HTTP ${resp.status}).`,
      };
    }

    const rows = (await resp.json().catch(() => [])) as Array<{ id?: string }>;
    const workoutSessionUuid = rows[0]?.id;

    if (workoutSessionUuid) {
      const setRows: Array<Record<string, unknown>> = [];
      safeSummary.exercises.forEach((ex, exerciseOrder) => {
        ex.sets.forEach((s) => {
          setRows.push({
            user_id: accountId,
            workout_session_id: workoutSessionUuid,
            client_set_id: s.id,
            exercise_instance_id: s.exerciseInstanceId,
            exercise_id: s.exerciseId,
            exercise_order: exerciseOrder,
            set_number: s.setNumber,
            tracking_mode: s.trackingMode ?? 'REPETITIONS',
            selected_side: s.selectedSide,
            target_reps: s.targetReps,
            actual_reps: s.actualReps,
            target_hold_duration_sec: s.targetHoldDurationSec ?? 0,
            actual_hold_duration_sec: s.actualHoldDurationSec ?? 0,
            is_manual_completion: Boolean(s.isManualCompletion),
            manual_reps: s.manualReps ?? 0,
            manual_hold_duration_sec: s.manualHoldDurationSec ?? 0,
            status: s.status,
            started_at_ms: s.startedAtMs,
            completed_at_ms: s.completedAtMs,
            active_duration_ms: s.activeDurationMs,
            tracking_interruptions: s.trackingInterruptions,
          });
        });
      });

      if (setRows.length > 0) {
        const setsResp = await this.fetchImpl(
          `${this.config.url}/rest/v1/workout_exercise_sets?on_conflict=user_id,workout_session_id,client_set_id`,
          {
            method: 'POST',
            headers: this.headers(accessToken, {
              Prefer: 'resolution=merge-duplicates,return=minimal',
            }),
            body: JSON.stringify(setRows),
          },
        );
        if (!setsResp.ok) {
          return {
            ok: false,
            error: `Cloud workout sets upsert failed (HTTP ${setsResp.status}).`,
          };
        }
      }
    }

    return { ok: true };
  }

  public async deleteWorkout(
    accountId: string,
    accessToken: string,
    workoutId: string,
    deletedAtMs: number,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.config.isConfigured || !this.config.url) {
      return { ok: false, error: 'Cloud backend is not configured.' };
    }

    // Soft-delete tombstone so stale offline devices never resurrect this workout
    const resp = await this.fetchImpl(
      `${this.config.url}/rest/v1/workout_sessions?user_id=eq.${encodeURIComponent(accountId)}&client_workout_id=eq.${encodeURIComponent(workoutId)}`,
      {
        method: 'PATCH',
        headers: this.headers(accessToken, { Prefer: 'return=minimal' }),
        body: JSON.stringify({
          deleted_at: new Date(deletedAtMs).toISOString(),
        }),
      },
    );
    if (!resp.ok) {
      return {
        ok: false,
        error: `Cloud workout deletion failed (HTTP ${resp.status}).`,
      };
    }
    return { ok: true };
  }
}
