/**
 * Bicep Curl Exercise Tracker (STEP 6.1.2).
 *
 * Implements the generic `ExerciseTracker` contract for single-arm bicep curl
 * movement stage detection and strict repetition counting using the shared
 * upstream `L-Elb` (11, 13, 15) and `R-Elb` (12, 14, 16) smoothed measurements.
 *
 * Key guarantees:
 * - No duplicate pose inference, angle calculation, or secondary EMA smoothing.
 * - Left and right elbow measurements remain strictly separate (never averaged).
 * - Never auto-switches arms when the selected arm becomes occluded/unreliable.
 * - Switching selected arm mid-repetition immediately aborts the incomplete cycle
 *   while preserving previously completed session repetitions.
 * - Preserves completed repetitions across tracking loss, camera switch, and pause.
 */

import {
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
import {
  ArmSide,
  BicepCurlStage,
  BicepCurlStageDetector,
  BicepCurlTrackingMode,
  DEFAULT_BICEP_CURL_ARM,
  DEFAULT_BICEP_CURL_TRACKING_MODE,
  isValidElbowAngle,
  isValidTimestamp,
  type BicepCurlStageConfig,
  type BicepCurlStageResult,
} from '../utils/bicepCurlStage.ts';
import {
  BicepCurlRepCounter,
  BicepCurlRepState,
  type BicepCurlCounterResult,
} from '../utils/bicepCurlCounter.ts';
import {
  CameraView,
  measureTorsoInclination,
} from '../utils/torsoInclination.ts';

export interface ArmElbowSnapshot {
  arm: ArmSide;
  jointKey: 'L-Elb' | 'R-Elb';
  landmarks: readonly [number, number, number];
  rawAngleDeg: number | null;
  smoothedAngleDeg: number | null;
  isReliable: boolean;
  isValid: boolean;
  reasons: string[];
}

export interface BicepCurlExerciseMeasurements {
  selectedArm: ArmSide;
  trackingMode: BicepCurlTrackingMode;
  activeElbowAngle: number | null;
  elbowVelocity: number;
  leftArm: ArmElbowSnapshot;
  rightArm: ArmElbowSnapshot;
  stageResult: BicepCurlStageResult;
  counterResult: BicepCurlCounterResult;
}

export interface BicepCurlExerciseTrackerOptions {
  selectedArm?: ArmSide;
  trackingMode?: BicepCurlTrackingMode;
  stageConfig?: Partial<BicepCurlStageConfig>;
  feedbackEvaluator?: ExerciseFeedbackEvaluator<
    BicepCurlStage,
    BicepCurlExerciseMeasurements
  >;
}

const BICEP_CURL_JOINT_KEYS: readonly ('L-Elb' | 'R-Elb')[] = [
  'L-Elb',
  'R-Elb',
];

function createEmptyArmSnapshot(
  arm: ArmSide,
  reason: string = 'missing measurement'
): ArmElbowSnapshot {
  return {
    arm,
    jointKey: arm === ArmSide.LEFT ? 'L-Elb' : 'R-Elb',
    landmarks: arm === ArmSide.LEFT ? LEFT_ELBOW_JOINT : RIGHT_ELBOW_JOINT,
    rawAngleDeg: null,
    smoothedAngleDeg: null,
    isReliable: false,
    isValid: false,
    reasons: [reason],
  };
}

export function createEmptyBicepCurlMeasurements(
  selectedArm: ArmSide = DEFAULT_BICEP_CURL_ARM
): BicepCurlExerciseMeasurements {
  return {
    selectedArm,
    trackingMode: DEFAULT_BICEP_CURL_TRACKING_MODE,
    activeElbowAngle: null,
    elbowVelocity: 0,
    leftArm: createEmptyArmSnapshot(ArmSide.LEFT),
    rightArm: createEmptyArmSnapshot(ArmSide.RIGHT),
    stageResult: {
      stage: BicepCurlStage.UNKNOWN,
      selectedArm,
      activeElbowAngle: null,
      leftElbowAngle: null,
      rightElbowAngle: null,
      elbowVelocity: 0,
      source: 'none',
      isTimestampValid: true,
      timestampDiscontinuity: null,
    },
    counterResult: {
      reps: 0,
      stage: BicepCurlStage.UNKNOWN,
      repState: BicepCurlRepState.IDLE,
      isCounting: false,
      isReady: false,
      repCompleted: false,
      selectedArm,
    },
  };
}

export function isBicepCurlExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined
): output is ExerciseFrameOutput<BicepCurlStage, BicepCurlExerciseMeasurements> {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.BICEP_CURL &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'selectedArm' in output.measurements &&
    'leftArm' in output.measurements &&
    'rightArm' in output.measurements &&
    'stageResult' in output.measurements &&
    'counterResult' in output.measurements
  );
}

