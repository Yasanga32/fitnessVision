/**
 * Strongly typed contracts for the Generic Exercise Feedback Engine (STEP 6.1.6).
 *
 * Extends STEP 6.1.1 observational contracts (`FeedbackAvailabilityStatus`,
 * `ExerciseFeedbackItem`, `ExerciseFeedbackEvaluator`) without creating a
 * competing architecture.
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * NOTE: Reliable pose measurements are strictly distinct from validated
 * biomechanical technique judgments. MediaPipe confidence values are never
 * treated as probabilities of correct exercise form.
 */

import type {
  AnatomicalSide,
  ExerciseFrameOutput,
  ExerciseTypeId,
  FeedbackAvailabilityStatus,
  MeasurementAvailability,
} from './exercise.ts';
import type { CameraView } from '../utils/torsoInclination.ts';
import type {
  WorkoutSession,
  WorkoutSessionEvent,
  WorkoutSessionStatus,
} from './workout.ts';

// ---------------------------------------------------------------------------
// 1. Feedback Categories, Priorities, Channels & Validation Metadata
// ---------------------------------------------------------------------------

export const FeedbackCategory = {
  TRACKING_STATUS: 'TRACKING_STATUS',
  CAMERA_GUIDANCE: 'CAMERA_GUIDANCE',
  MEASUREMENT_AVAILABILITY: 'MEASUREMENT_AVAILABILITY',
  MOVEMENT_EVENT: 'MOVEMENT_EVENT',
  WORKOUT_EVENT: 'WORKOUT_EVENT',
  TECHNIQUE_OBSERVATION: 'TECHNIQUE_OBSERVATION',
  TECHNIQUE_CORRECTION: 'TECHNIQUE_CORRECTION',
} as const;

export type FeedbackCategory =
  (typeof FeedbackCategory)[keyof typeof FeedbackCategory];

/**
 * Deterministic arbitration priority (higher number = higher priority):
 * 1. CRITICAL_TRACKING (tracking lost / stale / no person)
 * 2. MEASUREMENT_UNAVAILABLE (required landmarks/angles unavailable)
 * 3. CAMERA_GUIDANCE (side-view / positioning guidance)
 * 4. APPROVED_CORRECTION (future trainer-validated corrective rules only)
 * 5. WORKOUT_MILESTONE (one-time set/rep/rest/workout events)
 * 6. NEUTRAL_OBSERVATION (tracking available / movement cycle completed)
 */
export const FeedbackPriority = {
  CRITICAL_TRACKING: 600,
  MEASUREMENT_UNAVAILABLE: 500,
  CAMERA_GUIDANCE: 400,
  APPROVED_CORRECTION: 300,
  WORKOUT_MILESTONE: 200,
  NEUTRAL_OBSERVATION: 100,
} as const;

export type FeedbackPriority =
  (typeof FeedbackPriority)[keyof typeof FeedbackPriority];

export const FeedbackChannel = {
  VISUAL: 'VISUAL',
  VOICE: 'VOICE',
} as const;

export type FeedbackChannel =
  (typeof FeedbackChannel)[keyof typeof FeedbackChannel];

