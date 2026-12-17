/**
 * Structured, Strongly Typed Feedback Rule Configuration Catalog
 * (STEP 6.3.3, Sections 3 & 4).
 *
 * - Provides declarative rule configurations covering required measurements,
 *   provisional thresholds, reliability requirements, trigger duration,
 *   hysteresis, priority, cooldown, visual/voice messages, validation status,
 *   evidence references, and production enablement policy.
 * - All candidate corrective rules are strictly DISABLED_UNTIL_VALIDATED and
 *   must never activate in production without documented physical validation
 *   and qualified trainer review.
 * - Contains zero medical advice, injury-risk predictions, or safety claims.
 */

import { ExerciseId, type ExerciseTypeId } from '../types/exercise.ts';
import {
  FeedbackCategory,
  FeedbackPriority,
  FeedbackValidationStatus,
  ReferenceEvaluationStatus,
  TrainerReviewStatus,
  type FeedbackRuleId,
} from '../types/feedback.ts';

export const ProductionEnablementPolicy = {
  OPERATIONAL_ENABLED: 'OPERATIONAL_ENABLED',
  DISABLED_UNTIL_VALIDATED: 'DISABLED_UNTIL_VALIDATED',
} as const;

export type ProductionEnablementPolicy =
  (typeof ProductionEnablementPolicy)[keyof typeof ProductionEnablementPolicy];

export interface StructuredFeedbackRuleSpec {
  readonly exerciseId: ExerciseTypeId | null;
  readonly ruleId: FeedbackRuleId;
  readonly category: FeedbackCategory;
  readonly requiredMeasurements: readonly string[];
  readonly thresholds: Readonly<Record<string, number>>;
  readonly requiresReliableTracking: boolean;
  readonly triggerDurationMs: number;
  readonly hysteresisMargin: number;
  readonly priority: FeedbackPriority;
  readonly cooldownMs: number;
  readonly visualMessage: string;
  readonly voiceMessage: string | null;
  readonly validationStatus: FeedbackValidationStatus;
  readonly trainerReviewStatus: TrainerReviewStatus;
  readonly referenceEvaluationStatus: ReferenceEvaluationStatus;
  readonly evidenceReference: string | null;
  readonly productionEnablementPolicy: ProductionEnablementPolicy;
}

/**
 * Candidate exercise-specific corrective rule specifications.
 * Every entry is strictly disabled in production (`DISABLED_UNTIL_VALIDATED`)
 * until physical validation and qualified expert review are completed.
 */
export const CANDIDATE_CORRECTIVE_RULE_SPECS: readonly StructuredFeedbackRuleSpec[] = [
  {
    exerciseId: ExerciseId.SQUAT,
    ruleId: 'candidate.squat.torso_inclination_range',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    requiredMeasurements: ['torso_inclination', 'knee_angle'],
    thresholds: { provisionalMaxTorsoInclinationDeg: 55 },
    requiresReliableTracking: true,
    triggerDurationMs: 500,
    hysteresisMargin: 5,
    priority: FeedbackPriority.APPROVED_CORRECTION,
    cooldownMs: 5000,
    visualMessage: 'Observed torso forward inclination exceeded provisional threshold.',
    voiceMessage: null,
    validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    evidenceReference: null,
    productionEnablementPolicy: ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
  },
  {
    exerciseId: ExerciseId.PUSH_UP,
    ruleId: 'candidate.push_up.shoulder_hip_alignment',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    requiredMeasurements: ['shoulder_hip_alignment', 'elbow_angle'],
    thresholds: { provisionalMaxHipOffsetRatio: 0.15 },
    requiresReliableTracking: true,
    triggerDurationMs: 500,
    hysteresisMargin: 0.03,
    priority: FeedbackPriority.APPROVED_CORRECTION,
    cooldownMs: 5000,
    visualMessage: 'Observed projected hip offset exceeded provisional threshold.',
    voiceMessage: null,
    validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    evidenceReference: null,
    productionEnablementPolicy: ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
  },
  {
    exerciseId: ExerciseId.BICEP_CURL,
    ruleId: 'candidate.bicep_curl.upper_arm_displacement',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    requiredMeasurements: ['upper_arm_displacement', 'elbow_flexion'],
    thresholds: { provisionalMaxUpperArmAngleDeg: 35 },
    requiresReliableTracking: true,
    triggerDurationMs: 450,
    hysteresisMargin: 5,
    priority: FeedbackPriority.APPROVED_CORRECTION,
    cooldownMs: 5000,
    visualMessage: 'Observed upper-arm forward displacement exceeded provisional threshold.',
    voiceMessage: null,
    validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    evidenceReference: null,
    productionEnablementPolicy: ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
  },
  {
    exerciseId: ExerciseId.PLANK,
    ruleId: 'candidate.plank.body_alignment_drift',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    requiredMeasurements: ['shoulder_hip_alignment', 'shoulder_ankle_alignment'],
    thresholds: { provisionalMaxAlignmentDiffDeg: 18 },
    requiresReliableTracking: true,
    triggerDurationMs: 800,
    hysteresisMargin: 4,
    priority: FeedbackPriority.APPROVED_CORRECTION,
    cooldownMs: 6000,
    visualMessage: 'Observed 2D plank alignment drift exceeded provisional threshold.',
    voiceMessage: null,
    validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    evidenceReference: null,
    productionEnablementPolicy: ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
  },
  {
    exerciseId: ExerciseId.LUNGE,
    ruleId: 'candidate.lunge.torso_lean_observation',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    requiredMeasurements: ['torso_inclination', 'lead_knee_angle'],
    thresholds: { provisionalMaxTorsoInclinationDeg: 35 },
    requiresReliableTracking: true,
    triggerDurationMs: 500,
    hysteresisMargin: 5,
    priority: FeedbackPriority.APPROVED_CORRECTION,
    cooldownMs: 5000,
    visualMessage: 'Observed lunge torso inclination exceeded provisional threshold.',
    voiceMessage: null,
    validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    evidenceReference: null,
    productionEnablementPolicy: ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
  },
  {
    exerciseId: ExerciseId.LATERAL_RAISE,
    ruleId: 'candidate.lateral_raise.elbow_flexion_observation',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    requiredMeasurements: ['elbow_angle', 'upper_arm_elevation'],
    thresholds: { provisionalMinElbowAngleDeg: 135 },
    requiresReliableTracking: true,
    triggerDurationMs: 450,
    hysteresisMargin: 5,
    priority: FeedbackPriority.APPROVED_CORRECTION,
    cooldownMs: 5000,
    visualMessage: 'Observed elbow bend exceeded provisional lateral raise threshold.',
    voiceMessage: null,
    validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    evidenceReference: null,
    productionEnablementPolicy: ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
  },
];

/**
 * Policy gate determining whether a structured rule spec is eligible for
 * production activation.
 */
export function isStructuredRuleProductionEligible(
  spec: StructuredFeedbackRuleSpec,
): boolean {
  if (spec.category !== FeedbackCategory.TECHNIQUE_CORRECTION) {
    return (
      spec.productionEnablementPolicy ===
      ProductionEnablementPolicy.OPERATIONAL_ENABLED
    );
  }
  return (
    spec.productionEnablementPolicy ===
      ProductionEnablementPolicy.OPERATIONAL_ENABLED &&
    spec.validationStatus === FeedbackValidationStatus.APPROVED &&
    spec.trainerReviewStatus === TrainerReviewStatus.APPROVED &&
    spec.referenceEvaluationStatus === ReferenceEvaluationStatus.VALIDATED &&
    spec.evidenceReference !== null &&
    spec.evidenceReference.trim().length > 0
  );
}
