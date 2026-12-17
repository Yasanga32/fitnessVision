/**
 * Standing Calf Raise Exercise Tracker (STEP 6.3.1c, Task 2).
 *
 * Implements `ExerciseTracker<CalfRaiseStage, CalfRaiseMeasurements>` in
 * `REPETITIONS` mode using selected-side foot/leg landmarks and a dedicated
 * foot-relative heel elevation smoother that resets cleanly on tracking loss,
 * side change, camera switch, or session reset.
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
  CalfRaiseEligibilityStatus,
  evaluateCalfRaisePosition,
  type CalfRaisePositionConfig,
  type CalfRaisePositionEvaluation,
} from '../utils/calfRaisePosition.ts';
import {
  CalfRaiseStage,
  CalfRaiseStateMachine,
  type CalfRaiseStageConfig,
} from '../utils/calfRaiseStage.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const DEFAULT_CALF_RAISE_SIDE: AnatomicalSide = AnatomicalSide.LEFT;

export interface CalfRaiseMeasurements {
  selectedSide: AnatomicalSide;
  rawHeelElevationRatio: number | null;
  smoothedHeelElevationRatio: number | null;
  footPitchDeg: number | null;
  elevationVelocityPerSec: number;
  footLandmarksUnavailable: boolean;
  positionEligibility: CalfRaisePositionEvaluation;
}

export type CalfRaiseExerciseOutput = ExerciseFrameOutput<
  CalfRaiseStage,
  CalfRaiseMeasurements
>;

export interface CalfRaiseExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  stageConfig?: Partial<CalfRaiseStageConfig>;
  positionConfig?: Partial<CalfRaisePositionConfig>;
  smoothingAlpha?: number;
}

export function isCalfRaiseExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is CalfRaiseExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.CALF_RAISE &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'smoothedHeelElevationRatio' in output.measurements &&
    'positionEligibility' in output.measurements
  );
}

export class CalfRaiseExerciseTracker
  implements ExerciseTracker<CalfRaiseStage, CalfRaiseMeasurements>
{
  public readonly exerciseId = ExerciseId.CALF_RAISE;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private _selectedSide: AnatomicalSide;
  private readonly machine: CalfRaiseStateMachine;
  private readonly positionCfg: Partial<CalfRaisePositionConfig>;
  private readonly smoothingAlpha: number;
  private smoothedRatio: number | null = null;
  private lastOutput: CalfRaiseExerciseOutput;

  constructor(options: CalfRaiseExerciseTrackerOptions = {}) {
    this._selectedSide = options.selectedSide ?? DEFAULT_CALF_RAISE_SIDE;
    this.machine = new CalfRaiseStateMachine(options.stageConfig);
    this.positionCfg = options.positionConfig ?? {};
    this.smoothingAlpha = options.smoothingAlpha ?? 0.35;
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
    this.smoothedRatio = null;
    this.machine.abortInProgress();
    return true;
  }

  public update(input: ExerciseFrameInput): CalfRaiseExerciseOutput {
    const ts = input.timestampSec;
    const hasLandmarks = input.landmarks !== null && input.landmarks.length >= 33;
    const hasDims =
      input.frameDimensions !== null &&
      input.frameDimensions.width > 0 &&
      input.frameDimensions.height > 0;

    if (!hasLandmarks || !hasDims || input.isTracking === false) {
      return this.handleTrackingLoss(ts);
    }

    const posEval = evaluateCalfRaisePosition(
      input.landmarks,
      input.frameDimensions!.width,
      input.frameDimensions!.height,
      this._selectedSide,
      this.positionCfg,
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

    const rawRatio = posEval.heelElevationRatio;
    let smoothedRatio: number | null = null;
    if (
      posEval.status === CalfRaiseEligibilityStatus.ELIGIBLE &&
      rawRatio !== null &&
      Number.isFinite(rawRatio)
    ) {
      if (this.smoothedRatio === null) {
        this.smoothedRatio = rawRatio;
      } else {
        this.smoothedRatio =
          this.smoothingAlpha * rawRatio +
          (1 - this.smoothingAlpha) * this.smoothedRatio;
      }
      smoothedRatio = Math.round(this.smoothedRatio * 10000) / 10000;
    } else {
      // Clear smoother when position is ineligible or foot landmarks are lost
      this.smoothedRatio = null;
    }

    const cycle = this.machine.update(smoothedRatio, ts);

    const isEligible = posEval.status === CalfRaiseEligibilityStatus.ELIGIBLE;
    const isReliable = isEligible && smoothedRatio !== null;
    const reasons = [...posEval.reasons];
    if (!isEligible && reasons.length === 0) {
      reasons.push('Calf raise position not eligible.');
    }

    this.lastOutput = {
      exerciseId: ExerciseId.CALF_RAISE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: cycle.stage,
        previousStage: cycle.previousStage,
        stageChanged: cycle.stageChanged,
        source:
          isReliable
            ? this._selectedSide === AnatomicalSide.LEFT
              ? 'left'
              : 'right'
            : 'none',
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
          posEval.cameraView === CameraView.SIDE ||
          posEval.cameraView === CameraView.THREE_QUARTER,
        activeSide:
          isReliable
            ? this._selectedSide === AnatomicalSide.LEFT
              ? 'left'
              : 'right'
            : 'none',
        reasons,
      },
      measurements: {
        selectedSide: this._selectedSide,
        rawHeelElevationRatio: rawRatio,
        smoothedHeelElevationRatio: smoothedRatio,
        footPitchDeg: posEval.footPitchDeg,
        elevationVelocityPerSec: cycle.elevationVelocityPerSec,
        footLandmarksUnavailable: posEval.footLandmarksUnavailable,
        positionEligibility: posEval,
      },
      measurementAvailability: availability,
      diagnostics: {
        exerciseId: ExerciseId.CALF_RAISE,
        timestampSec: ts,
        hasPoseLandmarks: hasLandmarks,
        hasValidFrameDimensions: hasDims,
        reliableJointKeys: reliableKeys,
        unreliableJointKeys: unreliableKeys,
        activeSource:
          isReliable
            ? this._selectedSide === AnatomicalSide.LEFT
              ? 'left'
              : 'right'
            : 'none',
        cameraView: posEval.cameraView,
        notes: reasons,
      },
      feedback: [],
    };

    return this.lastOutput;
  }

  public handleTrackingLoss(timestampSec: number): CalfRaiseExerciseOutput {
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;
    this.smoothedRatio = null;
    this.machine.abortInProgress();
    this.lastOutput = this.createEmptyOutput(timestampSec, true);
    return this.lastOutput;
  }

  public resetInProgressRep(): void {
    this.smoothedRatio = null;
    this.machine.abortInProgress();
  }

  public resetReps(): void {
    this.smoothedRatio = null;
    this.machine.resetReps();
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public resetSession(): void {
    this.resetReps();
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
  }

  public getSnapshot(): CalfRaiseExerciseOutput {
    return this.lastOutput;
  }

  private createEmptyOutput(
    ts: number,
    isTrackingLost: boolean,
  ): CalfRaiseExerciseOutput {
    return {
      exerciseId: ExerciseId.CALF_RAISE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: CalfRaiseStage.UNKNOWN,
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
        rawHeelElevationRatio: null,
        smoothedHeelElevationRatio: null,
        footPitchDeg: null,
        elevationVelocityPerSec: 0,
        footLandmarksUnavailable: true,
        positionEligibility: {
          status: CalfRaiseEligibilityStatus.CANNOT_ASSESS,
          selectedSide: this._selectedSide,
          footLandmarksUnavailable: true,
          heelElevationRatio: null,
          footPitchDeg: null,
          torsoInclinationDeg: null,
          kneeAngleDeg: null,
          footLengthPx: null,
          cameraView: CameraView.UNKNOWN,
          reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
        },
      },
      measurementAvailability: {},
      diagnostics: {
        exerciseId: ExerciseId.CALF_RAISE,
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
