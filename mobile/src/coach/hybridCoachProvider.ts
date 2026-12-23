/**
 * Hybrid AI Fitness Coach Provider (Extends STEP 7.6 `ICoachProvider`).
 *
 * Orchestrates:
 * - On-device deterministic coaching (`LocalRuleBasedCoachProvider`) — always available offline.
 * - Authenticated cloud LLM coaching (`CloudCoachClient`) for between-set feedback
 *   and post-workout summaries ONLY when:
 *     1. User holds a verified active Premium entitlement (never simulated in production),
 *     2. Backend cloud coach endpoint is configured & reachable,
 *     3. Account is within per-workout & daily usage limits (`AIUsageTrackingService`).
 * - Automatic silent fallback to style-aware deterministic local coaching on any
 *   offline, timeout, schema-error, quota-reached, or non-premium condition.
 */

import {
  type CoachContext,
  type CoachResponse,
  type ICoachProvider,
} from './coachTypes.ts';
import { LocalRuleBasedCoachProvider } from './coachResponseEngine.ts';
import {
  FeatureKey,
  type SubscriptionEntitlement,
} from '../subscriptions/subscriptionTypes.ts';
import { evaluateFeatureAccess } from '../subscriptions/featureAccessPolicy.ts';
import {
  CoachingStyle,
  type BetweenSetSummaryPayload,
  type CloudCoachStructuredResponse,
  type CloudCoachTone,
  type PostWorkoutAiSummaryPayload,
  type PostWorkoutAiSummaryResponse,
} from './premiumCoachTypes.ts';
import type { IAIUsageTrackingService } from './aiUsageTrackingService.ts';
import type { CloudCoachClient } from './cloudCoachClient.ts';

function toneForStyle(style: CoachingStyle): CloudCoachTone {
  if (style === CoachingStyle.MOTIVATIONAL) return 'encouraging';
  if (style === CoachingStyle.FRIENDLY) return 'supportive';
  if (style === CoachingStyle.FOCUSED) return 'focused';
  return 'supportive';
}

export function buildDeterministicBetweenSetFallback(
  payload: BetweenSetSummaryPayload,
): CloudCoachStructuredResponse {
  const { style } = payload.coach_preferences;
  const tone = toneForStyle(style);
  const exerciseLabel = payload.exercise.replace(/_/g, ' ');
  const firstIssue = payload.issues[0] ?? null;
  const lowConfidence = payload.tracking_confidence === 'low';

  let opener = `Set ${payload.set_number} complete with ${payload.completed_reps} reps on ${exerciseLabel}.`;
  if (payload.hold_duration_sec && payload.hold_duration_sec > 0) {
    opener = `Set ${payload.set_number} complete — ${payload.hold_duration_sec} seconds held on ${exerciseLabel}.`;
  } else if (style === CoachingStyle.MOTIVATIONAL) {
    opener = `Strong effort on set ${payload.set_number}! You hit ${payload.completed_reps} of ${payload.target_reps} ${exerciseLabel} reps.`;
  } else if (style === CoachingStyle.FRIENDLY) {
    opener = `Nice work on set ${payload.set_number} — ${payload.completed_reps} ${exerciseLabel} reps logged.`;
  } else if (style === CoachingStyle.FOCUSED) {
    opener = `Set ${payload.set_number}: ${payload.completed_reps}/${payload.target_reps} ${exerciseLabel} reps.`;
  }

  let cue = 'Keep steady control on your next set.';
  if (lowConfidence) {
    cue =
      'Camera confidence was limited on parts of that set — adjust lighting or framing before your next set.';
  } else if (firstIssue) {
    const issueLabel = firstIssue.type.replace(/_/g, ' ');
    cue =
      firstIssue.affected_reps.length > 0
        ? `Watch for ${issueLabel} on reps ${firstIssue.affected_reps.slice(0, 3).join(', ')} next set.`
        : `Focus on reducing ${issueLabel} on your next set.`;
  }

  return {
    message: `${opener} ${cue}`.trim(),
    tone,
    priority: lowConfidence ? 'normal' : firstIssue ? 'high' : 'normal',
    detected_issue: firstIssue ? firstIssue.type : null,
    provider_kind: 'LOCAL_RULE_BASED',
  };
}

export function buildDeterministicPostWorkoutFallback(
  payload: PostWorkoutAiSummaryPayload,
): PostWorkoutAiSummaryResponse {
  const tone = toneForStyle(payload.coach_preferences.style);
  const highlights: string[] = [
    `Completed ${payload.total_sets} sets across ${payload.exercises.length} exercise${payload.exercises.length === 1 ? '' : 's'}.`,
  ];
  if (payload.total_reps > 0) {
    highlights.push(`Total tracked repetitions: ${payload.total_reps}.`);
  }
  if (payload.previous_comparison) {
    const delta = payload.previous_comparison.rep_delta;
    highlights.push(
      delta >= 0
        ? `+${delta} reps compared to your previous session (${payload.previous_comparison.previous_workout_date_iso}).`
        : `${Math.abs(delta)} fewer reps than your previous session (${payload.previous_comparison.previous_workout_date_iso}).`,
    );
  }
  if (payload.most_frequent_issues.length > 0) {
    highlights.push(
      `Focus area: ${payload.most_frequent_issues[0].replace(/_/g, ' ')}.`,
    );
  }

  const summaryMessage =
    payload.tracking_confidence === 'low'
      ? `You finished ${payload.workout_name} (${payload.total_sets} sets). Pose confidence was limited on some sets, so focus on clear camera framing next time.`
      : `Great session finishing ${payload.workout_name} with ${payload.total_sets} sets and ${payload.total_reps} reps. Stay consistent and keep your tempo controlled.`;

  return {
    headline: `${payload.workout_name} Complete`,
    summary_message: summaryMessage,
    highlights,
    next_session_recommendation:
      payload.most_frequent_issues.length > 0
        ? `On your next session, prioritize clean form on ${payload.most_frequent_issues[0].replace(/_/g, ' ')}.`
        : 'Keep steady form and aim for consistent reps on your next session.',
    tone,
    provider_kind: 'LOCAL_RULE_BASED',
  };
}

