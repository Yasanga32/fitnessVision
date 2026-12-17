/**
 * Configurable Exercise-Specific Measurement Profiles for all 10 implemented
 * home-workout exercises (STEP 6.3.3, Section 1).
 *
 * Reuses existing tracker outputs and shared joint measurements without
 * duplicating pose inference or altering repetition counting logic.
 */

import {
  ExerciseId,
  ExerciseTrackingMode,
  TrackingReliabilityLevel,
  type ExerciseFrameOutput,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import {
  ExerciseMeasurementStatus,
  type ExerciseMeasurementSnapshot,
  type ExerciseProfileMeasurement,
} from '../types/performance.ts';
import type { Landmark } from '../types/pose.ts';
import { isSquatExerciseOutput } from '../exercises/squatTrackerAdapter.ts';
import { isPushUpExerciseOutput } from '../exercises/pushUpTracker.ts';
import { isBicepCurlExerciseOutput } from '../exercises/bicepCurlTracker.ts';
import { isPlankExerciseOutput } from '../exercises/plankTracker.ts';
import { isGluteBridgeExerciseOutput } from '../exercises/gluteBridgeTracker.ts';
import { isLungeExerciseOutput } from '../exercises/lungeTracker.ts';
import { isCalfRaiseExerciseOutput } from '../exercises/calfRaiseTracker.ts';
import { isJumpingJackExerciseOutput } from '../exercises/jumpingJackTracker.ts';
import { isShoulderPressExerciseOutput } from '../exercises/shoulderPressTracker.ts';
import { isLateralRaiseExerciseOutput } from '../exercises/lateralRaiseTracker.ts';
import {
  LEFT_ELBOW,
  LEFT_HIP,
  LEFT_SHOULDER,
  RIGHT_ELBOW,
  RIGHT_HIP,
  RIGHT_SHOULDER,
  calculateAngle,
  isLandmarkInFrame,
} from '../utils/angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from '../utils/torsoInclination.ts';

export interface MeasurementProfileMetadata {
  exerciseId: ExerciseTypeId;
  trackingMode: ExerciseTrackingMode;
  supportedMetricKeys: readonly string[];
  primaryRangeMetricKey: string | null;
  primaryRangeUnit: 'deg' | 'ratio' | 'sec' | 'percent' | null;
  preferredCameraViews: readonly CameraView[];
  limitations: readonly string[];
}

export interface ExtractMeasurementProfileOptions {
  landmarks?: Landmark[] | null;
  frameWidth?: number;
  frameHeight?: number;
  isStale?: boolean;
  isPersonDetected?: boolean;
}

function makeMetric(
  key: string,
  label: string,
  unit: ExerciseProfileMeasurement['unit'],
  value: number | null | undefined,
  isReliable: boolean,
  unavailableReason?: string,
): ExerciseProfileMeasurement {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return {
      key,
      label,
      unit,
      value: null,
      status: ExerciseMeasurementStatus.UNAVAILABLE,
      isReliable: false,
      reason: unavailableReason ?? 'Measurement unavailable.',
    };
  }
  if (!isReliable) {
    return {
      key,
      label,
      unit,
      value: null,
      status: ExerciseMeasurementStatus.UNRELIABLE,
      isReliable: false,
      reason: unavailableReason ?? 'Measurement unreliable.',
    };
  }
  return {
    key,
    label,
    unit,
    value: Math.round(value * 100) / 100,
    status: ExerciseMeasurementStatus.AVAILABLE,
    isReliable: true,
  };
}

function isLmValid(lm: Landmark | undefined): lm is Landmark {
  if (!lm) return false;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  if (!isLandmarkInFrame(lm)) return false;
  return (lm.visibility ?? 1) >= 0.5 && (lm.presence ?? 1) >= 0.5;
}

export const EXERCISE_MEASUREMENT_PROFILES: Record<
  Exclude<ExerciseTypeId, 'unknown'>,
  MeasurementProfileMetadata