function buildArmSnapshot(
  arm: ArmSide,
  measurement: JointAngleMeasurement | undefined,
  isTrackingActive: boolean
): ArmElbowSnapshot {
  const jointKey: 'L-Elb' | 'R-Elb' = arm === ArmSide.LEFT ? 'L-Elb' : 'R-Elb';
  const landmarks = arm === ArmSide.LEFT ? LEFT_ELBOW_JOINT : RIGHT_ELBOW_JOINT;

  if (!isTrackingActive) {
    return {
      arm,
      jointKey,
      landmarks,
      rawAngleDeg: null,
      smoothedAngleDeg: null,
      isReliable: false,
      isValid: false,
      reasons: ['tracking loss'],
    };
  }

  if (!measurement) {
    return {
      arm,
      jointKey,
      landmarks,
      rawAngleDeg: null,
      smoothedAngleDeg: null,
      isReliable: false,
      isValid: false,
      reasons: ['missing landmark measurement'],
    };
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
    arm,
    jointKey,
    landmarks,
    rawAngleDeg: rawValid ? measurement.rawAngle : null,
    smoothedAngleDeg: isValid ? (measurement.smoothedAngle as number) : null,
    isReliable: geomReliable,
    isValid,
    reasons,
  };
}

function snapshotToAvailability(
  snapshot: ArmElbowSnapshot,
  isTrackingActive: boolean
): MeasurementAvailability {
  if (!isTrackingActive) {
    return {
      key: snapshot.jointKey,
      status: MeasurementAvailabilityStatus.MISSING_LANDMARKS,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: null,
      reasons: ['tracking loss'],
    };
  }

  if (snapshot.isValid && snapshot.smoothedAngleDeg !== null) {
    return {
      key: snapshot.jointKey,
      status: MeasurementAvailabilityStatus.AVAILABLE,
      isAvailable: true,
      isReliable: true,
      value: snapshot.smoothedAngleDeg,
      rawValue: snapshot.rawAngleDeg,
      reasons: [],
    };
  }

  if (
    snapshot.rawAngleDeg === null &&
    snapshot.reasons.includes('missing landmark measurement')
  ) {
    return {
      key: snapshot.jointKey,
      status: MeasurementAvailabilityStatus.MISSING_LANDMARKS,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: null,
      reasons: [...snapshot.reasons],
    };
  }

  return {
    key: snapshot.jointKey,
    status: MeasurementAvailabilityStatus.UNRELIABLE,
    isAvailable: false,
    isReliable: false,
    value: null,
    rawValue: snapshot.rawAngleDeg,
    reasons: [...snapshot.reasons],
  };
}

