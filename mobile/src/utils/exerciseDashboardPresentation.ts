/**
 * Pure presentation logic and view-model builders for the multi-exercise
 * selector and dynamic exercise dashboard (STEP 6.1.4).
 *
 * Kept framework-agnostic (zero React Native imports) so all selector
 * availability rules, discriminated dashboard routing, reliability messaging,
 * stale-measurement masking, and squat telemetry-switch safeguards are
 * directly unit-testable under Node 22 `--experimental-strip-types`.
 */

import {
  AnatomicalSide,
  CommonMovementStage,
  ExerciseId,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
  type ExerciseDefinition,
  type ExerciseFrameOutput,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import {
  isSquatExerciseOutput,
  type SquatExerciseMeasurements,
} from '../exercises/squatTrackerAdapter.ts';
import {
  isBicepCurlExerciseOutput,
  type BicepCurlExerciseMeasurements,
} from '../exercises/bicepCurlTracker.ts';
import {
  isPushUpExerciseOutput,
  type PushUpMeasurements,
} from '../exercises/pushUpTracker.ts';
import {
  isPlankExerciseOutput,
  type PlankMeasurements,
} from '../exercises/plankTracker.ts';
import {
  isGluteBridgeExerciseOutput,
  type GluteBridgeMeasurements,
} from '../exercises/gluteBridgeTracker.ts';
import {
  isLungeExerciseOutput,
  type LungeMeasurements,
} from '../exercises/lungeTracker.ts';
import {
  isCalfRaiseExerciseOutput,
  type CalfRaiseMeasurements,
} from '../exercises/calfRaiseTracker.ts';
import {
  isJumpingJackExerciseOutput,
  type JumpingJackMeasurements,
} from '../exercises/jumpingJackTracker.ts';
import {
  isShoulderPressExerciseOutput,
  type ShoulderPressMeasurements,
} from '../exercises/shoulderPressTracker.ts';
import {
  isLateralRaiseExerciseOutput,
  type LateralRaiseMeasurements,
} from '../exercises/lateralRaiseTracker.ts';
import { PushUpEligibilityStatus } from './pushUpPosition.ts';
import { PlankEligibilityStatus } from './plankPosition.ts';
import { GluteBridgeEligibilityStatus } from './gluteBridgePosition.ts';
import { LungeStanceStatus } from './lungeStage.ts';
import { CalfRaiseEligibilityStatus } from './calfRaisePosition.ts';
import { JumpingJackEligibilityStatus } from './jumpingJackMetrics.ts';
import { ShoulderPressEligibilityStatus } from './shoulderPressMetrics.ts';
import { LateralRaiseEligibilityStatus } from './lateralRaiseMetrics.ts';
import {
  extractExerciseMeasurementSnapshot,
  type ExtractMeasurementProfileOptions,
} from '../analysis/exerciseMeasurementProfiles.ts';
import {
  ExerciseMeasurementStatus,
  type ExerciseMeasurementSnapshot,
  type ExerciseProfileMeasurement,
} from '../types/performance.ts';
import { CameraView } from './torsoInclination.ts';
import type { TorsoObservationRecorder } from './torsoValidation.ts';

export type StatusTone = 'success' | 'info' | 'warning' | 'error' | 'neutral';

export interface ExerciseSelectorOption {
  id: ExerciseTypeId;
  displayName: string;
  icon: string;
  isImplemented: boolean;
  isActive: boolean;
  disabled: boolean;
  accessibilityLabel: string;
}

export interface TrackingStatusPresentation {
  label: string;
  detail: string;
  tone: StatusTone;
}

export interface EligibilityBadgePresentation {
  status: string;
  label: string;
  tone: StatusTone;
}

export interface DiagnosticRow {
  label: string;
  value: string;
  isWarning?: boolean;
}

export interface SquatDashboardViewModel {
  kind: 'squat';
  exerciseId: typeof ExerciseId.SQUAT;
  exerciseName: string;
  trackingStatus: TrackingStatusPresentation;
  measurements: SquatExerciseMeasurements;
  sessionNote: string;
}

export interface BicepCurlDashboardViewModel {
  kind: 'bicep_curl';
  exerciseId: typeof ExerciseId.BICEP_CURL;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedArm: AnatomicalSide;
  trackingModeLabel: string;
  activeElbowText: string;
  leftElbowText: string;
  rightElbowText: string;
  leftElbowReliable: boolean;
  rightElbowReliable: boolean;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface PushUpDashboardViewModel {
  kind: 'push_up';
  exerciseId: typeof ExerciseId.PUSH_UP;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedSide: AnatomicalSide;
  activeElbowText: string;
  eligibilityBadge: EligibilityBadgePresentation;
  hipAngleText: string;
  kneeAngleText: string;
  hipDisplacementText: string;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface PlankDashboardViewModel {
  kind: 'plank';
  exerciseId: typeof ExerciseId.PLANK;
  exerciseName: string;
  stage: string;
  reps: 0;
  isInProgress: boolean;
  holdDurationSec: number;
  holdDurationText: string;
  isHolding: boolean;
  selectedSide: AnatomicalSide;
  eligibilityBadge: EligibilityBadgePresentation;
  bodyLineText: string;
  hipAngleText: string;
  elbowAngleText: string;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface GluteBridgeDashboardViewModel {
  kind: 'glute_bridge';
  exerciseId: typeof ExerciseId.GLUTE_BRIDGE;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedSide: AnatomicalSide;
  activeHipText: string;
  activeKneeText: string;
  eligibilityBadge: EligibilityBadgePresentation;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface LungeDashboardViewModel {
  kind: 'lunge';
  exerciseId: typeof ExerciseId.LUNGE;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedLeadLeg: AnatomicalSide;
  leadKneeText: string;
  trailKneeText: string;
  leadHipText: string;
  stanceBadge: EligibilityBadgePresentation;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface CalfRaiseDashboardViewModel {
  kind: 'calf_raise';
  exerciseId: typeof ExerciseId.CALF_RAISE;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedSide: AnatomicalSide;
  heelElevationText: string;
  footPitchText: string;
  eligibilityBadge: EligibilityBadgePresentation;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface JumpingJackDashboardViewModel {
  kind: 'jumping_jack';
  exerciseId: typeof ExerciseId.JUMPING_JACK;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  armsElevationText: string;
  stanceWidthText: string;
  eligibilityBadge: EligibilityBadgePresentation;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface ShoulderPressDashboardViewModel {
  kind: 'shoulder_press';
  exerciseId: typeof ExerciseId.SHOULDER_PRESS;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedArm: AnatomicalSide;
  activeElbowText: string;
  upperArmText: string;
  wristHeightText: string;
  eligibilityBadge: EligibilityBadgePresentation;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface LateralRaiseDashboardViewModel {
  kind: 'lateral_raise';
  exerciseId: typeof ExerciseId.LATERAL_RAISE;
  exerciseName: string;
  stage: string;
  reps: number;
  isInProgress: boolean;
  selectedArm: AnatomicalSide;
  upperArmText: string;
  activeElbowText: string;
  eligibilityBadge: EligibilityBadgePresentation;
  cameraGuidance: string;
  trackingStatus: TrackingStatusPresentation;
  diagnosticRows: DiagnosticRow[];
  sessionNote: string;
}

export interface UnsupportedDashboardViewModel {
  kind: 'unsupported';
  exerciseId: ExerciseTypeId;
  exerciseName: string;
  stage: string;
  reps: number;
  reason: string;
  trackingStatus: TrackingStatusPresentation;
  sessionNote: string;
}

export type ExerciseDashboardViewModel =
  | SquatDashboardViewModel
  | BicepCurlDashboardViewModel
  | PushUpDashboardViewModel
  | PlankDashboardViewModel
  | GluteBridgeDashboardViewModel
  | LungeDashboardViewModel
  | CalfRaiseDashboardViewModel
  | JumpingJackDashboardViewModel
  | ShoulderPressDashboardViewModel
  | LateralRaiseDashboardViewModel
  | UnsupportedDashboardViewModel;

export const SESSION_SWITCH_NOTICE =
  'Switching exercises starts a new session (reps are not saved to history yet).';

export const EXPERIMENTAL_TRACKING_DISCLAIMER =
  'Experimental movement cycle tracking — not technique or safety assessment.';

const EXERCISE_ICONS: Record<string, string> = {
  [ExerciseId.SQUAT]: '🏋️',
  [ExerciseId.BICEP_CURL]: '💪',
  [ExerciseId.PUSH_UP]: '🤸',
  [ExerciseId.PLANK]: '🧘',
  [ExerciseId.GLUTE_BRIDGE]: '🌉',
  [ExerciseId.LUNGE]: '🦵',
  [ExerciseId.CALF_RAISE]: '🦶',
  [ExerciseId.JUMPING_JACK]: '⭐',
  [ExerciseId.SHOULDER_PRESS]: '🙌',
  [ExerciseId.LATERAL_RAISE]: '🪽',
};

/**
 * Derive selectable exercise options directly from `ExerciseRegistry` definitions.
 */
export function buildExerciseSelectorOptions(
  definitions: readonly ExerciseDefinition<any, any, any>[],
  activeExerciseId: ExerciseTypeId
): ExerciseSelectorOption[] {
  return definitions.map((def) => {
    const available =
      def.isImplemented === true && typeof def.createTracker === 'function';
    const isActive = def.id === activeExerciseId;
    return {
      id: def.id,
      displayName: def.displayName,
      icon: EXERCISE_ICONS[def.id] ?? '⚡',
      isImplemented: available,
      isActive,
      disabled: !available,
      accessibilityLabel: available
        ? `${def.displayName}${isActive ? ', selected' : ''}`
        : `${def.displayName}, unavailable`,
    };
  });
}

/**
 * Format an angle in degrees or return a neutral placeholder when missing,
 * unreliable, or non-finite. Never displays NaN or stale values.
 */
export function formatAngleDegrees(
  value: number | null | undefined,
  isReliable: boolean = true,
  unavailableLabel: string = '--'
): string {
  if (
    !isReliable ||
    value === null ||
    value === undefined ||
    !Number.isFinite(value)
  ) {
    return unavailableLabel;
  }
  return `${Math.round(value)}°`;
}

export function formatHoldDurationSec(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '0.0s';
  }
  return `${seconds.toFixed(1)}s`;
}

export function getGenericEligibilityPresentation(
  status: string,
  notEligibleLabel: string = 'Position not recognized',
  cannotAssessLabel: string = 'Cannot assess position'
): EligibilityBadgePresentation {
  if (status === 'ELIGIBLE') {
    return { status, label: 'Tracking available', tone: 'success' };
  }
  if (status === 'NOT_ELIGIBLE' || status === 'UNSUPPORTED_VARIATION') {
    return { status, label: notEligibleLabel, tone: 'warning' };
  }
  return { status, label: cannotAssessLabel, tone: 'neutral' };
}

/**
 * Beginner-friendly push-up position eligibility label (non-judgmental; never
 * translates eligibility into form quality or safety guarantees).
 */
export function getPushUpEligibilityPresentation(
  status: PushUpEligibilityStatus
): EligibilityBadgePresentation {
  if (status === PushUpEligibilityStatus.ELIGIBLE) {
    return {
      status,
      label: 'Tracking available',
      tone: 'success',
    };
  }
  if (status === PushUpEligibilityStatus.NOT_ELIGIBLE) {
    return {
      status,
      label: 'Position not recognized',
      tone: 'warning',
    };
  }
  return {
    status,
    label: 'Cannot assess position',
    tone: 'neutral',
  };
}

/**
 * Build clear, non-clinical tracking status messaging covering person detection,
 * tracking loss, side visibility, camera view, and experimental tracking notice.
 */
export function getTrackingStatusPresentation(
  output: ExerciseFrameOutput<any, any>,
  isPersonDetected: boolean,
  isStale: boolean = false
): TrackingStatusPresentation {
  if (output.lifecycleStatus === TrackerLifecycleStatus.UNSUPPORTED) {
    return {
      label: 'Exercise unavailable',
      detail:
        output.reliability.reasons[0] ??
        'Selected exercise is not currently available.',
      tone: 'error',
    };
  }

  if (!isPersonDetected) {
    return {
      label: 'No person detected',
      detail: 'Step into full camera view to begin tracking.',
      tone: 'warning',
    };
  }

  if (isStale || output.lifecycleStatus === TrackerLifecycleStatus.PAUSED) {
    return {
      label: 'Tracking paused',
      detail: 'Waiting for fresh camera frames. Completed reps are preserved.',
      tone: 'warning',
    };
  }

  if (isPushUpExerciseOutput(output)) {
    const elig = output.measurements.positionEligibility.status;
    if (elig === PushUpEligibilityStatus.NOT_ELIGIBLE) {
      return {
        label: 'Position not recognized',
        detail:
          'Move into a standard floor push-up position in side view to begin.',
        tone: 'warning',
      };
    }
    if (elig === PushUpEligibilityStatus.CANNOT_ASSESS) {
      if (output.reliability.cameraView === CameraView.FRONT) {
        return {
          label: 'Unsupported camera view',
          detail:
            'Front/head-on view cannot assess 2D push-up posture; use side view.',
          tone: 'warning',
        };
      }
      return {
        label: 'Cannot assess position',
        detail:
          'Keep selected-side shoulder, wrist, hip, and ankle visible in side view.',
        tone: 'warning',
      };
    }
    if (output.reliability.isTrackingLost) {
      return {
        label: 'Selected body side not visible',
        detail:
          'Keep your selected arm and body side in frame; completed reps are preserved.',
        tone: 'warning',
      };
    }
  }

  if (isBicepCurlExerciseOutput(output) && output.reliability.isTrackingLost) {
    return {
      label: 'Selected arm not visible',
      detail:
        'Keep your selected shoulder, elbow, and wrist visible in side view.',
      tone: 'warning',
    };
  }

  if (isPlankExerciseOutput(output)) {
    const elig = output.measurements.positionEligibility.status;
    if (elig === PlankEligibilityStatus.NOT_ELIGIBLE) {
      return {
        label: 'Position not recognized',
        detail:
          'Move into a forearm plank in side view; hold timer is paused.',
        tone: 'warning',
      };
    }
    if (elig === PlankEligibilityStatus.CANNOT_ASSESS) {
      return {
        label: 'Cannot assess plank position',
        detail:
          'Keep selected-side shoulder, elbow, hip, and ankle visible in side view.',
        tone: 'warning',
      };
    }
  }

  if (isGluteBridgeExerciseOutput(output)) {
    const elig = output.measurements.positionEligibility.status;
    if (elig === GluteBridgeEligibilityStatus.NOT_ELIGIBLE) {
      return {
        label: 'Position not recognized',
        detail:
          'Lie supine with knees bent in side view to track glute bridge cycles.',
        tone: 'warning',
      };
    }
    if (elig === GluteBridgeEligibilityStatus.CANNOT_ASSESS) {
      return {
        label: 'Cannot assess position',
        detail:
          'Keep selected-side shoulder, hip, knee, and ankle visible in side view.',
        tone: 'warning',
      };
    }
  }

  if (isLungeExerciseOutput(output)) {
    if (output.measurements.stanceEvaluation.status === LungeStanceStatus.UNSUPPORTED_VARIATION) {
      return {
        label: 'Unsupported lunge stance',
        detail:
          'Use a stationary split stance in side view with your selected lead leg forward.',
        tone: 'warning',
      };
    }
    if (output.measurements.stanceEvaluation.status === LungeStanceStatus.CANNOT_ASSESS) {
      return {
        label: 'Cannot assess stance',
        detail:
          'Keep hips, knees, and ankles visible in side view to track split-stance lunges.',
        tone: 'warning',
      };
    }
  }

  if (isCalfRaiseExerciseOutput(output)) {
    const elig = output.measurements.positionEligibility.status;
    if (output.measurements.footLandmarksUnavailable) {
      return {
        label: 'Selected foot not clearly visible',
        detail:
          'Keep selected-side ankle, heel, and toe clearly visible in side view.',
        tone: 'warning',
      };
    }
    if (elig === CalfRaiseEligibilityStatus.NOT_ELIGIBLE) {
      return {
        label: 'Position not recognized',
        detail:
          'Stand upright with straight legs in side view to track standing calf raises.',
        tone: 'warning',
      };
    }
    if (elig === CalfRaiseEligibilityStatus.CANNOT_ASSESS) {
      return {
        label: 'Cannot assess position',
        detail:
          'Keep selected-side body and foot landmarks visible in side view.',
        tone: 'warning',
      };
    }
  }

  if (isJumpingJackExerciseOutput(output)) {
    if (output.measurements.isFrontViewRecommended) {
      return {
        label: 'Front view recommended',
        detail:
          'Face the camera directly so both arms and legs are separated horizontally.',
        tone: 'warning',
      };
    }
    if (output.measurements.bilateralLandmarksUnavailable) {
      return {
        label: 'Required bilateral landmarks unavailable',
        detail:
          'Step back so both shoulders, wrists, hips, and ankles remain in frame.',
        tone: 'warning',
      };
    }
    if (
      output.measurements.bilateralEvaluation.status ===
      JumpingJackEligibilityStatus.NOT_ELIGIBLE
    ) {
      return {
        label: 'Position not recognized',
        detail: 'Stand upright facing the camera to track jumping jacks.',
        tone: 'warning',
      };
    }
  }

  if (isShoulderPressExerciseOutput(output)) {
    const elig = output.measurements.positionEligibility.status;
    if (elig === ShoulderPressEligibilityStatus.NOT_ELIGIBLE) {
      return {
        label: 'Position not recognized',
        detail: 'Stand upright facing the camera to track shoulder press cycles.',
        tone: 'warning',
      };
    }
    if (elig === ShoulderPressEligibilityStatus.CANNOT_ASSESS) {
      return {
        label: 'Selected arm not clearly visible',
        detail:
          'Keep selected shoulder, elbow, wrist, and hip visible in front or 45° view.',
        tone: 'warning',
      };
    }
  }

  if (isLateralRaiseExerciseOutput(output)) {
    if (output.measurements.isFrontViewRecommended) {
      return {
        label: 'Front view recommended',
        detail:
          'Face the camera directly so lateral arm abduction is visible in 2D.',
        tone: 'warning',
      };
    }
    const elig = output.measurements.positionEligibility.status;
    if (elig === LateralRaiseEligibilityStatus.NOT_ELIGIBLE) {
      return {
        label: 'Position not recognized',
        detail:
          'Stand upright with a straight or slightly soft elbow in front view.',
        tone: 'warning',
      };
    }
    if (elig === LateralRaiseEligibilityStatus.CANNOT_ASSESS) {
      return {
        label: 'Selected arm not clearly visible',
        detail:
          'Keep selected shoulder, elbow, wrist, and hip visible in front view.',
        tone: 'warning',
      };
    }
  }

  if (
    output.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST ||
    output.reliability.isTrackingLost
  ) {
    return {
      label: 'Tracking lost',
      detail:
        'Return to camera view; completed repetitions are preserved.',
      tone: 'warning',
    };
  }

  if (output.reliability.level === TrackingReliabilityLevel.DEGRADED) {
    if (
      output.exerciseId === ExerciseId.SQUAT &&
      output.reliability.cameraView === CameraView.FRONT
    ) {
      return {
        label: 'Tracking active (Front view)',
        detail:
          'Rep counting active; 2D torso inclination requires side or 45° view.',
        tone: 'info',
      };
    }
    if (
      output.reliability.cameraView === CameraView.FRONT ||
      output.reliability.cameraView === CameraView.THREE_QUARTER
    ) {
      return {
        label: 'Unsupported camera view',
        detail:
          'Side camera view is preferred for experimental 2D tracking.',
        tone: 'warning',
      };
    }
    return {
      label: 'Unreliable measurement',
      detail:
        output.reliability.reasons[0] ??
        'Adjust lighting or position for clearer landmark visibility.',
      tone: 'warning',
    };
  }

  if (output.reliability.level === TrackingReliabilityLevel.UNRELIABLE) {
    return {
      label: 'Unreliable measurement',
      detail:
        output.reliability.reasons[0] ??
        'Landmarks are unstable; adjust camera distance or lighting.',
      tone: 'warning',
    };
  }

  return {
    label: 'Tracking active',
    detail: EXPERIMENTAL_TRACKING_DISCLAIMER,
    tone: 'success',
  };
}

export interface BuildDashboardViewModelOptions {
  isPersonDetected: boolean;
  isStale?: boolean;
  activeDefinition?: ExerciseDefinition<any, any, any> | null;
}

/**
 * Build a strongly typed discriminated dashboard view-model from the active
 * `ExerciseFrameOutput`. Masks stale angles and stages whenever tracking is
 * stale or no person is detected.
 */
export function buildExerciseDashboardViewModel(
  output: ExerciseFrameOutput<any, any>,
  options: BuildDashboardViewModelOptions
): ExerciseDashboardViewModel {
  const { isPersonDetected, isStale = false, activeDefinition = null } = options;
  const trackingStatus = getTrackingStatusPresentation(
    output,
    isPersonDetected,
    isStale
  );
  const maskLiveMeasurements = !isPersonDetected || isStale;

  if (isSquatExerciseOutput(output)) {
    return {
      kind: 'squat',
      exerciseId: ExerciseId.SQUAT,
      exerciseName: activeDefinition?.displayName ?? 'Squat',
      trackingStatus,
      measurements: output.measurements,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isBicepCurlExerciseOutput(output)) {
    const m: BicepCurlExerciseMeasurements = output.measurements;
    const stage = maskLiveMeasurements
      ? CommonMovementStage.UNKNOWN
      : output.stage.stage;
    const activeElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(
          m.activeElbowAngle,
          output.reliability.isReliableForStaging
        );
    const leftElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.leftArm.smoothedAngleDeg, m.leftArm.isValid);
    const rightElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.rightArm.smoothedAngleDeg, m.rightArm.isValid);

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'MODE & ARM',
        value: `Single-Arm (${m.selectedArm})`,
      },
      {
        label: 'L / R ELBOW',
        value: `L: ${leftElbowText}${m.leftArm.isValid ? '' : ' (unreliable)'} | R: ${rightElbowText}${m.rightArm.isValid ? '' : ' (unreliable)'}`,
      },
      {
        label: 'CAMERA VIEW',
        value: `${output.reliability.cameraView} (Side preferred)`,
      },
      {
        label: 'RELIABILITY',
        value: `${output.reliability.level} (src: ${output.stage.source})`,
        isWarning: output.reliability.level !== TrackingReliabilityLevel.RELIABLE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'bicep_curl',
      exerciseId: ExerciseId.BICEP_CURL,
      exerciseName: activeDefinition?.displayName ?? 'Bicep Curl',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedArm: m.selectedArm,
      trackingModeLabel: 'Single-Arm',
      activeElbowText,
      leftElbowText,
      rightElbowText,
      leftElbowReliable: !maskLiveMeasurements && m.leftArm.isValid,
      rightElbowReliable: !maskLiveMeasurements && m.rightArm.isValid,
      cameraGuidance: 'Side view preferred · Experimental tracking',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isPushUpExerciseOutput(output)) {
    const m: PushUpMeasurements = output.measurements;
    const stage = maskLiveMeasurements
      ? CommonMovementStage.UNKNOWN
      : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? PushUpEligibilityStatus.CANNOT_ASSESS
      : m.positionEligibility.status;
    const eligibilityBadge = getPushUpEligibilityPresentation(eligibilityStatus);

    const activeElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(
          m.activeElbowAngle,
          output.reliability.isReliableForStaging
        );
    const hipAngleText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.selectedHipAngle, m.selectedHipAngle !== null);
    const kneeAngleText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.selectedKneeAngle, m.selectedKneeAngle !== null);

    const hipDisplacementText =
      !maskLiveMeasurements &&
      m.hipDisplacementPx !== null &&
      m.hipDisplacementRatio !== null &&
      Number.isFinite(m.hipDisplacementPx)
        ? `${m.hipDisplacementPx >= 0 ? '+' : ''}${Math.round(m.hipDisplacementPx)}px (${(m.hipDisplacementRatio * 100).toFixed(1)}%)`
        : '--';

    const leftElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.leftElbow.smoothedAngleDeg, m.leftElbow.isValid);
    const rightElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.rightElbow.smoothedAngleDeg, m.rightElbow.isValid);

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'SIDE & ELIGIBILITY',
        value: `${m.selectedSide} · ${eligibilityStatus}`,
        isWarning: eligibilityStatus !== PushUpEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'L / R ELBOW',
        value: `L: ${leftElbowText} | R: ${rightElbowText}`,
      },
      {
        label: 'HIP / KNEE',
        value: `Hip: ${hipAngleText} | Knee: ${kneeAngleText}`,
      },
      {
        label: 'BODY LINE (2D)',
        value: `Sh-Hip: ${formatAngleDegrees(m.shoulderToHipInclinationDeg, !maskLiveMeasurements)} | Sh-Ank: ${formatAngleDegrees(m.shoulderToAnkleInclinationDeg, !maskLiveMeasurements)}`,
      },
      {
        label: 'HIP OFFSET (EXP)',
        value: hipDisplacementText,
      },
      {
        label: 'CAMERA VIEW',
        value: `${m.cameraView} (Side preferred)`,
        isWarning: m.cameraView !== CameraView.SIDE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'push_up',
      exerciseId: ExerciseId.PUSH_UP,
      exerciseName: activeDefinition?.displayName ?? 'Push-Up',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedSide: m.selectedSide,
      activeElbowText,
      eligibilityBadge,
      hipAngleText,
      kneeAngleText,
      hipDisplacementText,
      cameraGuidance: 'Side view preferred · Standard floor push-up (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isPlankExerciseOutput(output)) {
    const m: PlankMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? PlankEligibilityStatus.CANNOT_ASSESS
      : m.positionEligibility.status;
    const eligibilityBadge = getGenericEligibilityPresentation(eligibilityStatus);
    const bodyLineText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.torsoInclinationDeg, m.torsoInclinationDeg !== null);
    const hipAngleText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.bodyInclinationDeg, m.bodyInclinationDeg !== null);
    const elbowAngleText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.activeElbowAngle, m.activeElbowAngle !== null);
    const holdDurationSec = output.repetition.holdDurationSec ?? m.holdDurationSec;
    const camView = m.positionEligibility.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'SIDE & ELIGIBILITY',
        value: `${m.selectedSide} · ${eligibilityStatus}`,
        isWarning: eligibilityStatus !== PlankEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'HOLD DURATION',
        value: `${formatHoldDurationSec(holdDurationSec)} (${m.isHolding ? 'HOLDING' : 'PAUSED'})`,
      },
      {
        label: 'ELBOW / BODY',
        value: `Elbow: ${elbowAngleText} | Body: ${hipAngleText}`,
      },
      {
        label: 'BODY LINE (2D)',
        value: `Sh-Hip: ${bodyLineText} | Sh-Ank: ${hipAngleText}`,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Side preferred)`,
        isWarning: camView !== CameraView.SIDE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'plank',
      exerciseId: ExerciseId.PLANK,
      exerciseName: activeDefinition?.displayName ?? 'Forearm Plank',
      stage,
      reps: 0,
      isInProgress: !maskLiveMeasurements && m.isHolding,
      holdDurationSec,
      holdDurationText: formatHoldDurationSec(holdDurationSec),
      isHolding: !maskLiveMeasurements && m.isHolding,
      selectedSide: m.selectedSide,
      eligibilityBadge,
      bodyLineText,
      hipAngleText,
      elbowAngleText,
      cameraGuidance: 'Side view preferred · Forearm plank hold timer (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isGluteBridgeExerciseOutput(output)) {
    const m: GluteBridgeMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? GluteBridgeEligibilityStatus.CANNOT_ASSESS
      : m.positionEligibility.status;
    const eligibilityBadge = getGenericEligibilityPresentation(eligibilityStatus);
    const activeHipText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.activeHipAngle, output.reliability.isReliableForStaging);
    const activeKneeText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.activeKneeAngle, m.activeKneeAngle !== null);
    const camView = m.positionEligibility.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'SIDE & ELIGIBILITY',
        value: `${m.selectedSide} · ${eligibilityStatus}`,
        isWarning: eligibilityStatus !== GluteBridgeEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'HIP / KNEE',
        value: `Hip: ${activeHipText} | Knee: ${activeKneeText}`,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Side preferred)`,
        isWarning: camView !== CameraView.SIDE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'glute_bridge',
      exerciseId: ExerciseId.GLUTE_BRIDGE,
      exerciseName: activeDefinition?.displayName ?? 'Glute Bridge',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedSide: m.selectedSide,
      activeHipText,
      activeKneeText,
      eligibilityBadge,
      cameraGuidance: 'Side view preferred · Supine glute bridge (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isLungeExerciseOutput(output)) {
    const m: LungeMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const stanceStatus = maskLiveMeasurements
      ? LungeStanceStatus.CANNOT_ASSESS
      : m.stanceEvaluation.status;
    const stanceBadge = getGenericEligibilityPresentation(
      stanceStatus,
      'Unsupported stance',
      'Cannot assess stance'
    );
    const leadKneeText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.leadKneeAngle, output.reliability.isReliableForStaging);
    const splitRatio = m.stanceEvaluation.ankleSplitRatio;
    const trailKneeText =
      !maskLiveMeasurements && splitRatio !== null && Number.isFinite(splitRatio)
        ? `${splitRatio.toFixed(2)}x`
        : '--';
    const leadHipText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.leadHipAngle, m.leadHipAngle !== null);
    const camView = m.stanceEvaluation.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'LEAD LEG & STANCE',
        value: `${m.leadLeg} · ${stanceStatus}`,
        isWarning: stanceStatus !== LungeStanceStatus.ELIGIBLE,
      },
      {
        label: 'LEAD KNEE / SPLIT',
        value: `Knee: ${leadKneeText} | Split: ${trailKneeText}`,
      },
      {
        label: 'LEAD HIP',
        value: leadHipText,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Side preferred)`,
        isWarning: camView !== CameraView.SIDE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'lunge',
      exerciseId: ExerciseId.LUNGE,
      exerciseName: activeDefinition?.displayName ?? 'Stationary Lunge',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedLeadLeg: m.leadLeg,
      leadKneeText,
      trailKneeText,
      leadHipText,
      stanceBadge,
      cameraGuidance: 'Side view preferred · Stationary split-stance lunge (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isCalfRaiseExerciseOutput(output)) {
    const m: CalfRaiseMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? CalfRaiseEligibilityStatus.CANNOT_ASSESS
      : m.positionEligibility.status;
    const eligibilityBadge = getGenericEligibilityPresentation(eligibilityStatus);
    const heelElevationText =
      !maskLiveMeasurements &&
      m.smoothedHeelElevationRatio !== null &&
      Number.isFinite(m.smoothedHeelElevationRatio)
        ? `${Math.round(m.smoothedHeelElevationRatio * 100)}%`
        : '--';
    const footPitchText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.footPitchDeg, m.footPitchDeg !== null);
    const camView = m.positionEligibility.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'SIDE & ELIGIBILITY',
        value: `${m.selectedSide} · ${eligibilityStatus}`,
        isWarning: eligibilityStatus !== CalfRaiseEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'HEEL LIFT / PITCH',
        value: `Lift: ${heelElevationText} | Pitch: ${footPitchText}`,
      },
      {
        label: 'FOOT LANDMARKS',
        value: m.footLandmarksUnavailable ? 'Unavailable' : 'Visible',
        isWarning: m.footLandmarksUnavailable,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Side preferred)`,
        isWarning: camView !== CameraView.SIDE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'calf_raise',
      exerciseId: ExerciseId.CALF_RAISE,
      exerciseName: activeDefinition?.displayName ?? 'Calf Raise',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedSide: m.selectedSide,
      heelElevationText,
      footPitchText,
      eligibilityBadge,
      cameraGuidance: 'Side view preferred · Standing calf raise (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isJumpingJackExerciseOutput(output)) {
    const m: JumpingJackMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? JumpingJackEligibilityStatus.CANNOT_ASSESS
      : m.bilateralEvaluation.status;
    const eligibilityBadge = getGenericEligibilityPresentation(eligibilityStatus);
    const lArm = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.leftArmElevationDeg, m.leftArmElevationDeg !== null);
    const rArm = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.rightArmElevationDeg, m.rightArmElevationDeg !== null);
    const armsElevationText =
      lArm === '--' || rArm === '--' ? '--' : `${lArm} / ${rArm}`;
    const stanceWidthText =
      !maskLiveMeasurements &&
      m.stanceWidthRatio !== null &&
      Number.isFinite(m.stanceWidthRatio)
        ? `${m.stanceWidthRatio.toFixed(2)}x`
        : '--';
    const camView = m.bilateralEvaluation.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'BILATERAL STATUS',
        value: `${eligibilityStatus} · ${camView}`,
        isWarning: eligibilityStatus !== JumpingJackEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'L / R ARMS',
        value: `L: ${lArm} | R: ${rArm}`,
      },
      {
        label: 'STANCE WIDTH',
        value: `${stanceWidthText} shoulder width`,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Front preferred)`,
        isWarning: camView !== CameraView.FRONT,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'jumping_jack',
      exerciseId: ExerciseId.JUMPING_JACK,
      exerciseName: activeDefinition?.displayName ?? 'Jumping Jack',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      armsElevationText,
      stanceWidthText,
      eligibilityBadge,
      cameraGuidance: 'Front view preferred · Coordinated arms & legs (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isShoulderPressExerciseOutput(output)) {
    const m: ShoulderPressMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? ShoulderPressEligibilityStatus.CANNOT_ASSESS
      : m.positionEligibility.status;
    const eligibilityBadge = getGenericEligibilityPresentation(eligibilityStatus);
    const activeElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.activeElbowAngleDeg, output.reliability.isReliableForStaging);
    const upperArmText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.upperArmElevationDeg, m.upperArmElevationDeg !== null);
    const wristHeightText =
      !maskLiveMeasurements &&
      m.wristRelativeHeightRatio !== null &&
      Number.isFinite(m.wristRelativeHeightRatio)
        ? `${Math.round(m.wristRelativeHeightRatio * 100)}%`
        : '--';
    const camView = m.positionEligibility.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'ARM & ELIGIBILITY',
        value: `Single-Arm (${m.selectedSide}) · ${eligibilityStatus}`,
        isWarning: eligibilityStatus !== ShoulderPressEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'ELBOW / UPPER ARM',
        value: `Elb: ${activeElbowText} | Arm: ${upperArmText}`,
      },
      {
        label: 'WRIST HEIGHT',
        value: `${wristHeightText} torso above shoulder`,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Front / 45° preferred)`,
        isWarning: camView === CameraView.SIDE,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'shoulder_press',
      exerciseId: ExerciseId.SHOULDER_PRESS,
      exerciseName: activeDefinition?.displayName ?? 'Shoulder Press',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedArm: m.selectedSide,
      activeElbowText,
      upperArmText,
      wristHeightText,
      eligibilityBadge,
      cameraGuidance: 'Front or 45° view preferred · Single-arm press (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  if (isLateralRaiseExerciseOutput(output)) {
    const m: LateralRaiseMeasurements = output.measurements;
    const stage = maskLiveMeasurements ? CommonMovementStage.UNKNOWN : output.stage.stage;
    const eligibilityStatus = maskLiveMeasurements
      ? LateralRaiseEligibilityStatus.CANNOT_ASSESS
      : m.positionEligibility.status;
    const eligibilityBadge = getGenericEligibilityPresentation(eligibilityStatus);
    const upperArmText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.upperArmElevationDeg, output.reliability.isReliableForStaging);
    const activeElbowText = maskLiveMeasurements
      ? '--'
      : formatAngleDegrees(m.activeElbowAngleDeg, m.activeElbowAngleDeg !== null);
    const camView = m.positionEligibility.cameraView;

    const diagnosticRows: DiagnosticRow[] = [
      {
        label: 'ARM & ELIGIBILITY',
        value: `Single-Arm (${m.selectedSide}) · ${eligibilityStatus}`,
        isWarning: eligibilityStatus !== LateralRaiseEligibilityStatus.ELIGIBLE,
      },
      {
        label: 'UPPER ARM / ELBOW',
        value: `Arm: ${upperArmText} | Elb: ${activeElbowText}`,
      },
      {
        label: 'CAMERA VIEW',
        value: `${camView} (Front preferred)`,
        isWarning: camView !== CameraView.FRONT,
      },
    ];
    if (output.reliability.reasons.length > 0) {
      diagnosticRows.push({
        label: 'DIAGNOSTIC',
        value: output.reliability.reasons[0],
        isWarning: true,
      });
    }

    return {
      kind: 'lateral_raise',
      exerciseId: ExerciseId.LATERAL_RAISE,
      exerciseName: activeDefinition?.displayName ?? 'Lateral Raise',
      stage,
      reps: output.repetition.reps,
      isInProgress: maskLiveMeasurements ? false : output.repetition.isInProgress,
      selectedArm: m.selectedSide,
      upperArmText,
      activeElbowText,
      eligibilityBadge,
      cameraGuidance: 'Front view preferred · Single-arm lateral raise (Experimental)',
      trackingStatus,
      diagnosticRows,
      sessionNote: SESSION_SWITCH_NOTICE,
    };
  }

  return {
    kind: 'unsupported',
    exerciseId: output.exerciseId,
    exerciseName: activeDefinition?.displayName ?? String(output.exerciseId),
    stage: CommonMovementStage.UNSUPPORTED,
    reps: 0,
    reason:
      output.reliability.reasons[0] ??
      'Selected exercise is not currently available.',
    trackingStatus,
    sessionNote: SESSION_SWITCH_NOTICE,
  };
}