> = {
  [ExerciseId.SQUAT]: {
    exerciseId: ExerciseId.SQUAT,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: ['knee_angle', 'hip_angle', 'torso_inclination'],
    primaryRangeMetricKey: 'knee_angle',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    limitations: [
      '2D torso inclination cannot be assessed from frontal view.',
      'Observed knee/hip angles do not measure joint loading or exercise safety.',
    ],
  },
  [ExerciseId.PUSH_UP]: {
    exerciseId: ExerciseId.PUSH_UP,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: ['elbow_angle', 'shoulder_hip_alignment', 'hip_angle'],
    primaryRangeMetricKey: 'elbow_angle',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.SIDE],
    limitations: [
      '2D side projection cannot verify floor contact or spinal loading.',
    ],
  },
  [ExerciseId.BICEP_CURL]: {
    exerciseId: ExerciseId.BICEP_CURL,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: [
      'elbow_flexion',
      'upper_arm_displacement',
      'torso_inclination',
    ],
    primaryRangeMetricKey: 'elbow_flexion',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.SIDE],
    limitations: [
      'Cannot detect dumbbell presence, weight, or grip orientation.',
    ],
  },
  [ExerciseId.PLANK]: {
    exerciseId: ExerciseId.PLANK,
    trackingMode: ExerciseTrackingMode.HOLD_DURATION,
    supportedMetricKeys: [
      'shoulder_hip_alignment',
      'shoulder_ankle_alignment',
      'hold_duration',
      'tracking_interruptions',
    ],
    primaryRangeMetricKey: null,
    primaryRangeUnit: null,
    preferredCameraViews: [CameraView.SIDE],
    limitations: [
      'Time-based hold metric; 2D alignment does not verify core engagement or floor contact.',
    ],
  },
  [ExerciseId.GLUTE_BRIDGE]: {
    exerciseId: ExerciseId.GLUTE_BRIDGE,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: ['hip_extension_angle', 'knee_angle'],
    primaryRangeMetricKey: 'hip_extension_angle',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.SIDE],
    limitations: [
      '2D hip angle does not verify lumbar curvature or floor contact.',
    ],
  },
  [ExerciseId.LUNGE]: {
    exerciseId: ExerciseId.LUNGE,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: [
      'lead_knee_angle',
      'lead_hip_angle',
      'torso_inclination',
    ],
    primaryRangeMetricKey: 'lead_knee_angle',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.SIDE],
    limitations: [
      'Supports stationary split-stance lunge only; cannot measure knee valgus in side view.',
    ],
  },
  [ExerciseId.CALF_RAISE]: {
    exerciseId: ExerciseId.CALF_RAISE,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: ['heel_elevation_ratio', 'foot_pitch'],
    primaryRangeMetricKey: 'heel_elevation_ratio',
    primaryRangeUnit: 'ratio',
    preferredCameraViews: [CameraView.SIDE],
    limitations: [
      'Projected heel lift cannot verify floor contact or footwear sole height.',
    ],
  },
  [ExerciseId.JUMPING_JACK]: {
    exerciseId: ExerciseId.JUMPING_JACK,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: [
      'left_arm_elevation',
      'right_arm_elevation',
      'stance_width_ratio',
      'arm_coordination_diff',
    ],
    primaryRangeMetricKey: 'stance_width_ratio',
    primaryRangeUnit: 'ratio',
    preferredCameraViews: [CameraView.FRONT],
    limitations: [
      'Cannot verify whether both feet became airborne or physically contacted the floor.',
    ],
  },
  [ExerciseId.SHOULDER_PRESS]: {
    exerciseId: ExerciseId.SHOULDER_PRESS,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: [
      'elbow_extension',
      'upper_arm_elevation',
      'wrist_relative_height',
    ],
    primaryRangeMetricKey: 'elbow_extension',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.FRONT, CameraView.THREE_QUARTER],
    limitations: [
      'Cannot verify dumbbell presence, weight, grip, or shoulder joint loading.',
    ],
  },
  [ExerciseId.LATERAL_RAISE]: {
    exerciseId: ExerciseId.LATERAL_RAISE,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    supportedMetricKeys: ['upper_arm_elevation', 'elbow_angle'],
    primaryRangeMetricKey: 'upper_arm_elevation',
    primaryRangeUnit: 'deg',
    preferredCameraViews: [CameraView.FRONT],
    limitations: [
      'Front view required; cannot verify dumbbell presence, weight, or scapular plane.',
    ],
  },
};

export function getExerciseMeasurementProfile(
  exerciseId: ExerciseTypeId,
): MeasurementProfileMetadata | null {
  if (exerciseId === ExerciseId.UNKNOWN) return null;
  return EXERCISE_MEASUREMENT_PROFILES[exerciseId] ?? null;
}

/**
 * Extract a strongly typed, normalized `ExerciseMeasurementSnapshot` from any
 * of the 10 implemented exercise tracker outputs. Never displays stale values.
 */
