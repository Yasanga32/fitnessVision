/**
 * Squat Exercise Tracker Adapter.
 *
 * Adapts the existing squat movement stage detector, repetition counter,
 * and 2D torso inclination pipeline to the generic `ExerciseTracker` interface
 * without altering any existing thresholds, smoothing parameters, or counting logic.
 */

import {
  ExerciseId,
  ExerciseMeasurementKey,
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
import type { JointAngleMeasurement, JointKey } from '../utils/angles.ts';
import { AngleSmoother } from '../utils/smoothing.ts';
import {
  SquatStage,
  SquatStageDetector,
  type SquatStageConfig,
  type SquatStageResult,
} from '../utils/squatStage.ts';
import {
  SquatRepCounter,
  type SquatCounterResult,
} from '../utils/squatCounter.ts';
import {
  CameraView,
  measureTorsoInclination,
  type TorsoInclinationResult,
} from '../utils/torsoInclination.ts';

export interface SquatExerciseTrackerOptions {
  stageConfig?: Partial<SquatStageConfig>;
  torsoAlpha?: number;
  feedbackEvaluator?: ExerciseFeedbackEvaluator<
    SquatStage,
    SquatExerciseMeasurements
  >;
}

export interface SquatExerciseMeasurements {
  stageResult: SquatStageResult;
  counterResult: SquatCounterResult;
  torsoResult: TorsoInclinationResult;
  bottomTorsoAngle: number | null;
  kneeAngle: number | null;
  hipAngle: number | null;
  kneeVelocity: number;
  hipVelocity: number;
}

const SQUAT_REQUIRED_JOINT_KEYS: readonly JointKey[] = [
  'L-Knee',
  'R-Knee',
  'L-Hip',
  'R-Hip',
];

export function createEmptyTorsoResult(): TorsoInclinationResult {
  return {
    rawAngle: null,
    smoothedAngle: null,
    cameraView: CameraView.UNKNOWN,
    isReliable: false,
    reasons: ['tracking loss'],
    source: 'none',
    shoulderPx: null,
    hipPx: null,
    ratio: null,
    shoulderWidthPx: null,
    torsoLengthPx: null,
    confidences: null,
  };
}

export function createEmptySquatMeasurements(): SquatExerciseMeasurements {
  return {
    stageResult: {
      stage: SquatStage.UNKNOWN,
      kneeAngle: null,
      hipAngle: null,
      kneeVelocity: 0,
      hipVelocity: 0,
      source: 'none',
    },
    counterResult: {
      reps: 0,
      stage: SquatStage.UNKNOWN,
      isCounting: false,
      repCompleted: false,
    },
    torsoResult: createEmptyTorsoResult(),
    bottomTorsoAngle: null,
    kneeAngle: null,
    hipAngle: null,
    kneeVelocity: 0,
    hipVelocity: 0,
  };
}

export function isSquatExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined
): output is ExerciseFrameOutput<SquatStage, SquatExerciseMeasurements> {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.SQUAT &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'stageResult' in output.measurements &&
    'counterResult' in output.measurements &&
    'torsoResult' in output.measurements
  );
}

function buildJointAvailability(
  key: JointKey,
  measurement: JointAngleMeasurement | undefined,
  isTracking: boolean
): MeasurementAvailability {
  if (!isTracking) {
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
      reasons: ['low visibility or out of frame'],
    };
  }

  if (measurement.reliability.isReliable && measurement.smoothedAngle !== null) {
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

  return {
    key,
    status: MeasurementAvailabilityStatus.UNRELIABLE,
    isAvailable: false,
    isReliable: false,
    value: null,
    rawValue: measurement.rawAngle,
    reasons: [...measurement.reliability.reasons],
  };
}

