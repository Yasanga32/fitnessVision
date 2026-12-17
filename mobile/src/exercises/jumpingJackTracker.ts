/**
 * Standard Jumping Jack Exercise Tracker (STEP 6.3.1c, Task 3).
 *
 * Implements `ExerciseTracker<JumpingJackStage, JumpingJackMeasurements>` in
 * `REPETITIONS` mode using front-view bilateral arm elevation and stance-width
 * geometry with internal EMA smoothing that resets cleanly on tracking loss,
 * camera switch, or session reset.
 */

import {
  ExerciseId,
  ExerciseTrackingMode,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
  type ExerciseFrameInput,
  type ExerciseFrameOutput,
  type ExerciseTracker,
  type MeasurementAvailability,
} from '../types/exercise.ts';
import type { JointKey } from '../utils/angles.ts';
import {
  JumpingJackEligibilityStatus,
  evaluateJumpingJackBilateral,
  type JumpingJackBilateralEvaluation,
  type JumpingJackMetricsConfig,
} from '../utils/jumpingJackMetrics.ts';
import {
  JumpingJackStage,
  JumpingJackStateMachine,
  type JumpingJackStageConfig,
} from '../utils/jumpingJackStage.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export interface JumpingJackMeasurements {
  leftArmElevationDeg: number | null;
  rightArmElevationDeg: number | null;
  stanceWidthRatio: number | null;
  armVelocityDegPerSec: number;
  stanceVelocityPerSec: number;
  bilateralLandmarksUnavailable: boolean;
  isFrontViewRecommended: boolean;
  bilateralEvaluation: JumpingJackBilateralEvaluation;
}

export type JumpingJackExerciseOutput = ExerciseFrameOutput<
  JumpingJackStage,
  JumpingJackMeasurements
>;

export interface JumpingJackExerciseTrackerOptions {
  stageConfig?: Partial<JumpingJackStageConfig>;
  metricsConfig?: Partial<JumpingJackMetricsConfig>;
  smoothingAlpha?: number;
}

export function isJumpingJackExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is JumpingJackExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.JUMPING_JACK &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'stanceWidthRatio' in output.measurements &&
    'bilateralEvaluation' in output.measurements
  );
}

