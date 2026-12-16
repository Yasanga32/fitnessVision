/**
 * Centralized, extensible FeedbackRuleRegistry (STEP 6.1.6).
 *
 * - Enforces unique rule IDs.
 * - Supports global (`exerciseId === null`) and exercise-specific rules.
 * - Keeps `TECHNIQUE_CORRECTION` rules disabled by default and requires explicit
 *   validation + approval metadata before they can ever be eligible for
 *   user-facing presentation.
 */

import type { ExerciseTypeId } from '../types/exercise.ts';
import {
  FeedbackCategory,
  FeedbackValidationStatus,
  ReferenceEvaluationStatus,
  TrainerReviewStatus,
  type FeedbackRule,
  type FeedbackRuleConfiguration,
  type FeedbackRuleId,
} from '../types/feedback.ts';

export interface RegisteredFeedbackRule {
  readonly rule: FeedbackRule;
  config: FeedbackRuleConfiguration;
}

export interface CorrectiveApprovalCheck {
  eligible: boolean;
  reason?: string;
}

/**
 * Verifies whether a `TECHNIQUE_CORRECTION` rule satisfies all mandatory
 * validation and approval requirements. Operational tracking, camera, and
 * workout rules do not require biomechanical technique validation.
 */
export function checkCorrectiveRuleApproval(
  rule: FeedbackRule,
): CorrectiveApprovalCheck {
  if (rule.category !== FeedbackCategory.TECHNIQUE_CORRECTION) {
    return { eligible: true };
  }

  const v = rule.validation;
  if (v.approvalStatus !== FeedbackValidationStatus.APPROVED) {
    return {
      eligible: false,
      reason: `Corrective rule '${rule.id}' is not approved (status=${v.approvalStatus}).`,
    };
  }
  if (v.trainerReviewStatus !== TrainerReviewStatus.APPROVED) {
    return {
      eligible: false,
      reason: `Corrective rule '${rule.id}' lacks trainer review approval (status=${v.trainerReviewStatus}).`,
    };
  }
  if (v.referenceEvaluationStatus !== ReferenceEvaluationStatus.VALIDATED) {
    return {
      eligible: false,
      reason: `Corrective rule '${rule.id}' lacks reference evaluation validation (status=${v.referenceEvaluationStatus}).`,
    };
  }
  return { eligible: true };
}

export class FeedbackRuleRegistry {
  private readonly entries = new Map<FeedbackRuleId, RegisteredFeedbackRule>();

  public register(
    rule: FeedbackRule,
    configOverride?: Partial<FeedbackRuleConfiguration>,
  ): void {
    if (!rule.id || rule.id.trim().length === 0) {
      throw new Error('Feedback rule ID must be a non-empty string.');
    }
    if (this.entries.has(rule.id)) {
      throw new Error(`Feedback rule '${rule.id}' is already registered.`);
    }

    // Corrective technique rules default to disabled unless explicitly overridden
    // AND approved. Even if enabled=true is requested, unapproved corrective rules
    // are forced disabled at registration and rejected again at evaluation time.
    const baseEnabled =
      rule.category === FeedbackCategory.TECHNIQUE_CORRECTION
        ? false
        : rule.defaultConfig.enabled;
    const requestedEnabled = configOverride?.enabled ?? baseEnabled;
    const approval = checkCorrectiveRuleApproval(rule);
    const effectiveEnabled =
      rule.category === FeedbackCategory.TECHNIQUE_CORRECTION
        ? requestedEnabled && approval.eligible
        : requestedEnabled;

    const config: FeedbackRuleConfiguration = {
      enabled: effectiveEnabled,
      priority: configOverride?.priority ?? rule.defaultConfig.priority,
      timing: {
        ...rule.defaultConfig.timing,
        ...(configOverride?.timing ?? {}),
      },
      visualEligible:
        configOverride?.visualEligible ?? rule.defaultConfig.visualEligible,
      voiceEligible:
        configOverride?.voiceEligible ?? rule.defaultConfig.voiceEligible,
    };

    this.entries.set(rule.id, { rule, config });
  }

  public unregister(ruleId: FeedbackRuleId): boolean {
    return this.entries.delete(ruleId);
  }

  public has(ruleId: FeedbackRuleId): boolean {
    return this.entries.has(ruleId);
  }

  public get(ruleId: FeedbackRuleId): RegisteredFeedbackRule | undefined {
    const found = this.entries.get(ruleId);
    if (!found) return undefined;
    return {
      rule: found.rule,
      config: { ...found.config, timing: { ...found.config.timing } },
    };
  }

  public setEnabled(ruleId: FeedbackRuleId, enabled: boolean): boolean {
    const found = this.entries.get(ruleId);
    if (!found) {
      return false;
    }
    if (
      enabled &&
      found.rule.category === FeedbackCategory.TECHNIQUE_CORRECTION &&
      !checkCorrectiveRuleApproval(found.rule).eligible
    ) {
      // Unapproved corrective technique rules cannot be enabled for production coaching
      found.config = { ...found.config, enabled: false };
      return false;
    }
    found.config = { ...found.config, enabled };
    return true;
  }

  public updateConfiguration(
    ruleId: FeedbackRuleId,
    patch: Partial<FeedbackRuleConfiguration>,
  ): boolean {
    const found = this.entries.get(ruleId);
    if (!found) {
      return false;
    }
    const nextEnabled =
      patch.enabled !== undefined ? patch.enabled : found.config.enabled;
    if (
      nextEnabled &&
      found.rule.category === FeedbackCategory.TECHNIQUE_CORRECTION &&
      !checkCorrectiveRuleApproval(found.rule).eligible
    ) {
      return false;
    }
    found.config = {
      enabled: nextEnabled,
      priority: patch.priority ?? found.config.priority,
      timing: {
        ...found.config.timing,
        ...(patch.timing ?? {}),
      },
      visualEligible: patch.visualEligible ?? found.config.visualEligible,
      voiceEligible: patch.voiceEligible ?? found.config.voiceEligible,
    };
    return true;
  }

  public listAll(): RegisteredFeedbackRule[] {
    return Array.from(this.entries.values()).map((e) => ({
      rule: e.rule,
      config: { ...e.config, timing: { ...e.config.timing } },
    }));
  }

  public listGlobalRules(): RegisteredFeedbackRule[] {
    return this.listAll().filter((e) => e.rule.exerciseId === null);
  }

  public listExerciseRules(exerciseId: ExerciseTypeId): RegisteredFeedbackRule[] {
    return this.listAll().filter((e) => e.rule.exerciseId === exerciseId);
  }

  public listApplicableRules(exerciseId: ExerciseTypeId): RegisteredFeedbackRule[] {
    return this.listAll().filter(
      (e) => e.rule.exerciseId === null || e.rule.exerciseId === exerciseId,
    );
  }
}