export function extractExerciseMeasurementSnapshot(
  output: ExerciseFrameOutput<any, any>,
  options: ExtractMeasurementProfileOptions = {},
): ExerciseMeasurementSnapshot {
  const isStale = options.isStale === true;
  const isPersonDetected = options.isPersonDetected !== false;
  const maskAll = isStale || !isPersonDetected || output.reliability.isTrackingLost;
  const profile = getExerciseMeasurementProfile(output.exerciseId);
  const trackingMode =
    output.repetition.trackingMode ??
    profile?.trackingMode ??
    ExerciseTrackingMode.REPETITIONS;
  const ts = output.diagnostics.timestampSec;
  const cameraView = output.reliability.cameraView;
  const baseReliable = !maskAll && output.reliability.isReliableForStaging;
  const limitations = profile ? [...profile.limitations] : [];

  const measurements: ExerciseProfileMeasurement[] = [];
  let primaryRangeValue: number | null = null;

  if (isSquatExerciseOutput(output)) {
    const sr = output.measurements.stageResult;
    const torso = output.measurements.torsoResult;
    const kneeVal = sr?.kneeAngle ?? null;
    const hipVal = sr?.hipAngle ?? null;
    measurements.push(
      makeMetric('knee_angle', 'Knee Angle', 'deg', kneeVal, baseReliable && kneeVal !== null),
      makeMetric('hip_angle', 'Hip Angle', 'deg', hipVal, baseReliable && hipVal !== null),
      makeMetric(
        'torso_inclination',
        'Torso Inclination',
        'deg',
        torso?.smoothedAngle ?? null,
        !maskAll && Boolean(torso?.isReliable),
        torso?.reasons?.[0] ?? 'Torso inclination unavailable in current view.',
      ),
    );
    primaryRangeValue = baseReliable ? kneeVal : null;
  } else if (isPushUpExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric('elbow_angle', 'Elbow Angle', 'deg', m.activeElbowAngle, baseReliable),
      makeMetric(
        'shoulder_hip_alignment',
        'Shoulder-Hip Line',
        'deg',
        m.shoulderToHipInclinationDeg,
        !maskAll && m.shoulderToHipInclinationDeg !== null,
      ),
      makeMetric(
        'hip_angle',
        'Hip Angle',
        'deg',
        m.selectedHipAngle,
        !maskAll && m.selectedHipAngle !== null,
      ),
    );
    primaryRangeValue = baseReliable ? m.activeElbowAngle : null;
  } else if (isBicepCurlExerciseOutput(output)) {
    const m = output.measurements;
    let upperArmDispDeg: number | null = null;
    let torsoIncDeg: number | null = null;
    if (
      !maskAll &&
      options.landmarks &&
      options.landmarks.length >= 33 &&
      options.frameWidth &&
      options.frameHeight
    ) {
      const isLeft = m.selectedArm === 'LEFT';
      const sh = options.landmarks[isLeft ? LEFT_SHOULDER : RIGHT_SHOULDER];
      const el = options.landmarks[isLeft ? LEFT_ELBOW : RIGHT_ELBOW];
      const hp = options.landmarks[isLeft ? LEFT_HIP : RIGHT_HIP];
      if (isLmValid(sh) && isLmValid(el) && isLmValid(hp)) {
        const shPx: [number, number] = [sh.x * options.frameWidth, sh.y * options.frameHeight];
        const elPx: [number, number] = [el.x * options.frameWidth, el.y * options.frameHeight];
        const hpPx: [number, number] = [hp.x * options.frameWidth, hp.y * options.frameHeight];
        upperArmDispDeg = calculateAngle(hpPx, shPx, elPx);
        torsoIncDeg = calculateTorsoInclinationAngle(hpPx, shPx);
      }
    }
    measurements.push(
      makeMetric('elbow_flexion', 'Elbow Flexion', 'deg', m.activeElbowAngle, baseReliable),
      makeMetric(
        'upper_arm_displacement',
        'Upper-Arm Displacement',
        'deg',
        upperArmDispDeg,
        !maskAll && upperArmDispDeg !== null,
        'Requires shoulder, elbow, and hip landmarks.',
      ),
      makeMetric(
        'torso_inclination',
        'Torso Movement',
        'deg',
        torsoIncDeg,
        !maskAll && torsoIncDeg !== null,
        'Requires shoulder and hip landmarks.',
      ),
    );
    primaryRangeValue = baseReliable ? m.activeElbowAngle : null;
  } else if (isPlankExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric(
        'shoulder_hip_alignment',
        'Shoulder-Hip Line',
        'deg',
        m.torsoInclinationDeg,
        !maskAll && m.torsoInclinationDeg !== null,
      ),
      makeMetric(
        'shoulder_ankle_alignment',
        'Shoulder-Ankle Line',
        'deg',
        m.bodyInclinationDeg,
        !maskAll && m.bodyInclinationDeg !== null,
      ),
      makeMetric('hold_duration', 'Hold Duration', 'sec', m.holdDurationSec, true),
      makeMetric(
        'tracking_interruptions',
        'Tracking Interruptions',
        'count',
        m.interruptionCount,
        true,
      ),
    );
    primaryRangeValue = null;
  } else if (isGluteBridgeExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric('hip_extension_angle', 'Hip Extension', 'deg', m.activeHipAngle, baseReliable),
      makeMetric(
        'knee_angle',
        'Knee Angle',
        'deg',
        m.activeKneeAngle,
        !maskAll && m.activeKneeAngle !== null,
      ),
    );
    primaryRangeValue = baseReliable ? m.activeHipAngle : null;
  } else if (isLungeExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric('lead_knee_angle', 'Lead Knee Angle', 'deg', m.leadKneeAngle, baseReliable),
      makeMetric(
        'lead_hip_angle',
        'Lead Hip Angle',
        'deg',
        m.leadHipAngle,
        !maskAll && m.leadHipAngle !== null,
      ),
      makeMetric(
        'torso_inclination',
        'Torso Inclination',
        'deg',
        m.stanceEvaluation.torsoInclinationDeg,
        !maskAll && m.stanceEvaluation.torsoInclinationDeg !== null,
      ),
    );
    primaryRangeValue = baseReliable ? m.leadKneeAngle : null;
  } else if (isCalfRaiseExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric(
        'heel_elevation_ratio',
        'Heel Elevation',
        'ratio',
        m.smoothedHeelElevationRatio,
        baseReliable,
        m.footLandmarksUnavailable ? 'Foot landmarks unavailable.' : undefined,
      ),
      makeMetric(
        'foot_pitch',
        'Foot Pitch',
        'deg',
        m.footPitchDeg,
        !maskAll && m.footPitchDeg !== null,
      ),
    );
    primaryRangeValue = baseReliable ? m.smoothedHeelElevationRatio : null;
  } else if (isJumpingJackExerciseOutput(output)) {
    const m = output.measurements;
    const coordDiff =
      m.leftArmElevationDeg !== null && m.rightArmElevationDeg !== null
        ? Math.abs(m.leftArmElevationDeg - m.rightArmElevationDeg)
        : null;
    measurements.push(
      makeMetric('left_arm_elevation', 'Left Arm Elevation', 'deg', m.leftArmElevationDeg, baseReliable),
      makeMetric('right_arm_elevation', 'Right Arm Elevation', 'deg', m.rightArmElevationDeg, baseReliable),
      makeMetric('stance_width_ratio', 'Stance Width Ratio', 'ratio', m.stanceWidthRatio, baseReliable),
      makeMetric('arm_coordination_diff', 'Arm Symmetry Delta', 'deg', coordDiff, baseReliable && coordDiff !== null),
    );
    primaryRangeValue = baseReliable ? m.stanceWidthRatio : null;
  } else if (isShoulderPressExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric('elbow_extension', 'Elbow Extension', 'deg', m.activeElbowAngleDeg, baseReliable),
      makeMetric('upper_arm_elevation', 'Upper-Arm Elevation', 'deg', m.upperArmElevationDeg, baseReliable),
      makeMetric('wrist_relative_height', 'Wrist Relative Height', 'ratio', m.wristRelativeHeightRatio, baseReliable),
    );
    primaryRangeValue = baseReliable ? m.activeElbowAngleDeg : null;
  } else if (isLateralRaiseExerciseOutput(output)) {
    const m = output.measurements;
    measurements.push(
      makeMetric('upper_arm_elevation', 'Upper-Arm Elevation', 'deg', m.upperArmElevationDeg, baseReliable),
      makeMetric('elbow_angle', 'Elbow Angle', 'deg', m.activeElbowAngleDeg, baseReliable),
    );
    primaryRangeValue = baseReliable ? m.upperArmElevationDeg : null;
  }

  return {
    exerciseId: output.exerciseId,
    trackingMode,
    timestampSec: ts,
    cameraView,
    reliabilityLevel: maskAll
      ? TrackingReliabilityLevel.UNRELIABLE
      : output.reliability.level,
    isReliableForAnalysis: baseReliable,
    measurements,
    primaryRangeMetricKey: profile?.primaryRangeMetricKey ?? null,
    primaryRangeUnit: profile?.primaryRangeUnit ?? null,
    primaryRangeValue,
    limitations,
  };
}
