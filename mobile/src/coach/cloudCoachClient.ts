/**
 * Cloud AI Coach Client, Compact Payload Builders & Strict Schema Validators.
 *
 * Security & Cost Guarantees:
 * - NEVER hardcodes LLM API keys in the mobile client.
 * - Routes requests ONLY to the authenticated backend endpoint (`EXPO_PUBLIC_AI_COACH_ENDPOINT`
 *   or `<EXPO_PUBLIC_SUPABASE_URL>/functions/v1/ai-coach`).
 * - Sends ONLY compact structured JSON metrics (zero raw camera frames or video).
 * - Deduplicates identical concurrent/recent requests to prevent double billing.
 * - Treats every cloud response as untrusted input and validates strictly before use.
 */

import type {
  BetweenSetSummaryPayload,
  CloudCoachPriority,
  CloudCoachStructuredResponse,
  CloudCoachTone,
  CoachingStyle,
  CoachId,
  DetectedSetIssue,
  PostWorkoutAiSummaryPayload,
  PostWorkoutAiSummaryResponse,
  PostWorkoutComparisonMetric,
  PostWorkoutExerciseMetric,
} from './premiumCoachTypes.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';

export const AI_COACH_SYSTEM_PROMPT = `You are a professional, supportive AI fitness coach.

Your task is to explain structured workout performance data in a concise and natural conversational style.

Follow the user's selected coaching personality and language.

Use only the metrics and detected issues provided in the input data.

Never invent form errors, completed repetitions, injuries, exercise history, or performance statistics.

Acknowledge uncertainty when pose detection confidence is insufficient.

Keep between-set coaching concise, preferably under 40 words.

Provide constructive, practical feedback without shaming or discouraging the user.

Avoid medical diagnoses, unsafe exercise instructions, or encouraging users to exercise through pain.

Return valid structured JSON according to the required response schema.`;

export interface CloudCoachBackendConfig {
  endpointUrl: string | null;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  isConfigured: boolean;
}

export function resolveCloudCoachConfig(
  env: Record<string, string | undefined> =
    (typeof process !== 'undefined' ? process.env : {}) ?? {},
): CloudCoachBackendConfig {
  const explicitEndpoint = env.EXPO_PUBLIC_AI_COACH_ENDPOINT?.trim() || null;
  const supabaseUrl = env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '') || null;
  const endpointUrl =
    explicitEndpoint ??
    (supabaseUrl ? `${supabaseUrl}/functions/v1/ai-coach` : null);
  const model =
    env.EXPO_PUBLIC_AI_COACH_MODEL?.trim() || 'gemini-2.5-flash-lite';

  return {
    endpointUrl,
    model,
    timeoutMs: 8000,
    maxOutputTokens: 140,
    isConfigured: endpointUrl !== null,
  };
}

// ---------------------------------------------------------------------------
// 1. Compact Structured JSON Summary Builders (Zero Video, Zero Invented Data)
// ---------------------------------------------------------------------------

export function buildBetweenSetSummaryPayload(params: {
  exercise: string;
  setNumber: number;
  targetReps: number;
  completedReps: number;
  holdDurationSec?: number;
  formScore?: number | null;
  averagePeakAngle?: number | null;
  trackingConfidence?: 'high' | 'moderate' | 'low';
  issues?: DetectedSetIssue[];
  coachId: CoachId;
  style: CoachingStyle;
  language: string;
}): BetweenSetSummaryPayload {
  const payload: BetweenSetSummaryPayload = {
    exercise: params.exercise,
    set_number: Math.max(1, Math.round(params.setNumber)),
    target_reps: Math.max(0, Math.round(params.targetReps)),
    completed_reps: Math.max(0, Math.round(params.completedReps)),
    form_score:
      typeof params.formScore === 'number' && Number.isFinite(params.formScore)
        ? Math.max(0, Math.min(100, Math.round(params.formScore)))
        : null,
    average_peak_angle:
      typeof params.averagePeakAngle === 'number' &&
      Number.isFinite(params.averagePeakAngle)
        ? Math.round(params.averagePeakAngle)
        : null,
    tracking_confidence: params.trackingConfidence ?? 'moderate',
    issues: (params.issues ?? []).slice(0, 5).map((issue) => ({
      type: String(issue.type).slice(0, 64),
      affected_reps: issue.affected_reps
        .filter((r) => Number.isInteger(r) && r > 0)
        .slice(0, 20),
    })),
    coach_preferences: {
      coach_id: params.coachId,
      style: params.style,
      language: params.language || 'en',
    },
  };

  if (
    typeof params.holdDurationSec === 'number' &&
    Number.isFinite(params.holdDurationSec) &&
    params.holdDurationSec > 0
  ) {
    payload.hold_duration_sec = Math.round(params.holdDurationSec * 10) / 10;
  }

  return payload;
}