export const FeedbackValidationStatus = {
  OPERATIONAL: 'OPERATIONAL',
  EXPERIMENTAL_UNVALIDATED: 'EXPERIMENTAL_UNVALIDATED',
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export type FeedbackValidationStatus =
  (typeof FeedbackValidationStatus)[keyof typeof FeedbackValidationStatus];

export const TrainerReviewStatus = {
  NOT_REQUIRED: 'NOT_REQUIRED',
  NOT_STARTED: 'NOT_STARTED',
  IN_REVIEW: 'IN_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export type TrainerReviewStatus =
  (typeof TrainerReviewStatus)[keyof typeof TrainerReviewStatus];

export const ReferenceEvaluationStatus = {
  NOT_REQUIRED: 'NOT_REQUIRED',
  NOT_STARTED: 'NOT_STARTED',
  IN_PROGRESS: 'IN_PROGRESS',
  VALIDATED: 'VALIDATED',
  FAILED: 'FAILED',
} as const;

export type ReferenceEvaluationStatus =
  (typeof ReferenceEvaluationStatus)[keyof typeof ReferenceEvaluationStatus];

export const FeedbackLifecycleState = {
  ACTIVE: 'ACTIVE',
  PENDING_DEBOUNCE: 'PENDING_DEBOUNCE',
  COOLDOWN: 'COOLDOWN',
  SUPPRESSED: 'SUPPRESSED',
  EXPIRED: 'EXPIRED',
} as const;

export type FeedbackLifecycleState =
  (typeof FeedbackLifecycleState)[keyof typeof FeedbackLifecycleState];

export type FeedbackRuleId = string;

export interface FeedbackValidationMetadata {
  ruleVersion: string;
  supportedExerciseVariant: string;
  supportedCameraConditions: readonly CameraView[];
  requiredMeasurements: readonly string[];
  trainerReviewStatus: TrainerReviewStatus;
  referenceEvaluationStatus: ReferenceEvaluationStatus;
  approvalStatus: FeedbackValidationStatus;
  knownLimitations: readonly string[];
}

// ---------------------------------------------------------------------------
// 2. Feedback Rule Configuration & Definition
// ---------------------------------------------------------------------------

export interface FeedbackTimingPolicy {
  /** Minimum continuous time condition must hold before emitting (ms). */
  entryDebounceMs: number;
  /** Optional exit debounce before clearing a persistent status (ms). */
  exitDebounceMs: number;
  /** Minimum cooldown before the same rule may re-emit (ms). */
  cooldownMs: number;
  /** Minimum time an ordinary message remains visible once emitted (ms). */
  minDisplayDurationMs: number;
  /** Maximum time before a message expires automatically (ms; null = persistent). */
  maxDisplayDurationMs: number | null;
}

export interface FeedbackRuleConfiguration {
  enabled: boolean;
  priority: FeedbackPriority;
  timing: FeedbackTimingPolicy;
  visualEligible: boolean;
  voiceEligible: boolean;
}

export interface FeedbackRuleCandidate {
  /** Stable semantic ID for deduplication & UI identity (e.g. `tracking.no_person`). */
  semanticId: string;
  title: string;
  message: string;
  availability: FeedbackAvailabilityStatus;
  /** Persistent status messages clear immediately when condition clears; one-time events expire cleanly. */
  isPersistentStatus: boolean;
  /** True when the message relies on valid live pose/angle measurements and must invalidate immediately on tracking loss. */
  dependsOnLiveMeasurement: boolean;
  /** Optional deterministic event key for one-time workout/movement deduplication. */
  eventKey?: string;
  supportingDiagnostics?: Record<string, string | number | boolean | null>;
}

export interface FeedbackRule {
  readonly id: FeedbackRuleId;
  readonly displayName: string;
  readonly category: FeedbackCategory;
  /** `null` means global rule applicable across all exercises. */
  readonly exerciseId: ExerciseTypeId | null;
  readonly requiredMeasurements: readonly string[];
  readonly supportedCameraViews: readonly CameraView[] | null;
  readonly applicableStages: readonly string[] | null;
  readonly requiresReliableTracking: boolean;
  readonly validation: FeedbackValidationMetadata;
  readonly defaultConfig: FeedbackRuleConfiguration;
  evaluate(context: FeedbackEvaluationContext): FeedbackRuleCandidate | null;
}

// ---------------------------------------------------------------------------
// 3. Evaluation Context, Messages & Engine Result
// ---------------------------------------------------------------------------

export interface FeedbackEvaluationContext {
  timestampMs: number;
  expectedExerciseId: ExerciseTypeId;
  expectedTrackerGeneration: number;
  output: ExerciseFrameOutput<any, any> | null;
  outputTrackerGeneration: number;
  isPersonDetected: boolean;
  isStale: boolean;
  selectedSide: AnatomicalSide | null;
  workoutSession: WorkoutSession | null;
  workoutStatus: WorkoutSessionStatus | null;
  /** Optional one-time workout events delivered since the previous evaluation. */
  workoutEvents?: readonly WorkoutSessionEvent[];
}

export interface FeedbackMessage {
  /** Stable semantic ID for the message class (e.g. `tracking.lost`). */
  semanticId: string;
  /** Deterministic instance/event identity for deduplication across renders & channels. */
  eventId: string;
  ruleId: FeedbackRuleId;
  exerciseId: ExerciseTypeId | null;
  title: string;
  message: string;
  category: FeedbackCategory;
  priority: FeedbackPriority;
  timestampMs: number;
  expiresAtMs: number | null;
  minDisplayUntilMs: number;
  availability: FeedbackAvailabilityStatus;
  measurementAvailability: Record<string, MeasurementAvailability>;
  trackerGeneration: number;
  workoutId: string | null;
  setId: string | null;
  isPersistentStatus: boolean;
  dependsOnLiveMeasurement: boolean;
  visualEligible: boolean;
  voiceEligible: boolean;
  validationStatus: FeedbackValidationStatus;
  supportingDiagnostics?: Record<string, string | number | boolean | null>;
}

export interface SuppressedFeedbackRecord {
  ruleId: FeedbackRuleId;
  category: FeedbackCategory;
  availability: FeedbackAvailabilityStatus;
  reason: string;
  timestampMs: number;
}

export interface FeedbackEvaluationResult {
  timestampMs: number;
  overallAvailability: FeedbackAvailabilityStatus;
  /** Highest-priority persistent/tracking/guidance message for the primary banner. */
  primaryMessage: FeedbackMessage | null;
  /** Optional coexisting one-time workout/movement milestone banner (non-contradictory). */
  milestoneMessage: FeedbackMessage | null;
  /** All currently active eligible messages sorted by priority descending. */
  activeMessages: readonly FeedbackMessage[];
  /** Newly emitted messages on this evaluation tick (for event consumers / future voice channel). */
  newEvents: readonly FeedbackMessage[];
  /** Rules suppressed during this tick with explicit diagnostic reasons. */
  suppressed: readonly SuppressedFeedbackRecord[];
  /** Bounded diagnostic history of recent events and suppressions. */
  diagnosticHistory: readonly FeedbackDiagnosticEntry[];
}

export interface FeedbackDiagnosticEntry {
  timestampMs: number;
  kind: 'EMITTED' | 'SUPPRESSED' | 'INVALIDATED' | 'EXPIRED';
  ruleId: FeedbackRuleId;
  semanticId?: string;
  reason: string;
}

// ---------------------------------------------------------------------------
// 4. Future Voice Delivery Channel Contract (STEP 6.1.7 Preparation)
// ---------------------------------------------------------------------------

export interface FeedbackDeliveryChannel {
  readonly channelId: string;
  readonly channelType: FeedbackChannel;
  isAvailable(): boolean;
  canDeliver(message: FeedbackMessage): boolean;
  deliver(message: FeedbackMessage): Promise<boolean>;
  cancel(eventId?: string): void;
  cancelAll(): void;
}
