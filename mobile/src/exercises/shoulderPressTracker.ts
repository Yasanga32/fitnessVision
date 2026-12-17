/**
 * Standing Dumbbell Shoulder Press Exercise Tracker (STEP 6.3.2, Exercise 1).
 *
 * Implements `ExerciseTracker<ShoulderPressStage, ShoulderPressMeasurements>`
 * in `REPETITIONS` mode for an explicitly selected single arm (`LEFT` | `RIGHT`).
 * Consumes the shared smoothed elbow angle (`L-Elb`/`R-Elb`) from the pose
 * pipeline and applies isolated internal EMA smoothing to upper-arm elevation
 * and wrist relative height.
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
  ShoulderPressEligibilityStatus,
  evaluateShoulderPressPosition,
  type ShoulderPressMetricsConfig,
  type ShoulderPressPositionEvaluation,
} from '../utils/shoulderPressMetrics.ts';
import {
  ShoulderPressStage,
  ShoulderPressStateMachine,
  type ShoulderPressStageConfig,
} from '../utils/shoulderPressStage.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const DEFAULT_SHOULDER_PRESS_SIDE: AnatomicalSide = AnatomicalSide.LEFT;

export interface ShoulderPressMeasurements {
  selectedSide: AnatomicalSide;
  activeElbowAngleDeg: number | null;
  upperArmElevationDeg: number | null;
  wristRelativeHeightRatio: number | null;
  wristVelocityPerSec: number;
  positionEligibility: ShoulderPressPositionEvaluation;
}

export type ShoulderPressExerciseOutput = ExerciseFrameOutput<
  ShoulderPressStage,
  ShoulderPressMeasurements
>;

export interface ShoulderPressExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  stageConfig?: Partial<ShoulderPressStageConfig>;
  metricsConfig?: Partial<ShoulderPressMetricsConfig>;
  smoothingAlpha?: number;
}

export function isShoulderPressExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is ShoulderPressExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.SHOULDER_PRESS &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'wristRelativeHeightRatio' in output.measurements &&
    'positionEligibility' in output.measurements
  );
}

export class ShoulderPressExerciseTracker
  implements ExerciseTracker<ShoulderPressStage, ShoulderPressMeasurements>
{
  public readonly exerciseId = ExerciseId.SHOULDER_PRESS;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private _selectedSide: AnatomicalSide;
  private readonly machine: ShoulderPressStateMachine;
  private readonly metricsCfg: Partial<ShoulderPressMetricsConfig>;
  private readonly smoothingAlpha: number;
  private smoothedUpperArm: number | null = null;
  private smoothedWristRatio: number | null = null;
  private lastOutput: ShoulderPressExerciseOutput;

  constructor(options: ShoulderPressExerciseTrackerOptions = {}) {
    this._selectedSide = options.selectedSide ?? DEFAULT_SHOULDER_PRESS_SIDE;
    this.machine = new ShoulderPressStateMachine(options.stageConfig);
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
    this.clearSmoothers();
    this.machine.abortInProgress();
    return true;
  }

  private clearSmoothers(): void {
    this.smoothedUpperArm = null;
    this.smoothedWristRatio = null;
  }

  private ema(prev: number | null, next: number): number {
    return prev === null
      ? next
      : this.smoothingAlpha * next + (1 - this.smoothingAlpha) * prev;
  }

  public update(input: ExerciseFrameInput): ShoulderPressExerciseOutput {
    const ts = input.timestampSec;
    const hasLandmarks = input.landmarks !== null && input.landmarks.length >= 33;
    const hasDims =
      input.frameDimensions !== null &&
      input.frameDimensions.width > 0 &&
      input.frameDimensions.height > 0;

    if (!hasLandmarks || !hasDims || input.isTracking === false) {
      return this.handleTrackingLoss(ts);
    }

    const posEval = evaluateShoulderPressPosition(
      input.landmarks,
      input.frameDimensions!.width,
      input.frameDimensions!.height,
      this._selectedSide,
      this.metricsCfg,
    );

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
      posEval.status === ShoulderPressEligibilityStatus.ELIGIBLE;
    let upperArm: number | null = null;
    let wristRatio: number | null = null;

    if (
      isEligible &&
      activeElbowAngle !== null &&
      posEval.upperArmElevationDeg !== null &&
      posEval.wristRelativeHeightRatio !== null
    ) {
      this.smoothedUpperArm = this.ema(
        this.smoothedUpperArm,
        posEval.upperArmElevationDeg,
      );
      this.smoothedWristRatio = this.ema(
        this.smoothedWristRatio,
        posEval.wristRelativeHeightRatio,
      );
      upperArm = Math.round(this.smoothedUpperArm * 100) / 100;
      wristRatio = Math.round(this.smoothedWristRatio * 1000) / 1000;
    } else {
      this.clearSmoothers();
    }

    const cycle = this.machine.update(
      isEligible ? activeElbowAngle : null,
      upperArm,
      wristRatio,
      ts,
    );

    const isReliable =
      isEligible &&
      activeElbowAngle !== null &&
      upperArm !== null &&
      wristRatio !== null;
    const reasons = [...posEval.reasons];
    if (isEligible && activeElbowAngle === null) {
      reasons.push(`Selected-arm (${this._selectedSide}) elbow measurement unreliable.`);
    }
    const sideStr = this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right';

    this.lastOutput = {
      exerciseId: ExerciseId.SHOULDER_PRESS,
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
        wristRelativeHeightRatio: wristRatio,
        wristVelocityPerSec: cycle.wristVelocityPerSec,
        positionEligibility: posEval,
      },
      measurementAvailability: availability,
      diagnostics: {
        exerciseId: ExerciseId.SHOULDER_PRESS,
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

  public handleTrackingLoss(timestampSec: number): ShoulderPressExerciseOutput {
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

  public getSnapshot(): ShoulderPressExerciseOutput {
    return this.lastOutput;
  }

  private createEmptyOutput(
    ts: number,
    isTrackingLost: boolean,
  ): ShoulderPressExerciseOutput {
    return {
      exerciseId: ExerciseId.SHOULDER_PRESS,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: ShoulderPressStage.UNKNOWN,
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
        wristRelativeHeightRatio: null,
        wristVelocityPerSec: 0,
        positionEligibility: {
          status: ShoulderPressEligibilityStatus.CANNOT_ASSESS,
          selectedSide: this._selectedSide,
          upperArmElevationDeg: null,
          wristRelativeHeightRatio: null,
          torsoInclinationDeg: null,
          cameraView: CameraView.UNKNOWN,
          reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
        },
      },
      measurementAvailability: {},
      diagnostics: {
        exerciseId: ExerciseId.SHOULDER_PRESS,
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