export function buildPostWorkoutSummaryPayload(params: {
  workout: WorkoutHistoryEntry;
  previousComparableWorkout?: WorkoutHistoryEntry | null;
  coachId: CoachId;
  style: CoachingStyle;
  language: string;
}): PostWorkoutAiSummaryPayload {
  const { workout, previousComparableWorkout } = params;
  const s = workout.summary;
  const exercises: PostWorkoutExerciseMetric[] = s.exercises.map((ex) => ({
    exercise: ex.exerciseId,
    completed_sets: ex.completedSetsCount,
    completed_reps: ex.totalReps,
    hold_duration_sec: Math.round(ex.totalHoldDurationSec ?? 0),
    average_form_score: null,
    top_issues: [],
  }));

  let previousComparison: PostWorkoutComparisonMetric | null = null;
  if (previousComparableWorkout) {
    const prevS = previousComparableWorkout.summary;
    const prevReps = prevS.totalReps;
    previousComparison = {
      previous_workout_date_iso: new Date(prevS.finishedAtMs)
        .toISOString()
        .slice(0, 10),
      previous_total_reps: prevReps,
      previous_total_sets: prevS.totalCompletedSets,
      rep_delta: s.totalReps - prevReps,
    };
  }

  const totalWork = s.totalReps + (s.totalHoldDurationSec ?? 0);
  const trackingConfidence: 'high' | 'moderate' | 'low' =
    totalWork === 0 ? 'low' : s.totalCompletedSets >= 2 ? 'high' : 'moderate';

  return {
    workout_id: workout.id,
    workout_name: s.name,
    duration_sec: Math.max(0, Math.round(s.totalElapsedMs / 1000)),
    total_sets: s.totalCompletedSets,
    total_reps: s.totalReps,
    overall_form_score: null,
    tracking_confidence: trackingConfidence,
    exercises,
    most_frequent_issues: [],
    previous_comparison: previousComparison,
    coach_preferences: {
      coach_id: params.coachId,
      style: params.style,
      language: params.language || 'en',
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Strict Untrusted Response Schema Validation
// ---------------------------------------------------------------------------

const VALID_TONES = new Set<CloudCoachTone>([
  'encouraging',
  'supportive',
  'focused',
  'neutral',
]);
const VALID_PRIORITIES = new Set<CloudCoachPriority>([
  'safety',
  'high',
  'normal',
  'low',
]);

function sanitizeCoachText(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 3 || trimmed.length > maxLength) return null;
  // Guard against unsafe medical claims or pushing through pain
  if (/\b(diagnos(e|is)|prescrib(e|ed)|push through (sharp )?pain)\b/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function validateBetweenSetCoachResponse(
  raw: unknown,
): CloudCoachStructuredResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const message = sanitizeCoachText(obj.message, 320);
  if (!message) return null;

  const tone =
    typeof obj.tone === 'string' && VALID_TONES.has(obj.tone as CloudCoachTone)
      ? (obj.tone as CloudCoachTone)
      : 'supportive';

  const priority =
    typeof obj.priority === 'string' &&
    VALID_PRIORITIES.has(obj.priority as CloudCoachPriority)
      ? (obj.priority as CloudCoachPriority)
      : 'normal';

  const detectedIssue =
    typeof obj.detected_issue === 'string' && obj.detected_issue.trim().length > 0
      ? obj.detected_issue.trim().slice(0, 64)
      : null;

  return {
    message,
    tone,
    priority,
    detected_issue: detectedIssue,
    provider_kind: 'CLOUD_LLM',
    model: typeof obj.model === 'string' ? obj.model : undefined,
    input_tokens:
      typeof obj.input_tokens === 'number' ? obj.input_tokens : undefined,
    output_tokens:
      typeof obj.output_tokens === 'number' ? obj.output_tokens : undefined,
  };
}

export function validatePostWorkoutAiSummaryResponse(
  raw: unknown,
): PostWorkoutAiSummaryResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const headline = sanitizeCoachText(obj.headline, 120);
  const summaryMessage = sanitizeCoachText(obj.summary_message, 600);
  const nextRec = sanitizeCoachText(obj.next_session_recommendation, 260);
  if (!headline || !summaryMessage || !nextRec) return null;

  const rawHighlights = Array.isArray(obj.highlights) ? obj.highlights : [];
  const highlights = rawHighlights
    .map((item) => sanitizeCoachText(item, 140))
    .filter((item): item is string => item !== null)
    .slice(0, 4);

  const tone =
    typeof obj.tone === 'string' && VALID_TONES.has(obj.tone as CloudCoachTone)
      ? (obj.tone as CloudCoachTone)
      : 'supportive';

  return {
    headline,
    summary_message: summaryMessage,
    highlights,
    next_session_recommendation: nextRec,
    tone,
    provider_kind: 'CLOUD_LLM',
    model: typeof obj.model === 'string' ? obj.model : undefined,
    input_tokens:
      typeof obj.input_tokens === 'number' ? obj.input_tokens : undefined,
    output_tokens:
      typeof obj.output_tokens === 'number' ? obj.output_tokens : undefined,
  };
}

// ---------------------------------------------------------------------------
// 3. Authenticated Backend HTTP Client with Deduplication & Caching
// ---------------------------------------------------------------------------

export type CloudFetchLike = (
  url: string,
  init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export interface CloudCoachClientOptions {
  config?: CloudCoachBackendConfig;
  getAccessToken?: () => Promise<string | null>;
  fetchFn?: CloudFetchLike;
  maxCacheEntries?: number;
}

export class CloudCoachClient {
  private readonly config: CloudCoachBackendConfig;
  private readonly getAccessToken: () => Promise<string | null>;
  private readonly fetchFn: CloudFetchLike | null;
  private readonly maxCacheEntries: number;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly responseCache = new Map<string, unknown>();

  constructor(options: CloudCoachClientOptions = {}) {
    this.config = options.config ?? resolveCloudCoachConfig();
    this.getAccessToken = options.getAccessToken ?? (async () => null);
    this.fetchFn =
      options.fetchFn ??
      (typeof fetch === 'function' ? (fetch as unknown as CloudFetchLike) : null);
    this.maxCacheEntries = options.maxCacheEntries ?? 32;
  }

  public isConfigured(): boolean {
    return this.config.isConfigured && this.fetchFn !== null;
  }

  public getConfig(): CloudCoachBackendConfig {
    return { ...this.config };
  }

  public clearCache(): void {
    this.responseCache.clear();
  }

  private rememberCache(key: string, value: unknown): void {
    if (this.responseCache.size >= this.maxCacheEntries) {
      const oldestKey = this.responseCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.responseCache.delete(oldestKey);
      }
    }
    this.responseCache.set(key, value);
  }

  private async postDeduplicated<T>(
    cacheKey: string,
    requestBody: Record<string, unknown>,
    validator: (raw: unknown) => T | null,
  ): Promise<T | null> {
    if (!this.isConfigured() || !this.config.endpointUrl || !this.fetchFn) {
      return null;
    }

    const cached = this.responseCache.get(cacheKey) as T | undefined;
    if (cached !== undefined) {
      return { ...(cached as Record<string, unknown>), from_cache: true } as T;
    }

    const existingFlight = this.inFlight.get(cacheKey);
    if (existingFlight) {
      return (await existingFlight) as T | null;
    }

    const promise = (async (): Promise<T | null> => {
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(() => {
        controller?.abort();
      }, this.config.timeoutMs);

      try {
        const token = await this.getAccessToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const response = await this.fetchFn!(this.config.endpointUrl!, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: this.config.model,
            max_output_tokens: this.config.maxOutputTokens,
            ...requestBody,
          }),
          signal: controller?.signal,
        });

        if (!response.ok) {
          return null;
        }

        const json = await response.json();
        const validated = validator(json);
        if (!validated) {
          return null;
        }

        this.rememberCache(cacheKey, validated);
        return validated;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, promise);
    return promise;
  }

  public async requestBetweenSetCoaching(
    payload: BetweenSetSummaryPayload,
  ): Promise<CloudCoachStructuredResponse | null> {
    const cacheKey = `set::${JSON.stringify(payload)}`;
    return this.postDeduplicated(
      cacheKey,
      {
        action: 'between_set_coaching',
        payload,
      },
      validateBetweenSetCoachResponse,
    );
  }

  public async requestPostWorkoutSummary(
    payload: PostWorkoutAiSummaryPayload,
  ): Promise<PostWorkoutAiSummaryResponse | null> {
    const cacheKey = `workout::${JSON.stringify(payload)}`;
    return this.postDeduplicated(
      cacheKey,
      {
        action: 'post_workout_summary',
        payload,
      },
      validatePostWorkoutAiSummaryResponse,
    );
  }
}
