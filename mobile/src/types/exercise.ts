/**
 * Shared TypeScript contracts for modular multi-exercise tracking.
 *
 * Designed for compatibility with React Native / Babel, TypeScript `tsc`,
 * and Node 22 `--experimental-strip-types` (uses `as const` objects + union types
 * instead of TypeScript `enum`).
 */

import type { Dims, Landmark } from './pose.ts';
import type { JointAngleMeasurement, JointKey } from '../utils/angles.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

// ---------------------------------------------------------------------------
// 1. Exercise Identity
// ---------------------------------------------------------------------------

export const ExerciseId = {
  SQUAT: 'squat',
  BICEP_CURL: 'bicep_curl',
  PUSH_UP: 'push_up',
  PLANK: 'plank',
  GLUTE_BRIDGE: 'glute_bridge',
  LUNGE: 'lunge',
  CALF_RAISE: 'calf_raise',
  JUMPING_JACK: 'jumping_jack',
  SHOULDER_PRESS: 'shoulder_press',
  LATERAL_RAISE: 'lateral_raise',
  UNKNOWN: 'unknown',
} as const;

export type KnownExerciseId = (typeof ExerciseId)[keyof typeof ExerciseId];
export type ExerciseTypeId = KnownExerciseId | (string & {});

export const ExerciseTrackingMode = {
  REPETITIONS: 'REPETITIONS',
  HOLD_DURATION: 'HOLD_DURATION',
} as const;

export type ExerciseTrackingMode =
  (typeof ExerciseTrackingMode)[keyof typeof ExerciseTrackingMode];

// ---------------------------------------------------------------------------
// 2. Measurement Keys & Availability
// ---------------------------------------------------------------------------

export const ExerciseMeasurementKey = {
  LEFT_ELBOW_ANGLE: 'L-Elb',
  RIGHT_ELBOW_ANGLE: 'R-Elb',
  LEFT_HIP_ANGLE: 'L-Hip',
  RIGHT_HIP_ANGLE: 'R-Hip',
  LEFT_KNEE_ANGLE: 'L-Knee',
  RIGHT_KNEE_ANGLE: 'R-Knee',
  TORSO_INCLINATION: 'Torso-Inclination',
} as const;

export type KnownExerciseMeasurementKey =
  (typeof ExerciseMeasurementKey)[keyof typeof ExerciseMeasurementKey];
export type ExerciseMeasurementKey = KnownExerciseMeasurementKey | (string & {});

export const MeasurementAvailabilityStatus = {
  AVAILABLE: 'AVAILABLE',
  UNRELIABLE: 'UNRELIABLE',
  MISSING_LANDMARKS: 'MISSING_LANDMARKS',
  UNSUPPORTED_VIEW: 'UNSUPPORTED_VIEW',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
} as const;

export type MeasurementAvailabilityStatus =
  (typeof MeasurementAvailabilityStatus)[keyof typeof MeasurementAvailabilityStatus];

export interface MeasurementAvailability {
  key: ExerciseMeasurementKey;
  status: MeasurementAvailabilityStatus;
  isAvailable: boolean;
  isReliable: boolean;
  value: number | null;
  rawValue: number | null;
  reasons: string[];
}

// ---------------------------------------------------------------------------
// 3. Movement Stage
// ---------------------------------------------------------------------------

export const CommonMovementStage = {
  UNKNOWN: 'UNKNOWN',
  UNSUPPORTED: 'UNSUPPORTED',
} as const;

export type CommonMovementStage =
  (typeof CommonMovementStage)[keyof typeof CommonMovementStage];

export type ExerciseStage<TStage extends string = string> =
  | TStage
  | CommonMovementStage;

export interface MovementStageSnapshot<TStage extends string = string> {
  stage: ExerciseStage<TStage>;
  previousStage: ExerciseStage<TStage> | null;
  stageChanged: boolean;
  source: 'both' | 'left' | 'right' | 'none';
}

// ---------------------------------------------------------------------------
// 4. Tracking Reliability
// ---------------------------------------------------------------------------

export const TrackingReliabilityLevel = {
  RELIABLE: 'RELIABLE',
  DEGRADED: 'DEGRADED',
  UNRELIABLE: 'UNRELIABLE',
  LOST: 'LOST',
} as const;

