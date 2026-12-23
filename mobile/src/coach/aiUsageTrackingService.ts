/**
 * Account-Scoped AI Usage Tracking & Cost-Control Service.
 *
 * Tracks LLM requests, input/output tokens, and cloud TTS characters per day
 * and per workout. Enforces configurable limits so runaway retries or heavy
 * usage automatically fall back to local coaching instead of spiking API costs.
 */

import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  AI_USAGE_STORAGE_KEY,
  DEFAULT_AI_USAGE_LIMITS,
  type AIUsageCheckResult,
  type AIUsageLimits,
  type AIUsageRecord,
} from './premiumCoachTypes.ts';

function toDayKeyIso(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

function createEmptyUsageRecord(
  dayKeyIso: string,
  workoutId: string | null = null,
  nowMs: number = Date.now(),
): AIUsageRecord {
  return {
    dayKeyIso,
    workoutId,
    workoutCloudRequests: 0,
    dailyCloudRequests: 0,
    dailyInputTokens: 0,
    dailyOutputTokens: 0,
    dailyTtsCharacters: 0,
    updatedAtMs: nowMs,
  };
}

export interface IAIUsageTrackingService {
  getLimits(): AIUsageLimits;
  getUsage(accountId?: string | null, nowMs?: number): Promise<AIUsageRecord>;
  checkCloudCoachAllowance(params: {
    accountId?: string | null;
    workoutId?: string | null;
    nowMs?: number;
  }): Promise<AIUsageCheckResult>;
  checkCloudTtsAllowance(params: {
    accountId?: string | null;
    characters: number;
    nowMs?: number;
  }): Promise<AIUsageCheckResult>;
  recordCloudCoachUsage(params: {
    accountId?: string | null;
    workoutId?: string | null;
    inputTokens: number;
    outputTokens: number;
    nowMs?: number;
  }): Promise<AIUsageRecord>;
  recordCloudTtsUsage(params: {
    accountId?: string | null;
    characters: number;
    nowMs?: number;
  }): Promise<AIUsageRecord>;
}

export class AIUsageTrackingService implements IAIUsageTrackingService {
  private readonly storage: KeyValueStorage;
  private readonly limits: AIUsageLimits;

  constructor(options?: {
    storage?: KeyValueStorage;
    limits?: Partial<AIUsageLimits>;
  }) {
    this.storage = options?.storage ?? createDefaultWorkoutStorage();
    this.limits = { ...DEFAULT_AI_USAGE_LIMITS, ...(options?.limits ?? {}) };
  }

  public getLimits(): AIUsageLimits {
    return { ...this.limits };
  }

  private getKey(accountId?: string | null): string {
    return accountId
      ? `${AI_USAGE_STORAGE_KEY}.account.${accountId}`
      : `${AI_USAGE_STORAGE_KEY}.guest`;
  }

  public async getUsage(
    accountId: string | null = null,
    nowMs: number = Date.now(),
  ): Promise<AIUsageRecord> {
    const today = toDayKeyIso(nowMs);
    try {
      const raw = await this.storage.getItem(this.getKey(accountId));
      if (!raw) return createEmptyUsageRecord(today, null, nowMs);
      const parsed = JSON.parse(raw) as Partial<AIUsageRecord>;
      if (!parsed || parsed.dayKeyIso !== today) {
        return createEmptyUsageRecord(today, null, nowMs);
      }
      return {
        dayKeyIso: today,
        workoutId: typeof parsed.workoutId === 'string' ? parsed.workoutId : null,
        workoutCloudRequests: Math.max(0, Number(parsed.workoutCloudRequests ?? 0)),
        dailyCloudRequests: Math.max(0, Number(parsed.dailyCloudRequests ?? 0)),
        dailyInputTokens: Math.max(0, Number(parsed.dailyInputTokens ?? 0)),
        dailyOutputTokens: Math.max(0, Number(parsed.dailyOutputTokens ?? 0)),
        dailyTtsCharacters: Math.max(0, Number(parsed.dailyTtsCharacters ?? 0)),
        updatedAtMs:
          typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : nowMs,
      };
    } catch {
      return createEmptyUsageRecord(today, null, nowMs);
    }
  }

  private async saveUsage(
    accountId: string | null,
    record: AIUsageRecord,
  ): Promise<void> {
    await this.storage.setItem(this.getKey(accountId), JSON.stringify(record));
  }

  public async checkCloudCoachAllowance(params: {
    accountId?: string | null;
    workoutId?: string | null;
    nowMs?: number;
  }): Promise<AIUsageCheckResult> {
    const nowMs = params.nowMs ?? Date.now();
    const usage = await this.getUsage(params.accountId ?? null, nowMs);
    const sameWorkout =
      params.workoutId != null && usage.workoutId === params.workoutId;
    const workoutCount = sameWorkout ? usage.workoutCloudRequests : 0;

    const remainingWorkout = Math.max(
      0,
      this.limits.maxCloudRequestsPerWorkout - workoutCount,
    );
    const remainingDaily = Math.max(
      0,
      this.limits.maxCloudRequestsPerDay - usage.dailyCloudRequests,
    );
    const remainingTts = Math.max(
      0,
      this.limits.maxTtsCharactersPerDay - usage.dailyTtsCharacters,
    );

    if (remainingWorkout <= 0) {
      return {
        allowed: false,
        reason: 'Per-workout cloud AI coaching limit reached; using local coach.',
        remainingWorkoutRequests: 0,
        remainingDailyRequests: remainingDaily,
        remainingDailyTtsCharacters: remainingTts,
      };
    }

    if (remainingDaily <= 0) {
      return {
        allowed: false,
        reason: 'Daily cloud AI coaching limit reached; using local coach.',
        remainingWorkoutRequests: remainingWorkout,
        remainingDailyRequests: 0,
        remainingDailyTtsCharacters: remainingTts,
      };
    }

    return {
      allowed: true,
      reason: 'Within configured cloud AI usage limits.',
      remainingWorkoutRequests: remainingWorkout,
      remainingDailyRequests: remainingDaily,
      remainingDailyTtsCharacters: remainingTts,
    };
  }

  public async checkCloudTtsAllowance(params: {
    accountId?: string | null;
    characters: number;
    nowMs?: number;
  }): Promise<AIUsageCheckResult> {
    const nowMs = params.nowMs ?? Date.now();
    const usage = await this.getUsage(params.accountId ?? null, nowMs);
    const needed = Math.max(0, Math.floor(params.characters));
    const remainingTts = Math.max(
      0,
      this.limits.maxTtsCharactersPerDay - usage.dailyTtsCharacters,
    );
    const remainingDaily = Math.max(
      0,
      this.limits.maxCloudRequestsPerDay - usage.dailyCloudRequests,
    );
    const remainingWorkout = Math.max(
      0,
      this.limits.maxCloudRequestsPerWorkout - usage.workoutCloudRequests,
    );

    if (needed > remainingTts) {
      return {
        allowed: false,
        reason: 'Daily cloud TTS character budget reached; using local voice.',
        remainingWorkoutRequests: remainingWorkout,
        remainingDailyRequests: remainingDaily,
        remainingDailyTtsCharacters: remainingTts,
      };
    }

    return {
      allowed: true,
      reason: 'Within configured daily cloud TTS budget.',
      remainingWorkoutRequests: remainingWorkout,
      remainingDailyRequests: remainingDaily,
      remainingDailyTtsCharacters: remainingTts,
    };
  }

  public async recordCloudCoachUsage(params: {
    accountId?: string | null;
    workoutId?: string | null;
    inputTokens: number;
    outputTokens: number;
    nowMs?: number;
  }): Promise<AIUsageRecord> {
    const nowMs = params.nowMs ?? Date.now();
    const accountId = params.accountId ?? null;
    const usage = await this.getUsage(accountId, nowMs);
    const sameWorkout =
      params.workoutId != null && usage.workoutId === params.workoutId;

    const updated: AIUsageRecord = {
      ...usage,
      workoutId: params.workoutId ?? usage.workoutId,
      workoutCloudRequests: sameWorkout ? usage.workoutCloudRequests + 1 : 1,
      dailyCloudRequests: usage.dailyCloudRequests + 1,
      dailyInputTokens:
        usage.dailyInputTokens + Math.max(0, Math.round(params.inputTokens)),
      dailyOutputTokens:
        usage.dailyOutputTokens + Math.max(0, Math.round(params.outputTokens)),
      updatedAtMs: nowMs,
    };

    await this.saveUsage(accountId, updated);
    return updated;
  }

  public async recordCloudTtsUsage(params: {
    accountId?: string | null;
    characters: number;
    nowMs?: number;
  }): Promise<AIUsageRecord> {
    const nowMs = params.nowMs ?? Date.now();
    const accountId = params.accountId ?? null;
    const usage = await this.getUsage(accountId, nowMs);

    const updated: AIUsageRecord = {
      ...usage,
      dailyTtsCharacters:
        usage.dailyTtsCharacters + Math.max(0, Math.round(params.characters)),
      updatedAtMs: nowMs,
    };

    await this.saveUsage(accountId, updated);
    return updated;
  }
}
