/**
 * Stationary Split-Stance Lunge Exercise Tracker (STEP 6.3.1, Task 4).
 *
 * Supports explicit lead-leg selection (`LEFT` or `RIGHT`), distinguishes
 * unsupported lunge/stance variations from unassessable observations, and
 * tracks strict TOP -> DESCENDING -> BOTTOM -> ASCENDING -> TOP cycles.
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
import type { Landmark } from '../types/pose.ts';
import {
  LEFT_ANKLE,
  LEFT_HIP,
  LEFT_SHOULDER,
  RIGHT_ANKLE,
  RIGHT_HIP,
  RIGHT_SHOULDER,
  isLandmarkInFrame,
  type JointKey,
} from '../utils/angles.ts';
import {
  LungeStage,
  LungeStanceStatus,
  LungeStateMachine,
  type LungeStageConfig,
} from '../utils/lungeStage.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from '../utils/torsoInclination.ts';

export const DEFAULT_LUNGE_LEAD_LEG: AnatomicalSide = AnatomicalSide.LEFT;

export interface LungeStanceEvaluation {
  status: LungeStanceStatus;
  leadLeg: AnatomicalSide;
  torsoInclinationDeg: number | null;
  ankleSplitRatio: number | null;
  cameraView: CameraView;
  reasons: string[];
}

export interface LungeMeasurements {
  leadLeg: AnatomicalSide;
  leadKneeAngle: number | null;
  leadHipAngle: number | null;
  kneeVelocityDegPerSec: number;
  stanceEvaluation: LungeStanceEvaluation;
}

export type LungeExerciseOutput = ExerciseFrameOutput<
  LungeStage,
  LungeMeasurements
>;

export interface LungeExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  leadLeg?: AnatomicalSide;
  stageConfig?: Partial<LungeStageConfig>;
  maxTorsoInclinationDeg?: number;
  minAnkleSplitRatio?: number;
}

export function isLungeExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is LungeExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.LUNGE &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'leadLeg' in output.measurements &&
    'stanceEvaluation' in output.measurements
  );
}

function isLmValid(lm: Landmark | undefined): lm is Landmark {
  return (
    lm !== undefined &&
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    (lm.visibility ?? 0) >= 0.5 &&
    isLandmarkInFrame(lm)
  );
}

export function evaluateLungeStance(
  landmarks: Landmark[] | null,
  frameWidth: number | null,
  frameHeight: number | null,
  leadLeg: AnatomicalSide,
  maxTorsoInclinationDeg = 55,
  minAnkleSplitRatio = 0.12,
): LungeStanceEvaluation {
  if (
    !landmarks ||
    landmarks.length < 29 ||
    !frameWidth ||
    !frameHeight ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return {
      status: LungeStanceStatus.CANNOT_ASSESS,
      leadLeg,
      torsoInclinationDeg: null,
      ankleSplitRatio: null,
      cameraView: CameraView.UNKNOWN,
      reasons: ['Missing landmarks or invalid frame dimensions.'],
    };
  }

  const shIdx = leadLeg === AnatomicalSide.LEFT ? LEFT_SHOULDER : RIGHT_SHOULDER;
  const hpIdx = leadLeg === AnatomicalSide.LEFT ? LEFT_HIP : RIGHT_HIP;
  const sh = landmarks[shIdx];
  const hp = landmarks[hpIdx];
  const lAnk = landmarks[LEFT_ANKLE];
  const rAnk = landmarks[RIGHT_ANKLE];

  if (!isLmValid(sh) || !isLmValid(hp)) {
    return {
      status: LungeStanceStatus.CANNOT_ASSESS,
      leadLeg,
      torsoInclinationDeg: null,
      ankleSplitRatio: null,
      cameraView: CameraView.UNKNOWN,
      reasons: ['Lead-side shoulder or hip landmark unavailable.'],
    };
  }

  const shPx: [number, number] = [sh.x * frameWidth, sh.y * frameHeight];
  const hpPx: [number, number] = [hp.x * frameWidth, hp.y * frameHeight];
  const torsoInclinationDeg = calculateTorsoInclinationAngle(hpPx, shPx);

  const reasons: string[] = [];
  if (torsoInclinationDeg > maxTorsoInclinationDeg) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) exceeds upright stationary lunge range.`,
    );
  }

  let ankleSplitRatio: number | null = null;
  if (isLmValid(lAnk) && isLmValid(rAnk)) {
    const dx = Math.abs(lAnk.x - rAnk.x) * frameWidth;
    const torsoLen = Math.max(1, Math.hypot(shPx[0] - hpPx[0], shPx[1] - hpPx[1]));
    ankleSplitRatio = Math.round((dx / torsoLen) * 1000) / 1000;
    if (ankleSplitRatio < minAnkleSplitRatio) {
      reasons.push(
        `Ankle split ratio (${ankleSplitRatio}) too narrow for stationary split-stance lunge.`,
      );
    }
  }

  return {
    status:
      reasons.length === 0
        ? LungeStanceStatus.ELIGIBLE
        : LungeStanceStatus.UNSUPPORTED_VARIATION,
    leadLeg,
    torsoInclinationDeg,
    ankleSplitRatio,
    cameraView: CameraView.SIDE,
    reasons,
  };
}

export class LungeExerciseTracker
  implements ExerciseTracker<LungeStage, LungeMeasurements>
{
  public readonly exerciseId = ExerciseId.LUNGE;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private _leadLeg: AnatomicalSide;
  private readonly machine: LungeStateMachine;
  private readonly maxTorsoInclinationDeg: number;
  private readonly minAnkleSplitRatio: number;
  private lastOutput: LungeExerciseOutput;

  constructor(options: LungeExerciseTrackerOptions = {}) {
    this._leadLeg =
      options.leadLeg ?? options.selectedSide ?? DEFAULT_LUNGE_LEAD_LEG;
    this.machine = new LungeStateMachine(options.stageConfig);
    this.maxTorsoInclinationDeg = options.maxTorsoInclinationDeg ?? 55;
    this.minAnkleSplitRatio = options.minAnkleSplitRatio ?? 0.12;
    this.lastOutput = this.createEmptyOutput(0, false);
  }

  public get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  public getSelectedSide(): AnatomicalSide {
    return this._leadLeg;
  }

  public setSelectedSide(side: AnatomicalSide): boolean {
    if (side === this._leadLeg) return false;
    this._leadLeg = side;
    this.machine.abortInProgress();
    return true;
  }

  public update(input: ExerciseFrameInput): LungeExerciseOutput {
    if (
      input.isTracking === false ||
      !input.landmarks ||
      input.landmarks.length === 0
    ) {
      return this.handleTrackingLoss(input.timestampSec);
    }

    const kneeKey: JointKey =
      this._leadLeg === AnatomicalSide.LEFT ? 'L-Knee' : 'R-Knee';
    const hipKey: JointKey =
      this._leadLeg === AnatomicalSide.LEFT ? 'L-Hip' : 'R-Hip';

    const kneeSample = input.jointAngles.find((m) => m.key === kneeKey);
    const hipSample = input.jointAngles.find((m) => m.key === hipKey);
    const leadKneeAngle =
      kneeSample && kneeSample.reliability.isReliable
        ? kneeSample.smoothedAngle
        : null;
    const leadHipAngle =
      hipSample && hipSample.reliability.isReliable
        ? hipSample.smoothedAngle
        : null;

    const stanceEval = evaluateLungeStance(
      input.landmarks,
      input.frameDimensions?.width ?? null,
      input.frameDimensions?.height ?? null,
      this._leadLeg,
      this.maxTorsoInclinationDeg,
      this.minAnkleSplitRatio,
    );

    const isEligible = stanceEval.status === LungeStanceStatus.ELIGIBLE;
    const cycle = this.machine.update(leadKneeAngle, input.timestampSec, isEligible);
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
      exerciseId: ExerciseId.LUNGE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: cycle.stage,
        previousStage: cycle.previousStage,
        stageChanged: cycle.stageChanged,
        source: this._leadLeg === AnatomicalSide.LEFT ? 'left' : 'right',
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
          isEligible && leadKneeAngle !== null
            ? TrackingReliabilityLevel.RELIABLE
            : TrackingReliabilityLevel.UNRELIABLE,
        isReliableForStaging: isEligible && leadKneeAngle !== null,
        isTrackingLost: false,
        cameraView: stanceEval.cameraView,
        isSupportedView: stanceEval.cameraView === CameraView.SIDE,
        activeSide: this._leadLeg === AnatomicalSide.LEFT ? 'left' : 'right',
        reasons: stanceEval.reasons,
      },
      measurements: {
        leadLeg: this._leadLeg,
        leadKneeAngle,
        leadHipAngle,
        kneeVelocityDegPerSec: cycle.kneeVelocityDegPerSec,
        stanceEvaluation: stanceEval,
      },
      measurementAvailability: availability,
      feedback: [],
      diagnostics: {
        exerciseId: ExerciseId.LUNGE,
        timestampSec: input.timestampSec,
        hasPoseLandmarks: true,
        hasValidFrameDimensions: Boolean(input.frameDimensions),
        reliableJointKeys: reliableKeys,
        unreliableJointKeys: unreliableKeys,
        activeSource: this._leadLeg === AnatomicalSide.LEFT ? 'left' : 'right',
        cameraView: stanceEval.cameraView,
        notes: [
          'Experimental stationary split-stance lunge tracker; lead-leg selection is explicit.',
        ],
      },
    };
    return this.lastOutput;
  }

  public handleTrackingLoss(timestampSec?: number): LungeExerciseOutput {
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

  public getSnapshot(): LungeExerciseOutput {
    return this.lastOutput;
  }

  private createEmptyOutput(
    ts: number,
    isTrackingLost: boolean,
  ): LungeExerciseOutput {
    const prevReps = this.lastOutput?.repetition.reps ?? 0;
    return {
      exerciseId: ExerciseId.LUNGE,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: LungeStage.UNKNOWN,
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
        activeSide: this._leadLeg === AnatomicalSide.LEFT ? 'left' : 'right',
        reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
      },
      measurements: {
        leadLeg: this._leadLeg,
        leadKneeAngle: null,
        leadHipAngle: null,
        kneeVelocityDegPerSec: 0,
        stanceEvaluation: {
          status: LungeStanceStatus.CANNOT_ASSESS,
          leadLeg: this._leadLeg,
          torsoInclinationDeg: null,
          ankleSplitRatio: null,
          cameraView: CameraView.UNKNOWN,
          reasons: [isTrackingLost ? 'Tracking lost' : 'Not initialized'],
        },
      },
      measurementAvailability: {},
      feedback: [],
      diagnostics: {
        exerciseId: ExerciseId.LUNGE,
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