function buildTorsoAvailability(
  torsoResult: TorsoInclinationResult
): MeasurementAvailability {
  const angleValue = torsoResult.smoothedAngle ?? torsoResult.rawAngle;

  if (torsoResult.isReliable && angleValue !== null) {
    return {
      key: ExerciseMeasurementKey.TORSO_INCLINATION,
      status: MeasurementAvailabilityStatus.AVAILABLE,
      isAvailable: true,
      isReliable: true,
      value: angleValue,
      rawValue: torsoResult.rawAngle,
      reasons: [],
    };
  }

  if (torsoResult.cameraView === CameraView.FRONT) {
    return {
      key: ExerciseMeasurementKey.TORSO_INCLINATION,
      status: MeasurementAvailabilityStatus.UNSUPPORTED_VIEW,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: torsoResult.rawAngle,
      reasons: [...torsoResult.reasons],
    };
  }

  if (torsoResult.rawAngle === null) {
    return {
      key: ExerciseMeasurementKey.TORSO_INCLINATION,
      status: MeasurementAvailabilityStatus.MISSING_LANDMARKS,
      isAvailable: false,
      isReliable: false,
      value: null,
      rawValue: null,
      reasons: [...torsoResult.reasons],
    };
  }

  return {
    key: ExerciseMeasurementKey.TORSO_INCLINATION,
    status: MeasurementAvailabilityStatus.UNRELIABLE,
    isAvailable: false,
    isReliable: false,
    value: null,
    rawValue: torsoResult.rawAngle,
    reasons: [...torsoResult.reasons],
  };
}