export class JumpingJackExerciseTracker
  implements ExerciseTracker<JumpingJackStage, JumpingJackMeasurements>
{
  public readonly exerciseId = ExerciseId.JUMPING_JACK;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private readonly machine: JumpingJackStateMachine;
  private readonly metricsCfg: Partial<JumpingJackMetricsConfig>;
  private readonly smoothingAlpha: number;
  private smoothedLeftArm: number | null = null;
  private smoothedRightArm: number | null = null;
  private smoothedStance: number | null = null;
  private lastOutput: JumpingJackExerciseOutput;

  constructor(options: JumpingJackExerciseTrackerOptions = {}) {
    this.machine = new JumpingJackStateMachine(options.stageConfig);
    this.metricsCfg = options.metricsConfig ?? {};
    this.smoothingAlpha = options.smoothingAlpha ?? 0.45;
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  private clearSmoothers(): void {
    this.smoothedLeftArm = null;
    this.smoothedRightArm = null;
    this.smoothedStance = null;
  }

  private ema(prev: number | null, next: number): number {
    return prev === null
      ? next
      : this.smoothingAlpha * next + (1 - this.smoothingAlpha) * prev;
  }

  public update(input: ExerciseFrameInput): JumpingJackExerciseOutput {
    const ts = input.timestampSec;
    const hasLandmarks = input.landmarks !== null && input.landmarks.length >= 33;
    const hasDims =
      input.frameDimensions !== null &&
      input.frameDimensions.width > 0 &&
      input.frameDimensions.height > 0;

    if (!hasLandmarks || !hasDims || input.isTracking === false) {
      return this.handleTrackingLoss(ts);
    }

    const evalRes = evaluateJumpingJackBilateral(
      input.landmarks,
      input.frameDimensions!.width,
      input.frameDimensions!.height,
      this.metricsCfg,
    );

    const reliableKeys: JointKey[] = [];
    const unreliableKeys: JointKey[] = [];
    const availability: Record<string, MeasurementAvailability> = {};
    for (const m of input.jointAngles) {
      if (m.reliability.isReliable && m.smoothedAngle !== null) {
        reliableKeys.push(m.key);
        availability[m.key] = {
          key: m.key,
          status: MeasurementAvailabilityStatus.AVAILABLE,
          isAvailable: true,
          isReliable: true,
          value: m.smoothedAngle,
          rawValue: m.rawAngle,
          reasons: [],
        };
      } else {
        unreliableKeys.push(m.key);
        availability[m.key] = {
          key: m.key,
          status: MeasurementAvailabilityStatus.UNRELIABLE,
          isAvailable: false,
          isReliable: false,
          value: null,
          rawValue: m.rawAngle,
          reasons: m.reliability.reasons,
        };
      }
    }

    this._lifecycleStatus = TrackerLifecycleStatus.ACTIVE;

    const isEligible = evalRes.status === JumpingJackEligibilityStatus.ELIGIBLE;
    let leftArm: number | null = null;
    let rightArm: number | null = null;
    let stance: number | null = null;

    if (
      isEligible &&
      evalRes.leftArmElevationDeg !== null &&
      evalRes.rightArmElevationDeg !== null &&
      evalRes.stanceWidthRatio !== null
    ) {
      this.smoothedLeftArm = this.ema(
        this.smoothedLeftArm,
        evalRes.leftArmElevationDeg,
      );
      this.smoothedRightArm = this.ema(
        this.smoothedRightArm,
        evalRes.rightArmElevationDeg,
      );
      this.smoothedStance = this.ema(
        this.smoothedStance,
        evalRes.stanceWidthRatio,
      );
      leftArm = Math.round(this.smoothedLeftArm * 100) / 100;
      rightArm = Math.round(this.smoothedRightArm * 100) / 100;
      stance = Math.round(this.smoothedStance * 1000) / 1000;
    } else {
      this.clearSmoothers();
    }

    const cycle = this.machine.update(leftArm, rightArm, stance, ts);
    const isReliable = isEligible && leftArm !== null && rightArm !== null && stance !== null;
    const reasons = [...evalRes.reasons];
    if (!isEligible && reasons.length === 0) {
      reasons.push('Jumping jack position not eligible.');
    }

    this.lastOutput = {
      exerciseId: ExerciseId.JUMPING_JACK,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: cycle.stage,
        previousStage: cycle.previousStage,
        stageChanged: cycle.stageChanged,
        source: isReliable ? 'both' : 'none',
      },
      repetition: {
        reps: cycle.reps,
        repJustCompleted: cycle.repJustCompleted,
        isInProgress: cycle.isInProgress,
        isReady: cycle.isReady,
        trackingMode: ExerciseTrackingMode.REPETITIONS,
      },
      reliability: {
        level: isReliable
          ? TrackingReliabilityLevel.RELIABLE
          : TrackingReliabilityLevel.UNRELIABLE,
        isReliableForStaging: isReliable,
        isTrackingLost: false,
        cameraView: evalRes.cameraView,
        isSupportedView: evalRes.cameraView === CameraView.FRONT,
        activeSide: isReliable ? 'both' : 'none',
        reasons,
      },
      measurements: {
        leftArmElevationDeg: leftArm,
        rightArmElevationDeg: rightArm,
        stanceWidthRatio: stance,
        armVelocityDegPerSec: cycle.armVelocityDegPerSec,
        stanceVelocityPerSec: cycle.stanceVelocityPerSec,
        bilateralLandmarksUnavailable: evalRes.bilateralLandmarksUnavailable,
        isFrontViewRecommended: evalRes.isFrontViewRecommended,
        bilateralEvaluation: evalRes,
      },
      measurementAvailability: availability,
      diagnostics: {
        exerciseId: ExerciseId.JUMPING_JACK,
        timestampSec: ts,
        hasPoseLandmarks: hasLandmarks,
        hasValidFrameDimensions: hasDims,
        reliableJointKeys: reliableKeys,
        unreliableJointKeys: unreliableKeys,
        activeSource: isReliable ? 'both' : 'none',
        cameraView: evalRes.cameraView,
        notes: reasons,
      },
      feedback: [],
    };

    return this.lastOutput;
  }

  public handleTrackingLoss(timestampSec: number): JumpingJackExerciseOutput {
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;
    this.clearSmoothers();
    this.machine.abortInProgress();
    this.lastOutput = this.createEmptyOutput(timestampSec, true);
    return this.lastOutput;
  }

  public resetInProgressRep(): void {
    this.clearSmoothers();
    this.machine.abortInProgress();
  }

  public resetReps(): void {
    this.clearSmoothers();
    this.machine.resetReps();
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public resetSession(): void {
    this.resetReps();
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
  }

  public getSnapshot(): JumpingJackExerciseOutput {
    return this.lastOutput;
  }

  private createEmptyOutput(
    ts: number,
    isTrackingLost: boolean,
  ): JumpingJackExerciseOutput {
    return {
      exerciseId: ExerciseId.JUMPING_JACK,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: JumpingJackStage.UNKNOWN,
        previousStage: null,
        stageChanged: false,
        source: 'none',
      },
      repetition: {
        reps: this.machine.getReps(),
        repJustCompleted: false,
        isInProgress: false,
        isReady: false,
        trackingMode: ExerciseTrackingMode.REPETITIONS,
      },
      reliability: {
        level: isTrackingLost
          ? TrackingReliabilityLevel.LOST
          : TrackingReliabilityLevel.UNRELIABLE,
        isReliableForStaging: false,
        isTrackingLost,
        cameraView: CameraView.UNKNOWN,
        isSupportedView: false,
        activeSide: 'none',
        reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
      },
      measurements: {
        leftArmElevationDeg: null,
        rightArmElevationDeg: null,
        stanceWidthRatio: null,
        armVelocityDegPerSec: 0,
        stanceVelocityPerSec: 0,
        bilateralLandmarksUnavailable: true,
        isFrontViewRecommended: false,
        bilateralEvaluation: {
          status: JumpingJackEligibilityStatus.CANNOT_ASSESS,
          bilateralLandmarksUnavailable: true,
          isFrontViewRecommended: false,
          cameraView: CameraView.UNKNOWN,
          leftArmElevationDeg: null,
          rightArmElevationDeg: null,
          stanceWidthRatio: null,
          leftLegAbductionDeg: null,
          rightLegAbductionDeg: null,
          shoulderWidthPx: null,
          ankleSeparationPx: null,
          reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
        },
      },
      measurementAvailability: {},
      diagnostics: {
        exerciseId: ExerciseId.JUMPING_JACK,
        timestampSec: ts,
        hasPoseLandmarks: false,
        hasValidFrameDimensions: false,
        reliableJointKeys: [],
        unreliableJointKeys: [],
        activeSource: 'none',
        cameraView: CameraView.UNKNOWN,
        notes: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
      },
      feedback: [],
    };
  }
}
