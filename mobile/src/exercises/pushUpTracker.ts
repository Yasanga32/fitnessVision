/**
 * Standard Floor Push-Up Exercise Tracker (STEP 6.1.3).
 *
 * Implements the generic `ExerciseTracker` interface for standard floor push-up
 * movement-stage detection and strict repetition counting, integrating:
 * - Preliminary 2D push-up position eligibility (`PushUpPositionGate`)
 * - Selected-side smoothed elbow angle stage detection (`PushUpStageDetector`)
 * - Strict sequential repetition counting (`PushUpRepCounter`)
 * - Observational body-line and joint diagnostics without duplicate smoothing
 *   or technique/safety/injury claims.
 */

import {
  AnatomicalSide,
  ExerciseId,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
} from '../types/exercise.ts';
import type {
  ExerciseFeedbackEvaluator,
  ExerciseFeedbackItem,
  ExerciseFrameInput,
  ExerciseFrameOutput,
  ExerciseTracker,
  ExerciseTrackingReliability,
  MeasurementAvailability,
  MovementStageSnapshot,
} from '../types/exercise.ts';
import {
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  type JointAngleMeasurement,
  type JointKey,
} from '../utils/angles.ts';
import { isValidElbowAngle, isValidTimestamp } from '../utils/bicepCurlStage.ts';
import {
  PushUpEligibilityStatus,
  PushUpPositionGate,
  type PushUpPositionConfig,
  type PushUpPositionEvaluation,
} from '../utils/pushUpPosition.ts';
import {
  DEFAULT_PUSH_UP_SIDE,
  PushUpStage,
  PushUpStageDetector,
  type PushUpStageConfig,
  type PushUpStageResult,
} from '../utils/pushUpStage.ts';
import {
  PushUpRepCounter,
  PushUpRepState,
  type PushUpCounterResult,
} from '../utils/pushUpCounter.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const PUSH_UP_BODY_LINE_MEASUREMENT_KEY = 'PushUp-BodyLine';

export interface PushUpJointSnapshot {
  side: AnatomicalSide;
  jointKey: 'L-Elb' | 'R-Elb';
  landmarks: readonly [number, number, number];
  rawAngleDeg: number | null;
  smoothedAngleDeg: number | null;
  isReliable: boolean;
  isValid: boolean;
  reasons: string[];
}

export interface PushUpMeasurements {
  selectedSide: AnatomicalSide;
  leftElbow: PushUpJointSnapshot;
  rightElbow: PushUpJointSnapshot;
  activeElbowAngle: number | null;
  elbowVelocity: number;
  /** Observational smoothed selected-side hip angle reused from shared joint pipeline. */
  selectedHipAngle: number | null;
  /** Observational smoothed selected-side knee angle reused from shared joint pipeline. */
  selectedKneeAngle: number | null;
  /** Experimental 2D projected hip->shoulder inclination from upward vertical (0°=upright, 90°=horizontal). */
  shoulderToHipInclinationDeg: number | null;
  /** Experimental 2D projected ankle->shoulder inclination from upward vertical (0°=upright, 90°=horizontal). */
  shoulderToAnkleInclinationDeg: number | null;
  /** Experimental 2D signed perpendicular offset (px) of hip relative to shoulder->ankle line. */
  hipDisplacementPx: number | null;
  /** Experimental 2D signed perpendicular hip offset normalized by shoulder->ankle length. */
  hipDisplacementRatio: number | null;
  positionEligibility: PushUpPositionEvaluation;
  cameraView: CameraView;
  stageResult: PushUpStageResult;
  counterResult: PushUpCounterResult;
}

export type PushUpExerciseOutput = ExerciseFrameOutput<
  PushUpStage,
  PushUpMeasurements
>;

export interface PushUpExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  stageConfig?: Partial<PushUpStageConfig>;
  positionConfig?: Partial<PushUpPositionConfig>;
  feedbackEvaluator?: ExerciseFeedbackEvaluator<
    PushUpStage,
    PushUpMeasurements
  >;
}