export class SquatExerciseTracker
  implements ExerciseTracker<SquatStage, SquatExerciseMeasurements>
{
  public readonly exerciseId = ExerciseId.SQUAT;

  private detector: SquatStageDetector;
  private counter: SquatRepCounter;
  private torsoSmoother: AngleSmoother;
  private feedbackEvaluator?: ExerciseFeedbackEvaluator<
    SquatStage,
    SquatExerciseMeasurements
  >;
  private bottomTorsoAngle: number | null = null;
  private previousStage: SquatStage | null = null;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private lastOutput: ExerciseFrameOutput<SquatStage, SquatExerciseMeasurements>;

  constructor(options: SquatExerciseTrackerOptions = {}) {
    this.detector = new SquatStageDetector(options.stageConfig);
    this.counter = new SquatRepCounter();
    this.torsoSmoother = new AngleSmoother(options.torsoAlpha ?? 0.45);
    this.feedbackEvaluator = options.feedbackEvaluator;
    this.lastOutput = this.createInitialSnapshot();
  }

  get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  private createInitialSnapshot(): ExerciseFrameOutput<
    SquatStage,
    SquatExerciseMeasurements
  > {
    const emptyMeasurements = createEmptySquatMeasurements();
    return {
      exerciseId: this.exerciseId,
      lifecycleStatus: TrackerLifecycleStatus.UNINITIALIZED,
      stage: {
        stage: SquatStage.UNKNOWN,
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
        'L-Knee': buildJointAvailability('L-Knee', undefined, false),
        'R-Knee': buildJointAvailability('R-Knee', undefined, false),
        'L-Hip': buildJointAvailability('L-Hip', undefined, false),
        'R-Hip': buildJointAvailability('R-Hip', undefined, false),
        [ExerciseMeasurementKey.TORSO_INCLINATION]: buildTorsoAvailability(
          emptyMeasurements.torsoResult
        ),
      },
      feedback: [],
      diagnostics: {
        exerciseId: this.exerciseId,
        timestampSec: 0,
        hasPoseLandmarks: false,
        hasValidFrameDimensions: false,
        reliableJointKeys: [],
        unreliableJointKeys: [...SQUAT_REQUIRED_JOINT_KEYS],
        activeSource: 'none',
        cameraView: CameraView.UNKNOWN,
        notes: [],
      },
    };
  }

  update(
    input: ExerciseFrameInput
  ): ExerciseFrameOutput<SquatStage, SquatExerciseMeasurements> {
    const isTrackingActive = input.isTracking !== false;
    const effectiveLandmarks = isTrackingActive ? input.landmarks ?? [] : [];
    const frameW = input.frameDimensions?.width ?? 0;
    const frameH = input.frameDimensions?.height ?? 0;
    const hasPose = effectiveLandmarks.length >= 33 && frameW > 0 && frameH > 0;

    // 1. Extract smoothed knee and hip angles if reliable (matches useSquatTracker.ts)
    let leftKnee: number | null = null;
    let rightKnee: number | null = null;
    let leftHip: number | null = null;
    let rightHip: number | null = null;

    const jointMap = new Map<JointKey, JointAngleMeasurement>();
    if (isTrackingActive) {
      for (const m of input.jointAngles) {
        jointMap.set(m.key, m);
        if (m.key === 'L-Knee' && m.reliability.isReliable) {
          leftKnee = m.smoothedAngle;
        } else if (m.key === 'R-Knee' && m.reliability.isReliable) {
          rightKnee = m.smoothedAngle;
        } else if (m.key === 'L-Hip' && m.reliability.isReliable) {
          leftHip = m.smoothedAngle;
        } else if (m.key === 'R-Hip' && m.reliability.isReliable) {
          rightHip = m.smoothedAngle;
        }
      }
    }

    // 2. Update squat movement stage state machine
    const stageRes = this.detector.update(
      leftKnee,
      rightKnee,
      leftHip,
      rightHip,
      input.timestampSec
    );

    // 3. Update repetition counter
    const counterRes = this.counter.update(stageRes);

    // 4. Measure torso inclination angle and camera viewpoint
    const torsoRes = measureTorsoInclination(
      effectiveLandmarks,
      frameW,
      frameH,
      this.torsoSmoother
    );

    // 5. Track torso inclination at the BOTTOM of the squat
    if (stageRes.stage === SquatStage.BOTTOM) {
      const currentTorso = torsoRes.smoothedAngle ?? torsoRes.rawAngle;
      if (torsoRes.isReliable && currentTorso !== null) {
        this.bottomTorsoAngle = Math.round(currentTorso);
      }
    } else if (stageRes.stage === SquatStage.STANDING && !counterRes.isCounting) {
      // Rep completed or idle in standing: keep previous rep's bottom angle until next rep starts
    }

    const stageSnapshot: MovementStageSnapshot<SquatStage> = {
      stage: stageRes.stage,
      previousStage: this.previousStage,
      stageChanged:
        this.previousStage !== null && this.previousStage !== stageRes.stage,
      source: stageRes.source,
    };
    this.previousStage = stageRes.stage;

    const measurements: SquatExerciseMeasurements = {
      stageResult: stageRes,
      counterResult: counterRes,
      torsoResult: torsoRes,
      bottomTorsoAngle: this.bottomTorsoAngle,
      kneeAngle: stageRes.kneeAngle,
      hipAngle: stageRes.hipAngle,
      kneeVelocity: stageRes.kneeVelocity,
      hipVelocity: stageRes.hipVelocity,
    };

    const measurementAvailability: Record<string, MeasurementAvailability> = {
      'L-Knee': buildJointAvailability(
        'L-Knee',
        jointMap.get('L-Knee'),
        isTrackingActive
      ),
      'R-Knee': buildJointAvailability(
        'R-Knee',
        jointMap.get('R-Knee'),
        isTrackingActive
      ),
      'L-Hip': buildJointAvailability(
        'L-Hip',
        jointMap.get('L-Hip'),
        isTrackingActive
      ),
      'R-Hip': buildJointAvailability(
        'R-Hip',
        jointMap.get('R-Hip'),
        isTrackingActive
      ),
      [ExerciseMeasurementKey.TORSO_INCLINATION]:
        buildTorsoAvailability(torsoRes),
    };

    const reliableJointKeys: JointKey[] = [];
    const unreliableJointKeys: JointKey[] = [];
    for (const key of SQUAT_REQUIRED_JOINT_KEYS) {
      if (measurementAvailability[key].isReliable) {
        reliableJointKeys.push(key);
      } else {
        unreliableJointKeys.push(key);
      }
    }

    const isSupportedView =
      torsoRes.cameraView === CameraView.SIDE ||
      torsoRes.cameraView === CameraView.THREE_QUARTER ||
      torsoRes.cameraView === CameraView.FRONT;

    const isTrackingLost =
      !isTrackingActive ||
      (!hasPose && stageRes.source === 'none') ||
      stageRes.source === 'none';

    let reliabilityLevel: TrackingReliabilityLevel;
    if (!isTrackingActive || (!hasPose && stageRes.source === 'none')) {
      reliabilityLevel = TrackingReliabilityLevel.LOST;
    } else if (stageRes.source === 'none') {
      reliabilityLevel = TrackingReliabilityLevel.UNRELIABLE;
    } else if (!torsoRes.isReliable) {
      reliabilityLevel = TrackingReliabilityLevel.DEGRADED;
    } else {
      reliabilityLevel = TrackingReliabilityLevel.RELIABLE;
    }

    const reliabilityReasons: string[] = [];
    if (!isTrackingActive || (!hasPose && stageRes.source === 'none')) {
      reliabilityReasons.push('tracking loss');
    } else if (stageRes.source === 'none') {
      reliabilityReasons.push('insufficient reliable knee/hip pair');
    }
    for (const reason of torsoRes.reasons) {
      if (!reliabilityReasons.includes(reason)) {
        reliabilityReasons.push(reason);
      }
    }

    const reliability: ExerciseTrackingReliability = {
      level: reliabilityLevel,
      isReliableForStaging: stageRes.source !== 'none',
      isTrackingLost,
      cameraView: torsoRes.cameraView,
      isSupportedView,
      activeSide: stageRes.source,
      reasons: reliabilityReasons,
    };

    this._lifecycleStatus = isTrackingLost
      ? TrackerLifecycleStatus.TRACKING_LOST
      : TrackerLifecycleStatus.ACTIVE;

    const feedback: ExerciseFeedbackItem[] = this.feedbackEvaluator
      ? this.feedbackEvaluator.evaluate(
          input,
          stageSnapshot,
          measurements,
          reliability
        )
      : [];

    const output: ExerciseFrameOutput<SquatStage, SquatExerciseMeasurements> = {
      exerciseId: this.exerciseId,
      lifecycleStatus: this._lifecycleStatus,
      stage: stageSnapshot,
      repetition: {
        reps: counterRes.reps,
        isInProgress: counterRes.isCounting,
        isReady: this.counter.isReady,
        repJustCompleted: counterRes.repCompleted,
      },
      reliability,
      measurements,
      measurementAvailability,
      feedback,
      diagnostics: {
        exerciseId: this.exerciseId,
        timestampSec: input.timestampSec,
        hasPoseLandmarks: effectiveLandmarks.length >= 33,
        hasValidFrameDimensions: frameW > 0 && frameH > 0,
        reliableJointKeys,
        unreliableJointKeys,
        activeSource: stageRes.source,
        cameraView: torsoRes.cameraView,
        notes: [],
      },
    };

    this.lastOutput = output;
    return output;
  }

  handleTrackingLoss(
    timestampSec: number = 0
  ): ExerciseFrameOutput<SquatStage, SquatExerciseMeasurements> {
    return this.update({
      landmarks: null,
      frameDimensions: null,
      jointAngles: [],
      timestampSec,
      isTracking: false,
    });
  }

  resetInProgressRep(): void {
    this.detector.reset();
    const counterRes = this.counter.update(SquatStage.UNKNOWN);
    this.torsoSmoother.reset('Torso');
    this.bottomTorsoAngle = null;
    this.previousStage = SquatStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;

    const emptyMeasurements = createEmptySquatMeasurements();
    emptyMeasurements.counterResult = counterRes;

    this.lastOutput = {
      ...this.lastOutput,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: SquatStage.UNKNOWN,
        previousStage: this.lastOutput.stage.stage,
        stageChanged: this.lastOutput.stage.stage !== SquatStage.UNKNOWN,
        source: 'none',
      },
      repetition: {
        reps: counterRes.reps,
        isInProgress: false,
        isReady: this.counter.isReady,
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
    this.bottomTorsoAngle = null;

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
          stage: this.lastOutput.stage.stage as SquatStage,
          isCounting: false,
          repCompleted: false,
        },
        bottomTorsoAngle: null,
      },
    };
  }

  resetSession(): void {
    this.detector.reset();
    this.counter.reset();
    this.torsoSmoother.resetAll();
    this.bottomTorsoAngle = null;
    this.previousStage = null;
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
    this.lastOutput = this.createInitialSnapshot();
  }

  getSnapshot(): ExerciseFrameOutput<SquatStage, SquatExerciseMeasurements> {
    return this.lastOutput;
  }
}