export class BicepCurlExerciseTracker
  implements ExerciseTracker<BicepCurlStage, BicepCurlExerciseMeasurements>
{
  public readonly exerciseId = ExerciseId.BICEP_CURL;

  private detector: BicepCurlStageDetector;
  private counter: BicepCurlRepCounter;
  private _selectedArm: ArmSide;
  private readonly _trackingMode: BicepCurlTrackingMode;
  private feedbackEvaluator?: ExerciseFeedbackEvaluator<
    BicepCurlStage,
    BicepCurlExerciseMeasurements
  >;
  private previousStage: BicepCurlStage | null = null;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private lastOutput: ExerciseFrameOutput<
    BicepCurlStage,
    BicepCurlExerciseMeasurements
  >;

  constructor(options: BicepCurlExerciseTrackerOptions = {}) {
    const selectedArm = options.selectedArm ?? DEFAULT_BICEP_CURL_ARM;
    const trackingMode =
      options.trackingMode ?? DEFAULT_BICEP_CURL_TRACKING_MODE;

    if (trackingMode !== BicepCurlTrackingMode.SINGLE_ARM) {
      throw new Error(
        `Tracking mode "${trackingMode}" is reserved for a future step; STEP 6.1.2 supports SINGLE_ARM only.`
      );
    }

    this._selectedArm = selectedArm;
    this._trackingMode = trackingMode;
    this.detector = new BicepCurlStageDetector(options.stageConfig, selectedArm);
    this.counter = new BicepCurlRepCounter(selectedArm);
    this.feedbackEvaluator = options.feedbackEvaluator;
    this.lastOutput = this.createInitialSnapshot();
  }

  get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  getSelectedArm(): ArmSide {
    return this._selectedArm;
  }

  /**
   * Explicitly switch the tracked arm (`LEFT` or `RIGHT`).
   * Aborts any in-progress repetition and resets stage history while
   * preserving previously completed repetitions.
   */
  setSelectedArm(arm: ArmSide): boolean {
    const changed = this.detector.setSelectedArm(arm);
    this.counter.setSelectedArm(arm);
    this._selectedArm = arm;

    if (changed) {
      this.previousStage = BicepCurlStage.UNKNOWN;
      this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
      const preservedReps = this.counter.reps;
      const emptyMeasurements = createEmptyBicepCurlMeasurements(arm);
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
          notes: [`selected arm switched to ${arm}`],
        },
      };
    }

    return changed;
  }

  private createInitialSnapshot(): ExerciseFrameOutput<
    BicepCurlStage,
    BicepCurlExerciseMeasurements
  > {
    const emptyMeasurements = createEmptyBicepCurlMeasurements(
      this._selectedArm
    );
    return {
      exerciseId: this.exerciseId,
      lifecycleStatus: TrackerLifecycleStatus.UNINITIALIZED,
      stage: {
        stage: BicepCurlStage.UNKNOWN,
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
      measurementAvailability: {
        'L-Elb': snapshotToAvailability(emptyMeasurements.leftArm, false),
        'R-Elb': snapshotToAvailability(emptyMeasurements.rightArm, false),
      },
      feedback: [],
      diagnostics: {
        exerciseId: this.exerciseId,
        timestampSec: 0,
        hasPoseLandmarks: false,
        hasValidFrameDimensions: false,
        reliableJointKeys: [],
        unreliableJointKeys: [...BICEP_CURL_JOINT_KEYS],
        activeSource: 'none',
        cameraView: CameraView.UNKNOWN,
        notes: [`selectedArm=${this._selectedArm}`],
      },
    };
  }

  update(
    input: ExerciseFrameInput
  ): ExerciseFrameOutput<BicepCurlStage, BicepCurlExerciseMeasurements> {
    const isTrackingActive = input.isTracking !== false;
    const effectiveLandmarks = isTrackingActive ? input.landmarks ?? [] : [];
    const frameW = input.frameDimensions?.width ?? 0;
    const frameH = input.frameDimensions?.height ?? 0;
    const hasPose = effectiveLandmarks.length >= 33 && frameW > 0 && frameH > 0;

    let rawLeftMeasurement: JointAngleMeasurement | undefined;
    let rawRightMeasurement: JointAngleMeasurement | undefined;

    if (isTrackingActive) {
      for (const m of input.jointAngles) {
        if (m.key === 'L-Elb') {
          rawLeftMeasurement = m;
        } else if (m.key === 'R-Elb') {
          rawRightMeasurement = m;
        }
      }
    }

    const leftArm = buildArmSnapshot(
      ArmSide.LEFT,
      rawLeftMeasurement,
      isTrackingActive
    );
    const rightArm = buildArmSnapshot(
      ArmSide.RIGHT,
      rawRightMeasurement,
      isTrackingActive
    );

    // Update stage detector using already-smoothed reliable angles only
    const stageRes = this.detector.update(
      leftArm.isValid ? leftArm.smoothedAngleDeg : null,
      rightArm.isValid ? rightArm.smoothedAngleDeg : null,
      input.timestampSec
    );

    // Update strict sequential repetition counter
    const counterRes = this.counter.update(stageRes);

    // Assess camera viewpoint when full pose landmarks are available
    let cameraView: CameraView = CameraView.UNKNOWN;
    if (hasPose) {
      const torsoView = measureTorsoInclination(
        effectiveLandmarks,
        frameW,
        frameH
      );
      cameraView = torsoView.cameraView;
    }

    const stageSnapshot: MovementStageSnapshot<BicepCurlStage> = {
      stage: stageRes.stage,
      previousStage: this.previousStage,
      stageChanged:
        this.previousStage !== null && this.previousStage !== stageRes.stage,
      source: stageRes.source,
    };
    this.previousStage = stageRes.stage;

    const measurements: BicepCurlExerciseMeasurements = {
      selectedArm: this._selectedArm,
      trackingMode: this._trackingMode,
      activeElbowAngle: stageRes.activeElbowAngle,
      elbowVelocity: stageRes.elbowVelocity,
      leftArm,
      rightArm,
      stageResult: stageRes,
      counterResult: counterRes,
    };

    const measurementAvailability: Record<string, MeasurementAvailability> = {
      'L-Elb': snapshotToAvailability(leftArm, isTrackingActive),
      'R-Elb': snapshotToAvailability(rightArm, isTrackingActive),
    };

    const reliableJointKeys: JointKey[] = [];
    const unreliableJointKeys: JointKey[] = [];
    for (const key of BICEP_CURL_JOINT_KEYS) {
      if (measurementAvailability[key].isReliable) {
        reliableJointKeys.push(key);
      } else {
        unreliableJointKeys.push(key);
      }
    }

    const selectedSnapshot =
      this._selectedArm === ArmSide.LEFT ? leftArm : rightArm;
    const rawSelectedMeasurement =
      this._selectedArm === ArmSide.LEFT
        ? rawLeftMeasurement
        : rawRightMeasurement;

    // Side view is preferred; front and three-quarter views are unvalidated
    const isSupportedView = cameraView === CameraView.SIDE;

    const isTimestampBroken = !stageRes.isTimestampValid;
    const isStagingReliable =
      isTrackingActive && !isTimestampBroken && stageRes.source !== 'none';
    const isTrackingLost = !isStagingReliable;

    const reliabilityReasons: string[] = [];
    let reliabilityLevel: TrackingReliabilityLevel;

    if (!isTrackingActive) {
      reliabilityLevel = TrackingReliabilityLevel.LOST;
      reliabilityReasons.push('tracking loss');
    } else if (isTimestampBroken) {
      reliabilityLevel = TrackingReliabilityLevel.UNRELIABLE;
      reliabilityReasons.push(
        `invalid timestamp (${stageRes.timestampDiscontinuity ?? 'invalid'})`
      );
    } else if (!selectedSnapshot.isValid || stageRes.source === 'none') {
      reliabilityLevel = rawSelectedMeasurement
        ? TrackingReliabilityLevel.UNRELIABLE
        : TrackingReliabilityLevel.LOST;
      for (const reason of selectedSnapshot.reasons) {
        reliabilityReasons.push(
          `selected arm (${this._selectedArm}): ${reason}`
        );
      }
    } else if (
      cameraView === CameraView.FRONT ||
      cameraView === CameraView.THREE_QUARTER
    ) {
      reliabilityLevel = TrackingReliabilityLevel.DEGRADED;
      reliabilityReasons.push(
        `camera view ${cameraView} is not validated; side view preferred`
      );
    } else {
      reliabilityLevel = TrackingReliabilityLevel.RELIABLE;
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

    const diagnosticNotes: string[] = [`selectedArm=${this._selectedArm}`];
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

    const output: ExerciseFrameOutput<
      BicepCurlStage,
      BicepCurlExerciseMeasurements
    > = {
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
        timestampSec: isValidTimestamp(input.timestampSec)
          ? input.timestampSec
          : 0,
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

  handleTrackingLoss(
    timestampSec: number = 0
  ): ExerciseFrameOutput<BicepCurlStage, BicepCurlExerciseMeasurements> {
    return this.update({
      landmarks: null,
      frameDimensions: null,
      jointAngles: [],
      timestampSec: isValidTimestamp(timestampSec) ? timestampSec : 0,
      isTracking: false,
    });
  }

  /**
   * Pause active bicep curl tracking, aborting any incomplete repetition
   * while preserving completed session repetitions.
   */
  pause(): ExerciseFrameOutput<BicepCurlStage, BicepCurlExerciseMeasurements> {
    this.detector.reset();
    this.counter.abortIncompleteRep();
    this.previousStage = BicepCurlStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.PAUSED;

    const preservedReps = this.counter.reps;
    const emptyMeasurements = createEmptyBicepCurlMeasurements(
      this._selectedArm
    );
    emptyMeasurements.counterResult = {
      ...emptyMeasurements.counterResult,
      reps: preservedReps,
    };

    this.lastOutput = {
      ...this.lastOutput,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: BicepCurlStage.UNKNOWN,
        previousStage: this.lastOutput.stage.stage,
        stageChanged: this.lastOutput.stage.stage !== BicepCurlStage.UNKNOWN,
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
    this.detector.reset();
    this.counter.abortIncompleteRep();
    this.previousStage = BicepCurlStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;

    const preservedReps = this.counter.reps;
    const emptyMeasurements = createEmptyBicepCurlMeasurements(
      this._selectedArm
    );
    emptyMeasurements.counterResult = {
      ...emptyMeasurements.counterResult,
      reps: preservedReps,
    };

    this.lastOutput = {
      ...this.lastOutput,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: BicepCurlStage.UNKNOWN,
        previousStage: this.lastOutput.stage.stage,
        stageChanged: this.lastOutput.stage.stage !== BicepCurlStage.UNKNOWN,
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
          stage: this.lastOutput.stage.stage as BicepCurlStage,
          repState: BicepCurlRepState.IDLE,
          isCounting: false,
          isReady: false,
          repCompleted: false,
          selectedArm: this._selectedArm,
        },
      },
    };
  }

  resetSession(): void {
    this.detector.reset();
    this.counter.reset();
    this.previousStage = null;
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
    this.lastOutput = this.createInitialSnapshot();
  }

  getSnapshot(): ExerciseFrameOutput<
    BicepCurlStage,
    BicepCurlExerciseMeasurements
  > {
    return this.lastOutput;
  }
}