export type TrackingReliabilityLevel =
  (typeof TrackingReliabilityLevel)[keyof typeof TrackingReliabilityLevel];

export interface ExerciseTrackingReliability {
  level: TrackingReliabilityLevel;
  isReliableForStaging: boolean;
  isTrackingLost: boolean;
  cameraView: CameraView;
  isSupportedView: boolean;
  activeSide: 'both' | 'left' | 'right' | 'none';
  reasons: string[];
}

// ---------------------------------------------------------------------------
// 5. Repetition Count
// ---------------------------------------------------------------------------

export interface ExerciseRepetitionSnapshot {
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
  /** Tracking mode for this exercise (defaults to REPETITIONS for backward compatibility). */
  trackingMode?: ExerciseTrackingMode;
  /** Cumulative eligible hold duration in seconds for HOLD_DURATION exercises (never treated as reps). */
  holdDurationSec?: number;
  /** True while actively accumulating eligible hold duration. */
  isHolding?: boolean;
}

// ---------------------------------------------------------------------------
// 6. Future Exercise-Specific Feedback Contracts (Observational Only)
// ---------------------------------------------------------------------------

export const FeedbackAvailabilityStatus = {
  AVAILABLE: 'AVAILABLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
  UNSUPPORTED_CAMERA_VIEW: 'UNSUPPORTED_CAMERA_VIEW',
  UNRELIABLE_MEASUREMENT: 'UNRELIABLE_MEASUREMENT',
  NOT_CONFIGURED: 'NOT_CONFIGURED',
} as const;

export type FeedbackAvailabilityStatus =
  (typeof FeedbackAvailabilityStatus)[keyof typeof FeedbackAvailabilityStatus];

export interface ExerciseFeedbackItem {
  ruleId: string;
  availability: FeedbackAvailabilityStatus;
  isMeasurable: boolean;
  measurementReliable: boolean;
  cameraView: CameraView;
  observation: string | null;
  reasons: string[];
}

export interface ExerciseFeedbackEvaluator<
  TStage extends string = string,
  TMeasurements = Record<string, unknown>,
> {
  readonly id: string;
  evaluate(
    frameInput: ExerciseFrameInput,
    stage: MovementStageSnapshot<TStage>,
    measurements: TMeasurements,
    reliability: ExerciseTrackingReliability
  ): ExerciseFeedbackItem[];
}

// ---------------------------------------------------------------------------
// 7. Tracker Input, Output, Diagnostics & Lifecycle
// ---------------------------------------------------------------------------

export const TrackerLifecycleStatus = {
  UNINITIALIZED: 'UNINITIALIZED',
  ACTIVE: 'ACTIVE',
  TRACKING_LOST: 'TRACKING_LOST',
  PAUSED: 'PAUSED',
  UNSUPPORTED: 'UNSUPPORTED',
} as const;

export type TrackerLifecycleStatus =
  (typeof TrackerLifecycleStatus)[keyof typeof TrackerLifecycleStatus];

export interface ExerciseFrameInput {
  landmarks: Landmark[] | null;
  frameDimensions: Dims | null;
  jointAngles: JointAngleMeasurement[];
  timestampSec: number;
  isTracking?: boolean;
}

export interface ExerciseTrackerDiagnostics {
  exerciseId: ExerciseTypeId;
  timestampSec: number;
  hasPoseLandmarks: boolean;
  hasValidFrameDimensions: boolean;
  reliableJointKeys: JointKey[];
  unreliableJointKeys: JointKey[];
  activeSource: 'both' | 'left' | 'right' | 'none';
  cameraView: CameraView;
  notes: string[];
}

export interface ExerciseFrameOutput<
  TStage extends string = string,
  TMeasurements = Record<string, unknown>,
> {
  exerciseId: ExerciseTypeId;
  lifecycleStatus: TrackerLifecycleStatus;
  stage: MovementStageSnapshot<TStage>;
  repetition: ExerciseRepetitionSnapshot;
  reliability: ExerciseTrackingReliability;
  measurements: TMeasurements;
  measurementAvailability: Record<string, MeasurementAvailability>;
  feedback: ExerciseFeedbackItem[];
  diagnostics: ExerciseTrackerDiagnostics;
}