const PUSH_UP_JOINT_KEYS: readonly JointKey[] = [
  'L-Elb',
  'R-Elb',
  'L-Hip',
  'R-Hip',
  'L-Knee',
  'R-Knee',
];

function createEmptyElbowSnapshot(
  side: AnatomicalSide,
  reason: string = 'missing measurement'
): PushUpJointSnapshot {
  return {
    side,
    jointKey: side === AnatomicalSide.LEFT ? 'L-Elb' : 'R-Elb',
    landmarks:
      side === AnatomicalSide.LEFT ? LEFT_ELBOW_JOINT : RIGHT_ELBOW_JOINT,
    rawAngleDeg: null,
    smoothedAngleDeg: null,
    isReliable: false,
    isValid: false,
    reasons: [reason],
  };
}

function createEmptyPositionEvaluation(
  selectedSide: AnatomicalSide,
  reason: string = 'not initialized'
): PushUpPositionEvaluation {
  return {
    status: PushUpEligibilityStatus.CANNOT_ASSESS,
    rawFrameStatus: PushUpEligibilityStatus.CANNOT_ASSESS,
    selectedSide,
    cameraView: CameraView.UNKNOWN,
    isTemporallyStable: false,
    consecutiveEligibleFrames: 0,
    shoulderToHipInclinationDeg: null,
    shoulderToAnkleInclinationDeg: null,
    hipDisplacementPx: null,
    hipDisplacementRatio: null,
    projectedHipAngleDeg: null,
    projectedKneeAngleDeg: null,
    shoulderToHipLengthPx: null,
    shoulderToAnkleLengthPx: null,
    reasons: [reason],
  };
}

export function createEmptyPushUpMeasurements(
  selectedSide: AnatomicalSide = DEFAULT_PUSH_UP_SIDE
): PushUpMeasurements {
  const positionEligibility = createEmptyPositionEvaluation(selectedSide);
  return {
    selectedSide,
    leftElbow: createEmptyElbowSnapshot(AnatomicalSide.LEFT),
    rightElbow: createEmptyElbowSnapshot(AnatomicalSide.RIGHT),
    activeElbowAngle: null,
    elbowVelocity: 0,
    selectedHipAngle: null,
    selectedKneeAngle: null,
    shoulderToHipInclinationDeg: null,
    shoulderToAnkleInclinationDeg: null,
    hipDisplacementPx: null,
    hipDisplacementRatio: null,
    positionEligibility,
    cameraView: CameraView.UNKNOWN,
    stageResult: {
      stage: PushUpStage.UNKNOWN,
      selectedSide,
      activeElbowAngle: null,
      leftElbowAngle: null,
      rightElbowAngle: null,
      elbowVelocity: 0,
      source: 'none',
      positionEligibility: PushUpEligibilityStatus.CANNOT_ASSESS,
      isPositionEligible: false,
      isTimestampValid: true,
      timestampDiscontinuity: null,
    },
    counterResult: {
      reps: 0,
      stage: PushUpStage.UNKNOWN,
      repState: PushUpRepState.IDLE,
      isCounting: false,
      isReady: false,
      repCompleted: false,
      selectedSide,
    },
  };
}

export function isPushUpExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined
): output is PushUpExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.PUSH_UP &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'selectedSide' in output.measurements &&
    'leftElbow' in output.measurements &&
    'rightElbow' in output.measurements &&
    'positionEligibility' in output.measurements &&
    'stageResult' in output.measurements &&
    'counterResult' in output.measurements
  );
}

