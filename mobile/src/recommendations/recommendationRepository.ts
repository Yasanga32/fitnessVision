/**
 * Versioned, Account-Scoped Local Recommendation Repository (STEP 7.4, Section 9).
 *
 * Persists:
 * - Active weekly training plan
 * - Recommendation preferences (daysPerWeek, preferredTrainingDays, intensityPreference)
 * - Accepted progression IDs
 * - Post-workout user training feedback
 * - Dismissed program IDs
 *
 * Strictly isolated per account namespace (`guest` vs `.account.<accountId>`),
 * completely separate from workout history, profile storage, cloud sync, and
 * research datasets. Recovers safely from corrupted storage without crashing.
 */

import { TrainingDay } from '../types/profile.ts';
import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  DEFAULT_RECOMMENDATION_PREFERENCES,
  PerceivedDifficulty,
  RECOMMENDATION_SCHEMA_VERSION,
  RECOMMENDATION_STORAGE_KEY,
  type RecommendationPreferences,
  type RecommendationStateEnvelope,
  type UserTrainingFeedback,
  type WeeklyTrainingPlan,
} from './recommendationTypes.ts';

const VALID_DAYS = new Set<string>(Object.values(TrainingDay));
const VALID_DIFFICULTIES = new Set<string>(Object.values(PerceivedDifficulty));
const MAX_FEEDBACK_HISTORY = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizePreferences(raw: unknown): RecommendationPreferences {
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_RECOMMENDATION_PREFERENCES,
      preferredTrainingDays: [],
    };
  }
  const daysPerWeek =
    typeof raw.daysPerWeek === 'number' && Number.isFinite(raw.daysPerWeek)
      ? Math.max(1, Math.min(6, Math.floor(raw.daysPerWeek)))
      : DEFAULT_RECOMMENDATION_PREFERENCES.daysPerWeek;

  const preferredTrainingDays = Array.isArray(raw.preferredTrainingDays)
    ? Array.from(
        new Set(
          raw.preferredTrainingDays.filter(
            (d): d is TrainingDay => typeof d === 'string' && VALID_DAYS.has(d),
          ),
        ),
      )
    : [];

  const intensityPreference =
    raw.intensityPreference === 'CONSERVATIVE' ? 'CONSERVATIVE' : 'BALANCED';

  return {
    daysPerWeek,
    preferredTrainingDays,
    intensityPreference,
  };
}

function sanitizeFeedback(raw: unknown): UserTrainingFeedback[] {
  if (!Array.isArray(raw)) return [];
  const valid: UserTrainingFeedback[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.id !== 'string' ||
      typeof item.workoutId !== 'string' ||
      typeof item.recordedAtMs !== 'number' ||
      typeof item.perceivedDifficulty !== 'string' ||
      !VALID_DIFFICULTIES.has(item.perceivedDifficulty)
    ) {
      continue;
    }
    valid.push({
      id: item.id,
      workoutId: item.workoutId,
      programId: typeof item.programId === 'string' ? item.programId : null,
      recordedAtMs: item.recordedAtMs,
      perceivedDifficulty: item.perceivedDifficulty as PerceivedDifficulty,
      rpe1To10:
        typeof item.rpe1To10 === 'number' &&
        item.rpe1To10 >= 1 &&
        item.rpe1To10 <= 10
          ? item.rpe1To10
          : null,
      fatigueLevel1To5:
        typeof item.fatigueLevel1To5 === 'number' &&
        item.fatigueLevel1To5 >= 1 &&
        item.fatigueLevel1To5 <= 5
          ? item.fatigueLevel1To5
          : null,
      sorenessLevel1To5:
        typeof item.sorenessLevel1To5 === 'number' &&
        item.sorenessLevel1To5 >= 1 &&
        item.sorenessLevel1To5 <= 5
          ? item.sorenessLevel1To5
          : null,
      painReported: Boolean(item.painReported),
      userEnteredWeightKg:
        typeof item.userEnteredWeightKg === 'number' &&
        item.userEnteredWeightKg > 0 &&
        item.userEnteredWeightKg <= 200
          ? item.userEnteredWeightKg
          : null,
    });
  }
  return valid
    .sort((a, b) => b.recordedAtMs - a.recordedAtMs)
    .slice(0, MAX_FEEDBACK_HISTORY);
}

function sanitizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0)),
  );
}

function sanitizeGoalSnapshots(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  const clean: Record<string, number> = {};
  for (const [weekIso, val] of Object.entries(raw)) {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(weekIso) &&
      typeof val === 'number' &&
      Number.isFinite(val)
    ) {
      clean[weekIso] = Math.max(1, Math.min(6, Math.floor(val)));
    }
  }
  return clean;
}

