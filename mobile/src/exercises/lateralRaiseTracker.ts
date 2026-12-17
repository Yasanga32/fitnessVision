/**
 * Standing Dumbbell Lateral Raise Exercise Tracker (STEP 6.3.2, Exercise 2).
 *
 * Implements `ExerciseTracker<LateralRaiseStage, LateralRaiseMeasurements>`
 * in `REPETITIONS` mode for an explicitly selected single arm (`LEFT` | `RIGHT`).
 * Consumes the shared smoothed elbow angle (`L-Elb`/`R-Elb`) and applies
 * isolated internal EMA smoothing to upper-arm elevation relative to the torso.
 */

import {
  AnatomicalSide,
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
  LateralRaiseEligibilityStatus,
  evaluateLateralRaisePosition,
  type LateralRaiseMetricsConfig,
  type LateralRaisePositionEvaluation,
} from '../utils/lateralRaiseMetrics.ts';
import {
  LateralRaiseStage,
  LateralRaiseStateMachine,
  type LateralRaiseStageConfig,
} from '../utils/lateralRaiseStage.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const DEFAULT_LATERAL_RAISE_SIDE: AnatomicalSide = AnatomicalSide.LEFT;

export interface LateralRaiseMeasurements {
  selectedSide: AnatomicalSide;
  activeElbowAngleDeg: number | null;
  upperArmElevationDeg: number | null;
  armVelocityDegPerSec: number;
  isFrontViewRecommended: boolean;
  positionEligibility: LateralRaisePositionEvaluation;
}

export type LateralRaiseExerciseOutput = ExerciseFrameOutput<
  LateralRaiseStage,
  LateralRaiseMeasurements
>;

export interface LateralRaiseExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  stageConfig?: Partial<LateralRaiseStageConfig>;
  metricsConfig?: Partial<LateralRaiseMetricsConfig>;
  smoothingAlpha?: number;
}

export function isLateralRaiseExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is LateralRaiseExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.LATERAL_RAISE &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'upperArmElevationDeg' in output.measurements &&
    'positionEligibility' in output.measurements &&
    !('wristRelativeHeightRatio' in output.measurements)
  );
}