export interface ExerciseTracker<
  TStage extends string = string,
  TMeasurements = Record<string, unknown>,
> {
  readonly exerciseId: ExerciseTypeId;
  readonly lifecycleStatus: TrackerLifecycleStatus;
  update(input: ExerciseFrameInput): ExerciseFrameOutput<TStage, TMeasurements>;
  handleTrackingLoss(
    timestampSec?: number
  ): ExerciseFrameOutput<TStage, TMeasurements>;
  resetInProgressRep(): void;
  resetReps(): void;
  resetSession(): void;
  getSnapshot(): ExerciseFrameOutput<TStage, TMeasurements>;
}

// ---------------------------------------------------------------------------
// 8. Exercise Configuration & Reset Policy
// ---------------------------------------------------------------------------

export const ExerciseResetPolicy = {
  ABORT_IN_PROGRESS_PRESERVE_REPS: 'ABORT_IN_PROGRESS_PRESERVE_REPS',
  FULL_SESSION_RESET: 'FULL_SESSION_RESET',
} as const;

export type ExerciseResetPolicy =
  (typeof ExerciseResetPolicy)[keyof typeof ExerciseResetPolicy];

export interface ExerciseResetBehavior {
  onTrackingLoss: ExerciseResetPolicy;
  onCameraSwitch: ExerciseResetPolicy;
  onExerciseSwitch: ExerciseResetPolicy;
}

export type ExerciseTrackerFactory<
  TStage extends string = string,
  TMeasurements = Record<string, unknown>,
  TOptions = unknown,
> = (options?: TOptions) => ExerciseTracker<TStage, TMeasurements>;

export const AnatomicalSide = {
  LEFT: 'LEFT',
  RIGHT: 'RIGHT',
} as const;

export type AnatomicalSide =
  (typeof AnatomicalSide)[keyof typeof AnatomicalSide];

export const ArmTrackingMode = {
  SINGLE_ARM: 'SINGLE_ARM',
  BILATERAL: 'BILATERAL',
  ALTERNATING: 'ALTERNATING',
} as const;

export type ArmTrackingMode =
  (typeof ArmTrackingMode)[keyof typeof ArmTrackingMode];

export interface ExerciseArmConfiguration {
  supportedArms: readonly AnatomicalSide[];
  defaultArm: AnatomicalSide;
  supportedModes: readonly ArmTrackingMode[];
  defaultMode: ArmTrackingMode;
  requiresOnlySelectedArmInSingleMode: boolean;
}

export interface ExerciseCameraViewMetadata {
  preferredViews: readonly CameraView[];
  unvalidatedViews?: readonly CameraView[];
  notes?: string;
}

export interface ExerciseDefinition<
  TStage extends string = string,
  TMeasurements = Record<string, unknown>,
  TOptions = unknown,
> {
  id: ExerciseTypeId;
  displayName: string;
  description?: string;
  trackingMode?: ExerciseTrackingMode;
  requiredLandmarks: readonly number[];
  requiredMeasurements: readonly ExerciseMeasurementKey[];
  optionalMeasurements?: readonly ExerciseMeasurementKey[];
  supportedCameraViews: readonly CameraView[];
  cameraViewMetadata?: ExerciseCameraViewMetadata;
  armConfiguration?: ExerciseArmConfiguration;
  isImplemented: boolean;
  createTracker: ExerciseTrackerFactory<TStage, TMeasurements, TOptions> | null;
  resetBehavior: ExerciseResetBehavior;
  stages: readonly TStage[];
}

export const ExerciseSelectionReason = {
  NOT_REGISTERED: 'NOT_REGISTERED',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
} as const;

export type ExerciseSelectionReason =
  (typeof ExerciseSelectionReason)[keyof typeof ExerciseSelectionReason];

export interface ExerciseSelectionStatus {
  selectedExerciseId: ExerciseTypeId;
  isSupported: boolean;
  isImplemented: boolean;
  reason: ExerciseSelectionReason | null;
  message: string | null;
}
