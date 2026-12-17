/**
 * Glute Bridge Exercise Tracker (STEP 6.3.1, Task 3).
 *
 * Implements `ExerciseTracker<GluteBridgeStage, GluteBridgeMeasurements>` in
 * `REPETITIONS` mode using selected-side hip and knee measurements.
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
  GluteBridgeEligibilityStatus,
  evaluateGluteBridgePosition,
  type GluteBridgePositionConfig,
  type GluteBridgePositionEvaluation,
} from '../utils/gluteBridgePosition.ts';
import {
  GluteBridgeStage,
  GluteBridgeStateMachine,
  type GluteBridgeStageConfig,
} from '../utils/gluteBridgeStage.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const DEFAULT_GLUTE_BRIDGE_SIDE: AnatomicalSide = AnatomicalSide.LEFT;

export interface GluteBridgeMeasurements {
  selectedSide: AnatomicalSide;
  activeHipAngle: number | null;
  activeKneeAngle: number | null;
  hipVelocityDegPerSec: number;
  positionEligibility: GluteBridgePositionEvaluation;
}

export type GluteBridgeExerciseOutput = ExerciseFrameOutput<
  GluteBridgeStage,
  GluteBridgeMeasurements
>;

export interface GluteBridgeExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  stageConfig?: Partial<GluteBridgeStageConfig>;
  positionConfig?: Partial<GluteBridgePositionConfig>;
}

export function isGluteBridgeExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is GluteBridgeExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.GLUTE_BRIDGE &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'activeHipAngle' in output.measurements &&
    'positionEligibility' in output.measurements
  );
}

export class GluteBridgeExerciseTracker
  implements ExerciseTracker<GluteBridgeStage, GluteBridgeMeasurements>
{
  public readonly exerciseId = ExerciseId.GLUTE_BRIDGE;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private _selectedSide: AnatomicalSide;
  private readonly machine: GluteBridgeStateMachine;
  private readonly positionCfg: Partial<GluteBridgePositionConfig>;
  private lastOutput: GluteBridgeExerciseOutput;

  constructor(options: GluteBridgeExerciseTrackerOptions = {}) {
    this._selectedSide = options.selectedSide ?? DEFAULT_GLUTE_BRIDGE_SIDE;
    this.machine = new GluteBridgeStateMachine(options.stageConfig);
    this.positionCfg = options.positionConfig ?? {};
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
    this.machine.abortInProgress();
    return true;
  }

  public update(input: ExerciseFrameInput): GluteBridgeExerciseOutput {
    if (
      input.isTracking === false ||
      !input.landmarks ||
      input.landmarks.length === 0
    ) {
      return this.handleTrackingLoss(input.timestampSec);
    }

    const hipKey: JointKey =
      this._selectedSide === AnatomicalSide.LEFT ? 'L-Hip' : 'R-Hip';
    const kneeKey: JointKey =
      this._selectedSide === AnatomicalSide.LEFT ? 'L-Knee' : 'R-Knee';

    const hipSample = input.jointAngles.find((m) => m.key === hipKey);
    const kneeSample = input.jointAngles.find((m) => m.key === kneeKey);
    const activeHipAngle =
      hipSample && hipSample.reliability.isReliable
        ? hipSample.smoothedAngle
        : null;
    const activeKneeAngle =
      kneeSample && kneeSample.reliability.isReliable
        ? kneeSample.smoothedAngle
        : null;

    const posEval = evaluateGluteBridgePosition(
      input.landmarks,
      input.frameDimensions?.width ?? null,
      input.frameDimensions?.height ?? null,
      this._selectedSide,
      activeKneeAngle,
      this.positionCfg,
    );

    const isEligible = posEval.status === GluteBridgeEligibilityStatus.ELIGIBLE;
    const cycle = this.machine.update(activeHipAngle, input.timestampSec, isEligible);
    this._lifecycleStatus = TrackerLifecycleStatus.ACTIVE;

    const availability: Record<string, MeasurementAvailability> = {};
    const reliableKeys: JointKey[] = [];
    const unreliableKeys: JointKey[] = [];
    for (const m of input.jointAngles) {
      const ok = m.reliability.isReliable && m.smoothedAngle !== null;
      if (ok) reliableKeys.push(m.key);
      else unreliableKeys.push(m.key);
      availability[m.key] = {
        key: m.key,
        status: ok
          ? MeasurementAvailabilityStatus.AVAILABLE
          : MeasurementAvailabilityStatus.UNRELIABLE,
        isAvailable: ok,
        isReliable: ok,
        value: ok ? m.smoothedAngle : null,
        rawValue: m.rawAngle,
        reasons: ok ? [] : m.reliability.reasons,
      };
    }

    this.lastOutput = {
      exerciseId: ExerciseId.GLUTE_BRIDGE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: cycle.stage,
        previousStage: cycle.previousStage,
        stageChanged: cycle.stageChanged,
        source: this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
      },
      repetition: {
        reps: cycle.reps,
        trackingMode: ExerciseTrackingMode.REPETITIONS,
        isInProgress: cycle.isInProgress,
        isReady: cycle.isReady,
        repJustCompleted: cycle.repJustCompleted,
      },
      reliability: {
        level:
          isEligible && activeHipAngle !== null
            ? TrackingReliabilityLevel.RELIABLE
            : TrackingReliabilityLevel.UNRELIABLE,
        isReliableForStaging: isEligible && activeHipAngle !== null,
        isTrackingLost: false,
        cameraView: posEval.cameraView,
        isSupportedView: posEval.cameraView === CameraView.SIDE,
        activeSide: this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
        reasons: posEval.reasons,
      },
      measurements: {
        selectedSide: this._selectedSide,
        activeHipAngle,
        activeKneeAngle,
        hipVelocityDegPerSec: cycle.hipVelocityDegPerSec,
        positionEligibility: posEval,
      },
      measurementAvailability: availability,
      feedback: [],
      diagnostics: {
        exerciseId: ExerciseId.GLUTE_BRIDGE,
        timestampSec: input.timestampSec,
        hasPoseLandmarks: true,
        hasValidFrameDimensions: Boolean(input.frameDimensions),
        reliableJointKeys: reliableKeys,
        unreliableJointKeys: unreliableKeys,
        activeSource:
          this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
        cameraView: posEval.cameraView,
        notes: [
          'Experimental glute bridge tracker; 2D projected geometry does not measure floor contact or spinal alignment.',
        ],
      },
    };
    return this.lastOutput;
  }

  public handleTrackingLoss(timestampSec?: number): GluteBridgeExerciseOutput {
    this.machine.abortInProgress();
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;
    this.lastOutput = this.createEmptyOutput(timestampSec ?? 0, true);
    return this.lastOutput;
  }

  public resetInProgressRep(): void {
    this.machine.abortInProgress();
  }

  public resetReps(): void {
    this.machine.resetReps();
    this.lastOutput = {
      ...this.lastOutput,
      repetition: {
        ...this.lastOutput.repetition,
        reps: 0,
        isInProgress: false,
        repJustCompleted: false,
      },
    };
  }

  public resetSession(): void {
    this.machine.resetSession();
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public getSnapshot(): GluteBridgeExerciseOutput {
    return this.lastOutput;
  }

  private createEmptyOutput(
    ts: number,
    isTrackingLost: boolean,
  ): GluteBridgeExerciseOutput {
    const prevReps = this.lastOutput?.repetition.reps ?? 0;
    return {
      exerciseId: ExerciseId.GLUTE_BRIDGE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: GluteBridgeStage.UNKNOWN,
        previousStage: null,
        stageChanged: false,
        source: 'none',
      },
      repetition: {
        reps: prevReps,
        trackingMode: ExerciseTrackingMode.REPETITIONS,
        isInProgress: false,
        isReady: false,
        repJustCompleted: false,
      },
      reliability: {
        level: isTrackingLost
          ? TrackingReliabilityLevel.LOST
          : TrackingReliabilityLevel.UNRELIABLE,
        isReliableForStaging: false,
        isTrackingLost,
        cameraView: CameraView.UNKNOWN,
        isSupportedView: false,
        activeSide: this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
        reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
      },
      measurements: {
        selectedSide: this._selectedSide,
        activeHipAngle: null,
        activeKneeAngle: null,
        hipVelocityDegPerSec: 0,
        positionEligibility: {
          status: GluteBridgeEligibilityStatus.CANNOT_ASSESS,
          selectedSide: this._selectedSide,
          torsoInclinationDeg: null,
          kneeAngleDeg: null,
          cameraView: CameraView.UNKNOWN,
          reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
        },
      },
      measurementAvailability: {},
      feedback: [],
      diagnostics: {
        exerciseId: ExerciseId.GLUTE_BRIDGE,
        timestampSec: ts,
        hasPoseLandmarks: false,
        hasValidFrameDimensions: false,
        reliableJointKeys: [],
        unreliableJointKeys: [],
        activeSource: 'none',
        cameraView: CameraView.UNKNOWN,
        notes: [],
      },
    };
  }
}