export class LateralRaiseExerciseTracker
  implements ExerciseTracker<LateralRaiseStage, LateralRaiseMeasurements>
{
  public readonly exerciseId = ExerciseId.LATERAL_RAISE;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private _selectedSide: AnatomicalSide;
  private readonly machine: LateralRaiseStateMachine;
  private readonly metricsCfg: Partial<LateralRaiseMetricsConfig>;
  private readonly smoothingAlpha: number;
  private smoothedUpperArm: number | null = null;
  private lastOutput: LateralRaiseExerciseOutput;

  constructor(options: LateralRaiseExerciseTrackerOptions = {}) {
    this._selectedSide = options.selectedSide ?? DEFAULT_LATERAL_RAISE_SIDE;
    this.machine = new LateralRaiseStateMachine(options.stageConfig);
    this.metricsCfg = options.metricsConfig ?? {};
    this.smoothingAlpha = options.smoothingAlpha ?? 0.4;
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  public getSelectedSide(): AnatomicalSide {
    return this._selectedSide;
  }

  public setSelectedSide(side: AnatomicalSide): boolean {
    if (side === this._selectedSide) return false;
    this._selectedSide = side;
    this.smoothedUpperArm = null;
    this.machine.abortInProgress();
    return true;
  }

  public update(input: ExerciseFrameInput): LateralRaiseExerciseOutput {
    const ts = input.timestampSec;
    const hasLandmarks = input.landmarks !== null && input.landmarks.length >= 33;
    const hasDims =
      input.frameDimensions !== null &&
      input.frameDimensions.width > 0 &&
      input.frameDimensions.height > 0;

    if (!hasLandmarks || !hasDims || input.isTracking === false) {
      return this.handleTrackingLoss(ts);
    }

    const elbowKey: JointKey =
      this._selectedSide === AnatomicalSide.LEFT ? 'L-Elb' : 'R-Elb';
    const elbowSample = input.jointAngles.find((m) => m.key === elbowKey);
    const activeElbowAngle =
      elbowSample &&
      elbowSample.reliability.isReliable &&
      elbowSample.smoothedAngle !== null &&
      Number.isFinite(elbowSample.smoothedAngle)
        ? elbowSample.smoothedAngle
        : null;

    const posEval = evaluateLateralRaisePosition(
      input.landmarks,
      input.frameDimensions!.width,
      input.frameDimensions!.height,
      this._selectedSide,
      activeElbowAngle,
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

    const isEligible =
      posEval.status === LateralRaiseEligibilityStatus.ELIGIBLE;
    let upperArm: number | null = null;

    if (
      isEligible &&
      activeElbowAngle !== null &&
      posEval.upperArmElevationDeg !== null
    ) {
      if (this.smoothedUpperArm === null) {
        this.smoothedUpperArm = posEval.upperArmElevationDeg;
      } else {
        this.smoothedUpperArm =
          this.smoothingAlpha * posEval.upperArmElevationDeg +
          (1 - this.smoothingAlpha) * this.smoothedUpperArm;
      }
      upperArm = Math.round(this.smoothedUpperArm * 100) / 100;
    } else {
      this.smoothedUpperArm = null;
    }

    const cycle = this.machine.update(upperArm, ts);
    const isReliable = isEligible && activeElbowAngle !== null && upperArm !== null;
    const reasons = [...posEval.reasons];
    if (isEligible && activeElbowAngle === null) {
      reasons.push(`Selected-arm (${this._selectedSide}) elbow measurement unreliable.`);
    }
    const sideStr = this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right';

    this.lastOutput = {
      exerciseId: ExerciseId.LATERAL_RAISE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: cycle.stage,
        previousStage: cycle.previousStage,
        stageChanged: cycle.stageChanged,
        source: isReliable ? sideStr : 'none',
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
        cameraView: posEval.cameraView,
        isSupportedView:
          posEval.cameraView === CameraView.FRONT ||
          posEval.cameraView === CameraView.THREE_QUARTER,
        activeSide: isReliable ? sideStr : 'none',
        reasons,
      },
      measurements: {
        selectedSide: this._selectedSide,
        activeElbowAngleDeg: isReliable ? activeElbowAngle : null,
        upperArmElevationDeg: upperArm,
        armVelocityDegPerSec: cycle.armVelocityDegPerSec,
        isFrontViewRecommended: posEval.isFrontViewRecommended,
        positionEligibility: posEval,
      },
      measurementAvailability: availability,
      diagnostics: {
        exerciseId: ExerciseId.LATERAL_RAISE,
        timestampSec: ts,
        hasPoseLandmarks: hasLandmarks,
        hasValidFrameDimensions: hasDims,
        reliableJointKeys: reliableKeys,
        unreliableJointKeys: unreliableKeys,
        activeSource: isReliable ? sideStr : 'none',
        cameraView: posEval.cameraView,
        notes: reasons,
      },
      feedback: [],
    };

    return this.lastOutput;
  }

  public handleTrackingLoss(timestampSec: number): LateralRaiseExerciseOutput {
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;
    this.smoothedUpperArm = null;
    this.machine.abortInProgress();
    this.lastOutput = this.createEmptyOutput(timestampSec, true);
    return this.lastOutput;
  }

  public resetInProgressRep(): void {
    this.smoothedUpperArm = null;
    this.machine.abortInProgress();
  }

  public resetReps(): void {
    this.smoothedUpperArm = null;
    this.machine.resetReps();
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public resetSession(): void {
    this.resetReps();
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
  }

  public getSnapshot(): LateralRaiseExerciseOutput {
    return this.lastOutput;
  }

  private createEmptyOutput(
    ts: number,
    isTrackingLost: boolean,
  ): LateralRaiseExerciseOutput {
    return {
      exerciseId: ExerciseId.LATERAL_RAISE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: LateralRaiseStage.UNKNOWN,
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
        selectedSide: this._selectedSide,
        activeElbowAngleDeg: null,
        upperArmElevationDeg: null,
        armVelocityDegPerSec: 0,
        isFrontViewRecommended: false,
        positionEligibility: {
          status: LateralRaiseEligibilityStatus.CANNOT_ASSESS,
          selectedSide: this._selectedSide,
          isFrontViewRecommended: false,
          upperArmElevationDeg: null,
          torsoInclinationDeg: null,
          cameraView: CameraView.UNKNOWN,
          reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
        },
      },
      measurementAvailability: {},
      diagnostics: {
        exerciseId: ExerciseId.LATERAL_RAISE,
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