function buildElbowSnapshot(
  side: AnatomicalSide,
  measurement: JointAngleMeasurement | undefined,
  isTrackingActive: boolean
): PushUpJointSnapshot {
  const jointKey: 'L-Elb' | 'R-Elb' =
    side === AnatomicalSide.LEFT ? 'L-Elb' : 'R-Elb';
  const landmarks =
    side === AnatomicalSide.LEFT ? LEFT_ELBOW_JOINT : RIGHT_ELBOW_JOINT;

  if (!isTrackingActive) {
    return createEmptyElbowSnapshot(side, 'tracking loss');
  }

  if (!measurement) {
    return createEmptyElbowSnapshot(side, 'missing landmark measurement');
  }

  const rawValid = isValidElbowAngle(measurement.rawAngle);
  const smoothValid = isValidElbowAngle(measurement.smoothedAngle);
  const geomReliable = measurement.reliability.isReliable === true;

  const reasons: string[] = [];
  if (!geomReliable) {
    for (const r of measurement.reliability.reasons) {
      reasons.push(r);
    }
    if (reasons.length === 0) {
      reasons.push('unreliable joint geometry');
    }
  }
  if (measurement.smoothedAngle !== null && !smoothValid) {
    reasons.push('invalid or non-finite smoothed angle');
  } else if (measurement.smoothedAngle === null && geomReliable) {
    reasons.push('missing smoothed angle');
  }
  if (!rawValid) {
    reasons.push('invalid or non-finite raw angle');
  }

  const isValid = geomReliable && smoothValid && rawValid;

  return {
    side,
    jointKey,
    landmarks,
    rawAngleDeg: rawValid ? measurement.rawAngle : null,
    smoothedAngleDeg: isValid ? (measurement.smoothedAngle as number) : null,
    isReliable: geomReliable,
    isValid,
    reasons,
  };
}

function buildSharedJointAvailability(
  key: JointKey,
  measurement: JointAngleMeasurement | undefined,
  isTrackingActive: boolean
): MeasurementAvailability {
  if (!isTrackingActive) {
    return {
      key,
      status: MeasurementAvailabilityStatus.MISSING_LANDMARKS,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: null,
      reasons: ['tracking loss'],
    };
  }

  if (!measurement) {
    return {
      key,
      status: MeasurementAvailabilityStatus.MISSING_LANDMARKS,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: null,
      reasons: ['missing landmark measurement'],
    };
  }

  const rawValid = isValidElbowAngle(measurement.rawAngle);
  const smoothValid = isValidElbowAngle(measurement.smoothedAngle);

  if (measurement.reliability.isReliable && rawValid && smoothValid) {
    return {
      key,
      status: MeasurementAvailabilityStatus.AVAILABLE,
      isAvailable: true,
      isReliable: true,
      value: measurement.smoothedAngle,
      rawValue: measurement.rawAngle,
      reasons: [],
    };
  }

  const reasons = [...measurement.reliability.reasons];
  if (!rawValid || (measurement.smoothedAngle !== null && !smoothValid)) {
    reasons.push('invalid or non-finite joint angle');
  }

  return {
    key,
    status: MeasurementAvailabilityStatus.UNRELIABLE,
    isAvailable: false,
    isReliable: false,
    value: null,
    rawValue: rawValid ? measurement.rawAngle : null,
    reasons: reasons.length > 0 ? reasons : ['unreliable joint geometry'],
  };
}