export interface HybridCoachProviderOptions {
  localProvider?: LocalRuleBasedCoachProvider;
  cloudClient?: CloudCoachClient | null;
  usageService?: IAIUsageTrackingService | null;
  monetizationEnforcementEnabled?: boolean;
  allowSimulatedInDev?: boolean;
}

export class HybridCoachProvider implements ICoachProvider {
  public readonly providerName = 'fitnessVision Hybrid AI Coach';
  public readonly providerKind = 'HYBRID' as const;
  public readonly isOffline = false;

  private readonly localProvider: LocalRuleBasedCoachProvider;
  private readonly cloudClient: CloudCoachClient | null;
  private readonly usageService: IAIUsageTrackingService | null;
  private readonly monetizationEnforcementEnabled: boolean;
  private readonly allowSimulatedInDev: boolean;

  constructor(options: HybridCoachProviderOptions = {}) {
    this.localProvider =
      options.localProvider ?? new LocalRuleBasedCoachProvider();
    this.cloudClient = options.cloudClient ?? null;
    this.usageService = options.usageService ?? null;
    this.monetizationEnforcementEnabled =
      options.monetizationEnforcementEnabled ?? true;
    this.allowSimulatedInDev = options.allowSimulatedInDev ?? false;
  }

  /**
   * Standard conversational coaching remains offline-first and deterministic.
   */
  public async respond(
    query: string,
    context: CoachContext,
  ): Promise<CoachResponse> {
    return this.localProvider.respond(query, context);
  }

  public canUseCloudCoach(entitlement: SubscriptionEntitlement): boolean {
    const decision = evaluateFeatureAccess({
      featureKey: FeatureKey.PERSONALIZED_AI_COACH,
      entitlement,
      monetizationEnforcementEnabled: this.monetizationEnforcementEnabled,
      allowSimulatedInDev: this.allowSimulatedInDev,
    });
    return decision.allowed;
  }

  /**
   * Generates concise between-set coaching. Uses cloud LLM ONLY when user holds
   * verified Premium access, backend is configured, and usage limits allow;
   * otherwise seamlessly returns deterministic local coaching.
   */
  public async generateBetweenSetFeedback(params: {
    payload: BetweenSetSummaryPayload;
    entitlement: SubscriptionEntitlement;
    accountId?: string | null;
    workoutId?: string | null;
    nowMs?: number;
  }): Promise<CloudCoachStructuredResponse> {
    const fallback = buildDeterministicBetweenSetFallback(params.payload);

    if (
      !this.cloudClient ||
      !this.cloudClient.isConfigured() ||
      !this.canUseCloudCoach(params.entitlement)
    ) {
      return fallback;
    }

    if (this.usageService) {
      const check = await this.usageService.checkCloudCoachAllowance({
        accountId: params.accountId ?? null,
        workoutId: params.workoutId ?? null,
        nowMs: params.nowMs,
      });
      if (!check.allowed) {
        return fallback;
      }
    }

    const cloudResult = await this.cloudClient.requestBetweenSetCoaching(
      params.payload,
    );
    if (!cloudResult) {
      return fallback;
    }

    if (this.usageService && !cloudResult.from_cache) {
      await this.usageService.recordCloudCoachUsage({
        accountId: params.accountId ?? null,
        workoutId: params.workoutId ?? null,
        inputTokens: cloudResult.input_tokens ?? 120,
        outputTokens: cloudResult.output_tokens ?? 45,
        nowMs: params.nowMs,
      });
    }

    return cloudResult;
  }

  /**
   * Generates a personalized post-workout summary with strict schema validation
   * and deterministic offline fallback.
   */
  public async generatePostWorkoutSummary(params: {
    payload: PostWorkoutAiSummaryPayload;
    entitlement: SubscriptionEntitlement;
    accountId?: string | null;
    nowMs?: number;
  }): Promise<PostWorkoutAiSummaryResponse> {
    const fallback = buildDeterministicPostWorkoutFallback(params.payload);

    if (
      !this.cloudClient ||
      !this.cloudClient.isConfigured() ||
      !this.canUseCloudCoach(params.entitlement)
    ) {
      return fallback;
    }

    if (this.usageService) {
      const check = await this.usageService.checkCloudCoachAllowance({
        accountId: params.accountId ?? null,
        workoutId: params.payload.workout_id,
        nowMs: params.nowMs,
      });
      if (!check.allowed) {
        return fallback;
      }
    }

    const cloudResult = await this.cloudClient.requestPostWorkoutSummary(
      params.payload,
    );
    if (!cloudResult) {
      return fallback;
    }

    if (this.usageService && !cloudResult.from_cache) {
      await this.usageService.recordCloudCoachUsage({
        accountId: params.accountId ?? null,
        workoutId: params.payload.workout_id,
        inputTokens: cloudResult.input_tokens ?? 220,
        outputTokens: cloudResult.output_tokens ?? 95,
        nowMs: params.nowMs,
      });
    }

    return cloudResult;
  }
}