export function createDefaultRecommendationEnvelope(
  nowMs: number = Date.now(),
): RecommendationStateEnvelope {
  return {
    schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
    updatedAtMs: nowMs,
    preferences: {
      ...DEFAULT_RECOMMENDATION_PREFERENCES,
      preferredTrainingDays: [],
    },
    activePlan: null,
    weeklyGoalSnapshots: {},
    feedbackHistory: [],
    acceptedProgressionIds: [],
    dismissedProgramIds: [],
  };
}

export interface RecommendationLoadResult {
  ok: boolean;
  state: RecommendationStateEnvelope;
  recoveredFromCorruption: boolean;
  error?: string;
}

export class RecommendationRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;
  private accountNamespace: string | null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(
    storage?: KeyValueStorage,
    clock: () => number = () => Date.now(),
    accountNamespace: string | null = null,
  ) {
    this.storage = storage ?? createDefaultWorkoutStorage();
    this.clock = clock;
    this.accountNamespace = accountNamespace;
  }

  private getKey(): string {
    return this.accountNamespace
      ? `${RECOMMENDATION_STORAGE_KEY}.account.${this.accountNamespace}`
      : RECOMMENDATION_STORAGE_KEY;
  }

  public setAccountNamespace(accountId: string | null): void {
    this.accountNamespace =
      accountId && accountId.trim().length > 0 ? accountId.trim() : null;
  }

  public getAccountNamespace(): string | null {
    return this.accountNamespace;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(task, task);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public async loadState(): Promise<RecommendationLoadResult> {
    try {
      const raw = await this.storage.getItem(this.getKey());
      if (raw === null || raw.trim().length === 0) {
        return {
          ok: true,
          state: createDefaultRecommendationEnvelope(this.clock()),
          recoveredFromCorruption: false,
        };
      }

      const parsed: unknown = JSON.parse(raw);
      if (
        !isRecord(parsed) ||
        parsed.schemaVersion !== RECOMMENDATION_SCHEMA_VERSION
      ) {
        const fallback = createDefaultRecommendationEnvelope(this.clock());
        await this.storage.setItem(this.getKey(), JSON.stringify(fallback));
        return {
          ok: true,
          state: fallback,
          recoveredFromCorruption: true,
          error: 'Corrupted or unsupported recommendation state was safely reset.',
        };
      }

      const activePlan =
        isRecord(parsed.activePlan) &&
        typeof parsed.activePlan.id === 'string' &&
        typeof parsed.activePlan.weekStartIso === 'string' &&
        Array.isArray(parsed.activePlan.days) &&
        parsed.activePlan.days.length === 7
          ? (parsed.activePlan as unknown as WeeklyTrainingPlan)
          : null;

      return {
        ok: true,
        state: {
          schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
          updatedAtMs:
            typeof parsed.updatedAtMs === 'number'
              ? parsed.updatedAtMs
              : this.clock(),
          preferences: sanitizePreferences(parsed.preferences),
          activePlan,
          weeklyGoalSnapshots: sanitizeGoalSnapshots(parsed.weeklyGoalSnapshots),
          feedbackHistory: sanitizeFeedback(parsed.feedbackHistory),
          acceptedProgressionIds: sanitizeStringList(parsed.acceptedProgressionIds),
          dismissedProgramIds: sanitizeStringList(parsed.dismissedProgramIds),
        },
        recoveredFromCorruption: false,
      };
    } catch (err) {
      const fallback = createDefaultRecommendationEnvelope(this.clock());
      return {
        ok: false,
        state: fallback,
        recoveredFromCorruption: true,
        error:
          err instanceof Error
            ? `Failed to load recommendation state: ${err.message}`
            : 'Failed to load recommendation state.',
      };
    }
  }

  public saveState(
    nextState: RecommendationStateEnvelope,
  ): Promise<{ ok: boolean; state: RecommendationStateEnvelope; error?: string }> {
    return this.enqueue(async () => {
      const stamped: RecommendationStateEnvelope = {
        ...nextState,
        schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
        updatedAtMs: this.clock(),
        preferences: sanitizePreferences(nextState.preferences),
        weeklyGoalSnapshots: sanitizeGoalSnapshots(nextState.weeklyGoalSnapshots),
        feedbackHistory: sanitizeFeedback(nextState.feedbackHistory),
        acceptedProgressionIds: sanitizeStringList(
          nextState.acceptedProgressionIds,
        ),
        dismissedProgramIds: sanitizeStringList(nextState.dismissedProgramIds),
      };
      try {
        await this.storage.setItem(this.getKey(), JSON.stringify(stamped));
        return { ok: true, state: stamped };
      } catch (err) {
        return {
          ok: false,
          state: stamped,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to save recommendation state.',
        };
      }
    });
  }

  public resetState(): Promise<{
    ok: boolean;
    state: RecommendationStateEnvelope;
    error?: string;
  }> {
    return this.saveState(createDefaultRecommendationEnvelope(this.clock()));
  }
}