function buildBodyLineAvailability(
  positionEvaluation: PushUpPositionEvaluation,
  isTrackingActive: boolean
): MeasurementAvailability {
  if (!isTrackingActive) {
    return {
      key: PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
      status: MeasurementAvailabilityStatus.MISSING_LANDMARKS,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: null,
      reasons: ['tracking loss'],
    };
  }

  if (positionEvaluation.cameraView === CameraView.FRONT) {
    return {
      key: PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
      status: MeasurementAvailabilityStatus.UNSUPPORTED_VIEW,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: positionEvaluation.shoulderToAnkleInclinationDeg,
      reasons: [...positionEvaluation.reasons],
    };
  }

  if (
    positionEvaluation.shoulderToAnkleInclinationDeg !== null &&
    positionEvaluation.rawFrameStatus !== PushUpEligibilityStatus.CANNOT_ASSESS
  ) {
    return {
      key: PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
      status: MeasurementAvailabilityStatus.AVAILABLE,
      isAvailable: true,
      isReliable: true,
      value: positionEvaluation.shoulderToAnkleInclinationDeg,
      rawValue: positionEvaluation.shoulderToAnkleInclinationDeg,
      reasons: [],
    };
  }

  return {
    key: PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
    status:
      positionEvaluation.shoulderToAnkleInclinationDeg === null
        ? MeasurementAvailabilityStatus.MISSING_LANDMARKS
        : MeasurementAvailabilityStatus.UNRELIABLE,
    isAvailable: false,
    isReliable: false,
    value: null,
    rawValue: positionEvaluation.shoulderToAnkleInclinationDeg,
    reasons: [...positionEvaluation.reasons],
  };
}