export interface TelemetrySwitchOutcome {
  didStopRecording: boolean;
  isRecording: boolean;
  recordedFrameCount: number;
}

export interface DashboardMeasurementVisibility {
  snapshot: ExerciseMeasurementSnapshot;
  availableMeasurements: ExerciseProfileMeasurement[];
  unavailableMeasurements: ExerciseProfileMeasurement[];
  limitations: string[];
  hasValidatedCorrectiveFeedback: false;
}

/**
 * Build a transparent breakdown distinguishing available measurements,
 * unavailable/unreliable measurements, tracking limitations, and whether
 * validated corrective feedback is active (always false until validated).
 */
export function buildDashboardMeasurementVisibility(
  output: ExerciseFrameOutput<any, any>,
  options: ExtractMeasurementProfileOptions = {},
): DashboardMeasurementVisibility {
  const snapshot = extractExerciseMeasurementSnapshot(output, options);
  const availableMeasurements = snapshot.measurements.filter(
    (m) => m.status === ExerciseMeasurementStatus.AVAILABLE,
  );
  const unavailableMeasurements = snapshot.measurements.filter(
    (m) => m.status !== ExerciseMeasurementStatus.AVAILABLE,
  );
  return {
    snapshot,
    availableMeasurements,
    unavailableMeasurements,
    limitations: snapshot.limitations,
    hasValidatedCorrectiveFeedback: false,
  };
}

/**
 * Safely finalize active squat torso telemetry recording before switching away
 * from Squat so recorded observations remain exportable and non-squat frames
 * cannot contaminate squat evidence logs.
 */
export function prepareTelemetryForExerciseSwitch(
  recorder: TorsoObservationRecorder,
  isRecording: boolean,
  currentExerciseId: ExerciseTypeId,
  nextExerciseId: ExerciseTypeId
): TelemetrySwitchOutcome {
  if (
    isRecording &&
    currentExerciseId === ExerciseId.SQUAT &&
    nextExerciseId !== ExerciseId.SQUAT
  ) {
    recorder.stopRecording();
    return {
      didStopRecording: true,
      isRecording: false,
      recordedFrameCount: recorder.getObservationCount(),
    };
  }
  return {
    didStopRecording: false,
    isRecording,
    recordedFrameCount: recorder.getObservationCount(),
  };
}