export class PushUpExerciseTracker
  implements ExerciseTracker<PushUpStage, PushUpMeasurements>
{
  public readonly exerciseId = ExerciseId.PUSH_UP;

  private positionGate: PushUpPositionGate;
  private detector: PushUpStageDetector;
  private counter: PushUpRepCounter;
  private _selectedSide: AnatomicalSide;
  private feedbackEvaluator?: ExerciseFeedbackEvaluator<
    PushUpStage,
    PushUpMeasurements
  >;
  private previousStage: PushUpStage | null = null;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private lastOutput: PushUpExerciseOutput;

  constructor(options: PushUpExerciseTrackerOptions = {}) {
    const selectedSide = options.selectedSide ?? DEFAULT_PUSH_UP_SIDE;
    this._selectedSide = selectedSide;
    this.positionGate = new PushUpPositionGate(options.positionConfig);
    this.detector = new PushUpStageDetector(options.stageConfig, selectedSide);
    this.counter = new PushUpRepCounter(selectedSide);
    this.feedbackEvaluator = options.feedbackEvaluator;
    this.lastOutput = this.createInitialSnapshot();
  }

  get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  getSelectedSide(): AnatomicalSide {
    return this._selectedSide;
  }

  /**
   * Explicitly switch the tracked anatomical side (`LEFT` or `RIGHT`).
   * Aborts any incomplete repetition and resets position/stage history while
   * preserving previously completed repetitions.
   */
  setSelectedSide(side: AnatomicalSide): boolean {
    const changed = this.detector.setSelectedSide(side);
    this.counter.setSelectedSide(side);
    this._selectedSide = side;

    if (changed) {
      this.positionGate.reset();
      this.previousStage = PushUpStage.UNKNOWN;
      this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
      const preservedReps = this.counter.reps;
      const emptyMeasurements = createEmptyPushUpMeasurements(side);
      emptyMeasurements.counterResult = {
        ...emptyMeasurements.counterResult,
        reps: preservedReps,
      };

      this.lastOutput = {
        ...this.createInitialSnapshot(),
        repetition: {
          reps: preservedReps,
          isInProgress: false,
          isReady: false,
          repJustCompleted: false,
        },
        measurements: emptyMeasurements,
        diagnostics: {
          ...this.lastOutput.diagnostics,
          activeSource: 'none',
          notes: [`selected side switched to ${side}`],
        },
      };
    }

    return changed;
  }

  private createInitialSnapshot(): PushUpExerciseOutput {
    const emptyMeasurements = createEmptyPushUpMeasurements(this._selectedSide);
    const availability: Record<string, MeasurementAvailability> = {};
    for (const key of PUSH_UP_JOINT_KEYS) {
      availability[key] = buildSharedJointAvailability(key, undefined, false);
    }
    availability[PUSH_UP_BODY_LINE_MEASUREMENT_KEY] = buildBodyLineAvailability(
      emptyMeasurements.positionEligibility,
      false
    );

    return {
      exerciseId: this.exerciseId,
      lifecycleStatus: TrackerLifecycleStatus.UNINITIALIZED,
      stage: {
        stage: PushUpStage.UNKNOWN,
        previousStage: null,
        stageChanged: false,
        source: 'none',
      },
      repetition: {
        reps: 0,
        isInProgress: false,
        isReady: false,
        repJustCompleted: false,
      },
      reliability: {
        level: TrackingReliabilityLevel.LOST,
        isReliableForStaging: false,
        isTrackingLost: true,
        cameraView: CameraView.UNKNOWN,
        isSupportedView: false,
        activeSide: 'none',
        reasons: ['not initialized'],
      },
      measurements: emptyMeasurements,
      measurementAvailability: availability,
      feedback: [],
      diagnostics: {
        exerciseId: this.exerciseId,
        timestampSec: 0,
        hasPoseLandmarks: false,
        hasValidFrameDimensions: false,
        reliableJointKeys: [],
        unreliableJointKeys: [...PUSH_UP_JOINT_KEYS],
        activeSource: 'none',
        cameraView: CameraView.UNKNOWN,
        notes: [`selectedSide=${this._selectedSide}`],
      },
    };
  }

  update(input: ExerciseFrameInput): PushUpExerciseOutput {
    const isTrackingActive = input.isTracking !== false;
    const timestampValid = isValidTimestamp(input.timestampSec);
    const effectiveLandmarks = isTrackingActive ? input.landmarks ?? [] : [];
    const frameW = input.frameDimensions?.width ?? 0;
    const frameH = input.frameDimensions?.height ?? 0;
    const hasPose = effectiveLandmarks.length >= 33 && frameW > 0 && frameH > 0;

    const jointMap = new Map<JointKey, JointAngleMeasurement>();
    if (isTrackingActive) {
      for (const m of input.jointAngles) {
        jointMap.set(m.key, m);
      }
    }

    const leftElbow = buildElbowSnapshot(
      AnatomicalSide.LEFT,
      jointMap.get('L-Elb'),
      isTrackingActive
    );
    const rightElbow = buildElbowSnapshot(
      AnatomicalSide.RIGHT,
      jointMap.get('R-Elb'),
      isTrackingActive
    );

    // 1. Evaluate 2D push-up position eligibility gate
    let positionEligibility: PushUpPositionEvaluation;
    if (!isTrackingActive) {
      this.positionGate.reset();
      positionEligibility = createEmptyPositionEvaluation(
        this._selectedSide,
        'tracking loss'
      );
    } else if (!timestampValid) {
      this.positionGate.reset();
      positionEligibility = createEmptyPositionEvaluation(
        this._selectedSide,
        'invalid timestamp'
      );
    } else {
      positionEligibility = this.positionGate.evaluate(
        effectiveLandmarks,
        frameW,
        frameH,
        this._selectedSide
      );
    }

    // 2. Update push-up stage state machine (gated by positionEligibility.status)
    const stageRes = this.detector.update(
      leftElbow.isValid ? leftElbow.smoothedAngleDeg : null,
      rightElbow.isValid ? rightElbow.smoothedAngleDeg : null,
      input.timestampSec,
      positionEligibility.status
    );

    if (!stageRes.isTimestampValid) {
      this.positionGate.reset();
    }

    // 3. Update strict sequential repetition counter
    const counterRes = this.counter.update(stageRes);

    // 4. Reuse shared smoothed hip and knee angles for observational diagnostics
    const hipKey: JointKey =
      this._selectedSide === AnatomicalSide.LEFT ? 'L-Hip' : 'R-Hip';
    const kneeKey: JointKey =
      this._selectedSide === AnatomicalSide.LEFT ? 'L-Knee' : 'R-Knee';
    const hipMeasurement = jointMap.get(hipKey);
    const kneeMeasurement = jointMap.get(kneeKey);

    const selectedHipAngle =
      isTrackingActive &&
      hipMeasurement &&
      hipMeasurement.reliability.isReliable &&
      isValidElbowAngle(hipMeasurement.smoothedAngle)
        ? hipMeasurement.smoothedAngle
        : null;

    const selectedKneeAngle =
      isTrackingActive &&
      kneeMeasurement &&
      kneeMeasurement.reliability.isReliable &&
      isValidElbowAngle(kneeMeasurement.smoothedAngle)
        ? kneeMeasurement.smoothedAngle
        : null;

    const stageSnapshot: MovementStageSnapshot<PushUpStage> = {
      stage: stageRes.stage,
      previousStage: this.previousStage,
      stageChanged:
        this.previousStage !== null && this.previousStage !== stageRes.stage,
      source: stageRes.source,
    };
    this.previousStage = stageRes.stage;

    const cameraView = positionEligibility.cameraView;

    const measurements: PushUpMeasurements = {
      selectedSide: this._selectedSide,
      leftElbow,
      rightElbow,
      activeElbowAngle: stageRes.activeElbowAngle,
      elbowVelocity: stageRes.elbowVelocity,
      selectedHipAngle,
      selectedKneeAngle,
      shoulderToHipInclinationDeg:
        positionEligibility.shoulderToHipInclinationDeg,
      shoulderToAnkleInclinationDeg:
        positionEligibility.shoulderToAnkleInclinationDeg,
      hipDisplacementPx: positionEligibility.hipDisplacementPx,
      hipDisplacementRatio: positionEligibility.hipDisplacementRatio,
      positionEligibility,
      cameraView,
      stageResult: stageRes,
      counterResult: counterRes,
    };

    const measurementAvailability: Record<string, MeasurementAvailability> = {};
    const reliableJointKeys: JointKey[] = [];
    const unreliableJointKeys: JointKey[] = [];

    for (const key of PUSH_UP_JOINT_KEYS) {
      const avail = buildSharedJointAvailability(
        key,
        jointMap.get(key),
        isTrackingActive
      );
      measurementAvailability[key] = avail;
      if (avail.isReliable) {
        reliableJointKeys.push(key);
      } else {
        unreliableJointKeys.push(key);
      }
    }
    measurementAvailability[PUSH_UP_BODY_LINE_MEASUREMENT_KEY] =
      buildBodyLineAvailability(positionEligibility, isTrackingActive);

    const selectedElbow =
      this._selectedSide === AnatomicalSide.LEFT ? leftElbow : rightElbow;
    const isSupportedView = cameraView === CameraView.SIDE;
    const isTimestampBroken = !stageRes.isTimestampValid;
    const isStabilizingPosition =
      isTrackingActive &&
      !isTimestampBroken &&
      positionEligibility.rawFrameStatus === PushUpEligibilityStatus.ELIGIBLE &&
      !positionEligibility.isTemporallyStable;

    const isStagingReliable =
      isTrackingActive &&
      !isTimestampBroken &&
      stageRes.isPositionEligible &&
      stageRes.source !== 'none';

    const reliabilityReasons: string[] = [];
    let reliabilityLevel: TrackingReliabilityLevel;
    let isTrackingLost = false;

    if (!isTrackingActive || !hasPose) {
      reliabilityLevel = TrackingReliabilityLevel.LOST;
      isTrackingLost = true;
      if (!isTrackingActive) {
        reliabilityReasons.push('tracking loss');
      } else {
        for (const r of positionEligibility.reasons) {
          reliabilityReasons.push(r);
        }
      }
    } else if (isTimestampBroken) {
      reliabilityLevel = TrackingReliabilityLevel.UNRELIABLE;
      isTrackingLost = true;
      reliabilityReasons.push(
        `invalid timestamp (${stageRes.timestampDiscontinuity ?? 'invalid'})`
      );
    } else if (
      positionEligibility.status === PushUpEligibilityStatus.NOT_ELIGIBLE
    ) {
      // Athlete is tracked in frame, but not in an eligible floor push-up posture
      reliabilityLevel = TrackingReliabilityLevel.UNRELIABLE;
      isTrackingLost = false;
      for (const r of positionEligibility.reasons) {
        reliabilityReasons.push(r);
      }
    } else if (isStabilizingPosition) {
      reliabilityLevel = TrackingReliabilityLevel.DEGRADED;
      isTrackingLost = false;
      for (const r of positionEligibility.reasons) {
        reliabilityReasons.push(r);
      }
    } else if (
      positionEligibility.status === PushUpEligibilityStatus.CANNOT_ASSESS
    ) {
      reliabilityLevel =
        cameraView === CameraView.FRONT
          ? TrackingReliabilityLevel.UNRELIABLE
          : TrackingReliabilityLevel.LOST;
      isTrackingLost = true;
      for (const r of positionEligibility.reasons) {
        reliabilityReasons.push(r);
      }
    } else if (!selectedElbow.isValid || stageRes.source === 'none') {
      reliabilityLevel = jointMap.has(selectedElbow.jointKey)
        ? TrackingReliabilityLevel.UNRELIABLE
        : TrackingReliabilityLevel.LOST;
      isTrackingLost = true;
      for (const r of selectedElbow.reasons) {
        reliabilityReasons.push(
          `selected side (${this._selectedSide}) elbow: ${r}`
        );
      }
    } else if (cameraView !== CameraView.SIDE) {
      reliabilityLevel = TrackingReliabilityLevel.DEGRADED;
      isTrackingLost = false;
      reliabilityReasons.push(
        `camera view ${cameraView} is not preferred SIDE view (unvalidated)`
      );
    } else {
      reliabilityLevel = TrackingReliabilityLevel.RELIABLE;
      isTrackingLost = false;
    }

    if (stageRes.timestampDiscontinuity === 'gap_reset') {
      reliabilityReasons.push(
        'excessive timestamp gap: movement continuity reset'
      );
    }

    const reliability: ExerciseTrackingReliability = {
      level: reliabilityLevel,
      isReliableForStaging: isStagingReliable,
      isTrackingLost,
      cameraView,
      isSupportedView,
      activeSide: stageRes.source,
      reasons: reliabilityReasons,
    };

    this._lifecycleStatus = isTrackingLost
      ? TrackerLifecycleStatus.TRACKING_LOST
      : TrackerLifecycleStatus.ACTIVE;

    const diagnosticNotes: string[] = [
      `selectedSide=${this._selectedSide}`,
      `positionEligibility=${positionEligibility.status}`,
    ];
    if (stageRes.timestampDiscontinuity !== null) {
      diagnosticNotes.push(
        `timestampDiscontinuity=${stageRes.timestampDiscontinuity}`
      );
    }

    const feedback: ExerciseFeedbackItem[] = this.feedbackEvaluator
      ? this.feedbackEvaluator.evaluate(
          input,
          stageSnapshot,
          measurements,
          reliability
        )
      : [];

    const output: PushUpExerciseOutput = {
      exerciseId: this.exerciseId,
      lifecycleStatus: this._lifecycleStatus,
      stage: stageSnapshot,
      repetition: {
        reps: counterRes.reps,
        isInProgress: counterRes.isCounting,
        isReady: counterRes.isReady,
        repJustCompleted: counterRes.repCompleted,
      },
      reliability,
      measurements,
      measurementAvailability,
      feedback,
      diagnostics: {
        exerciseId: this.exerciseId,
        timestampSec: timestampValid ? input.timestampSec : 0,
        hasPoseLandmarks: effectiveLandmarks.length >= 33,
        hasValidFrameDimensions: frameW > 0 && frameH > 0,
        reliableJointKeys,
        unreliableJointKeys,
        activeSource: stageRes.source,
        cameraView,
        notes: diagnosticNotes,
      },
    };

    this.lastOutput = output;
    return output;
  }

  handleTrackingLoss(timestampSec: number = 0): PushUpExerciseOutput {
    return this.update({
      landmarks: null,
      frameDimensions: null,
      jointAngles: [],
      timestampSec: isValidTimestamp(timestampSec) ? timestampSec : 0,
      isTracking: false,
    });
  }

  /**
   * Pause active push-up tracking, aborting any incomplete repetition while
   * preserving completed repetitions.
   */
  pause(): PushUpExerciseOutput {
    this.positionGate.reset();
    this.detector.reset();
    this.counter.abortIncompleteRep();
    this.previousStage = PushUpStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.PAUSED;

    const preservedReps = this.counter.reps;
    const emptyMeasurements = createEmptyPushUpMeasurements(this._selectedSide);
    emptyMeasurements.counterResult = {
      ...emptyMeasurements.counterResult,
      reps: preservedReps,
    };

    this.lastOutput = {
      ...this.lastOutput,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: PushUpStage.UNKNOWN,
        previousStage: this.lastOutput.stage.stage,
        stageChanged: this.lastOutput.stage.stage !== PushUpStage.UNKNOWN,
        source: 'none',
      },
      repetition: {
        reps: preservedReps,
        isInProgress: false,
        isReady: false,
        repJustCompleted: false,
      },
      reliability: {
        level: TrackingReliabilityLevel.LOST,
        isReliableForStaging: false,
        isTrackingLost: true,
        cameraView: CameraView.UNKNOWN,
        isSupportedView: false,
        activeSide: 'none',
        reasons: ['tracker paused'],
      },
      measurements: emptyMeasurements,
      feedback: [],
    };

    return this.lastOutput;
  }

  resetInProgressRep(): void {
    this.positionGate.reset();
    this.detector.reset();
    this.counter.abortIncompleteRep();
    this.previousStage = PushUpStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;

    const preservedReps = this.counter.reps;
    const emptyMeasurements = createEmptyPushUpMeasurements(this._selectedSide);
    emptyMeasurements.counterResult = {
      ...emptyMeasurements.counterResult,
      reps: preservedReps,
    };

    this.lastOutput = {
      ...this.lastOutput,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: PushUpStage.UNKNOWN,
        previousStage: this.lastOutput.stage.stage,
        stageChanged: this.lastOutput.stage.stage !== PushUpStage.UNKNOWN,
        source: 'none',
      },
      repetition: {
        reps: preservedReps,
        isInProgress: false,
        isReady: false,
        repJustCompleted: false,
      },
      reliability: {
        level: TrackingReliabilityLevel.LOST,
        isReliableForStaging: false,
        isTrackingLost: true,
        cameraView: CameraView.UNKNOWN,
        isSupportedView: false,
        activeSide: 'none',
        reasons: ['tracking reset'],
      },
      measurements: emptyMeasurements,
      feedback: [],
    };
  }

  resetReps(): void {
    this.counter.reset();

    this.lastOutput = {
      ...this.lastOutput,
      repetition: {
        reps: 0,
        isInProgress: false,
        isReady: false,
        repJustCompleted: false,
      },
      measurements: {
        ...this.lastOutput.measurements,
        counterResult: {
          reps: 0,
          stage: this.lastOutput.stage.stage as PushUpStage,
          repState: PushUpRepState.IDLE,
          isCounting: false,
          isReady: false,
          repCompleted: false,
          selectedSide: this._selectedSide,
        },
      },
    };
  }

  resetSession(): void {
    this.positionGate.reset();
    this.detector.reset();
    this.counter.reset();
    this.previousStage = null;
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
    this.lastOutput = this.createInitialSnapshot();
  }

  getSnapshot(): PushUpExerciseOutput {
    return this.lastOutput;
  }
}
