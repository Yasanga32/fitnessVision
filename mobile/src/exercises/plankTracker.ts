/**
 * Forearm Plank Hold-Duration Exercise Tracker (STEP 6.3.1, Task 2).
 *
 * Implements `ExerciseTracker<PlankStage, PlankMeasurements>` in `HOLD_DURATION`
 * mode:
 * - Stages: READY, HOLDING, INTERRUPTED, UNKNOWN.
 * - Accumulates hold duration strictly from monotonic timestamps (never frame counts).
 * - Never credits unobserved time across tracking gaps (`maxFrameGapSec = 0.50`).
 * - Pauses timing during unreliable measurements, invalid posture, tracking loss,
 *   camera switches, or pauses while preserving accumulated hold duration.
 * - Never treats seconds as repetitions (`repetition.reps === 0`).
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
  DEFAULT_PLANK_POSITION_CONFIG,
  PlankEligibilityStatus,
  evaluatePlankPosition,
  type PlankPositionConfig,
  type PlankPositionEvaluation,
} from '../utils/plankPosition.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const DEFAULT_PLANK_SIDE: AnatomicalSide = AnatomicalSide.LEFT;

export const PlankStage = {
  READY: 'READY',
  HOLDING: 'HOLDING',
  INTERRUPTED: 'INTERRUPTED',
  UNKNOWN: 'UNKNOWN',
} as const;

export type PlankStage = (typeof PlankStage)[keyof typeof PlankStage];

export interface PlankTrackerConfig {
  minEntryHoldSec: number;
  maxFrameGapSec: number;
  targetHoldDurationSec: number;
}

export const DEFAULT_PLANK_TRACKER_CONFIG: PlankTrackerConfig = {
  minEntryHoldSec: 0.30,
  maxFrameGapSec: 0.50,
  targetHoldDurationSec: 30,
};

export interface PlankMeasurements {
  selectedSide: AnatomicalSide;
  holdDurationSec: number;
  targetHoldDurationSec: number;
  isHolding: boolean;
  activeElbowAngle: number | null;
  torsoInclinationDeg: number | null;
  bodyInclinationDeg: number | null;
  positionEligibility: PlankPositionEvaluation;
  interruptionCount: number;
}

export type PlankExerciseOutput = ExerciseFrameOutput<
  PlankStage,
  PlankMeasurements
>;

export interface PlankExerciseTrackerOptions {
  selectedSide?: AnatomicalSide;
  trackerConfig?: Partial<PlankTrackerConfig>;
  positionConfig?: Partial<PlankPositionConfig>;
}

export function isPlankExerciseOutput(
  output: ExerciseFrameOutput<string, unknown> | null | undefined,
): output is PlankExerciseOutput {
  return (
    output !== null &&
    output !== undefined &&
    output.exerciseId === ExerciseId.PLANK &&
    typeof output.measurements === 'object' &&
    output.measurements !== null &&
    'holdDurationSec' in output.measurements &&
    'positionEligibility' in output.measurements
  );
}

export class PlankExerciseTracker
  implements ExerciseTracker<PlankStage, PlankMeasurements>
{
  public readonly exerciseId = ExerciseId.PLANK;
  private _lifecycleStatus: TrackerLifecycleStatus =
    TrackerLifecycleStatus.UNINITIALIZED;
  private _selectedSide: AnatomicalSide;
  private readonly cfg: PlankTrackerConfig;
  private readonly positionCfg: Partial<PlankPositionConfig>;

  private stage: PlankStage = PlankStage.UNKNOWN;
  private previousStage: PlankStage | null = null;
  private holdDurationSec = 0;
  private eligibleSinceSec: number | null = null;
  private lastEligibleTimestampSec: number | null = null;
  private lastTimestampSec: number | null = null;
  private interruptionCount = 0;
  private lastOutput: PlankExerciseOutput;

  constructor(options: PlankExerciseTrackerOptions = {}) {
    this._selectedSide = options.selectedSide ?? DEFAULT_PLANK_SIDE;
    this.cfg = {
      ...DEFAULT_PLANK_TRACKER_CONFIG,
      ...(options.trackerConfig ?? {}),
    };
    this.positionCfg = options.positionConfig ?? {};
    this.lastOutput = this.buildOutput(
      0,
      false,
      false,
      null,
      {
        status: PlankEligibilityStatus.CANNOT_ASSESS,
        selectedSide: this._selectedSide,
        torsoInclinationDeg: null,
        bodyInclinationDeg: null,
        elbowAngleDeg: null,
        cameraView: CameraView.UNKNOWN,
        reasons: ['Not initialized'],
      },
      {},
      [],
      [],
    );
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
    // Pause active hold without erasing accumulated hold duration
    this.eligibleSinceSec = null;
    this.lastEligibleTimestampSec = null;
    if (this.stage === PlankStage.HOLDING) {
      this.stage = PlankStage.INTERRUPTED;
    }
    return true;
  }

  public update(input: ExerciseFrameInput): PlankExerciseOutput {
    const ts = input.timestampSec;
    if (!Number.isFinite(ts) || ts < 0) {
      return this.lastOutput;
    }

    // Reject duplicate or out-of-order timestamps without crediting hold time
    if (this.lastTimestampSec !== null && ts <= this.lastTimestampSec) {
      return this.lastOutput;
    }

    const gapExceeded =
      this.lastTimestampSec !== null &&
      ts - this.lastTimestampSec > this.cfg.maxFrameGapSec;
    this.lastTimestampSec = ts;

    if (
      input.isTracking === false ||
      !input.landmarks ||
      input.landmarks.length === 0
    ) {
      return this.handleTrackingLoss(ts);
    }

    const elbowKey: JointKey =
      this._selectedSide === AnatomicalSide.LEFT ? 'L-Elb' : 'R-Elb';
    const elbowSample = input.jointAngles.find((m) => m.key === elbowKey);
    const activeElbowAngle =
      elbowSample && elbowSample.reliability.isReliable
        ? elbowSample.smoothedAngle
        : null;

    const posEval = evaluatePlankPosition(
      input.landmarks,
      input.frameDimensions?.width ?? null,
      input.frameDimensions?.height ?? null,
      this._selectedSide,
      activeElbowAngle,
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
    const prevStage = this.stage;

    if (gapExceeded) {
      // Never credit unobserved time across long frame gaps
      if (this.stage === PlankStage.HOLDING) {
        this.interruptionCount += 1;
      }
      this.eligibleSinceSec = null;
      this.lastEligibleTimestampSec = null;
    }

    if (posEval.status === PlankEligibilityStatus.ELIGIBLE) {
      if (this.eligibleSinceSec === null) {
        this.eligibleSinceSec = ts;
        this.lastEligibleTimestampSec = ts;
        this.stage = PlankStage.READY;
      } else {
        const dt =
          this.lastEligibleTimestampSec !== null
            ? ts - this.lastEligibleTimestampSec
            : 0;
        const heldFor = ts - this.eligibleSinceSec;
        if (heldFor >= this.cfg.minEntryHoldSec) {
          if (dt > 0 && dt <= this.cfg.maxFrameGapSec) {
            this.holdDurationSec =
              Math.round((this.holdDurationSec + dt) * 1000) / 1000;
          }
          this.stage = PlankStage.HOLDING;
        } else {
          this.stage = PlankStage.READY;
        }
        this.lastEligibleTimestampSec = ts;
      }
    } else {
      if (this.stage === PlankStage.HOLDING) {
        this.interruptionCount += 1;
      }
      this.eligibleSinceSec = null;
      this.lastEligibleTimestampSec = null;
      this.stage =
        this.holdDurationSec > 0 ? PlankStage.INTERRUPTED : PlankStage.UNKNOWN;
    }

    this.previousStage = prevStage;
    this.lastOutput = this.buildOutput(
      ts,
      true,
      Boolean(input.frameDimensions),
      activeElbowAngle,
      posEval,
      availability,
      reliableKeys,
      unreliableKeys,
    );
    return this.lastOutput;
  }

  public handleTrackingLoss(timestampSec?: number): PlankExerciseOutput {
    const ts = timestampSec ?? this.lastTimestampSec ?? 0;
    if (this.stage === PlankStage.HOLDING) {
      this.interruptionCount += 1;
    }
    this.eligibleSinceSec = null;
    this.lastEligibleTimestampSec = null;
    this.previousStage = this.stage;
    this.stage =
      this.holdDurationSec > 0 ? PlankStage.INTERRUPTED : PlankStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;

    this.lastOutput = this.buildOutput(
      ts,
      false,
      false,
      null,
      {
        status: PlankEligibilityStatus.CANNOT_ASSESS,
        selectedSide: this._selectedSide,
        torsoInclinationDeg: null,
        bodyInclinationDeg: null,
        elbowAngleDeg: null,
        cameraView: CameraView.UNKNOWN,
        reasons: ['Tracking lost'],
      },
      {},
      [],
      [],
    );
    return this.lastOutput;
  }

  public resetInProgressRep(): void {
    // Pause active hold while preserving accumulated holdDurationSec
    if (this.stage === PlankStage.HOLDING) {
      this.interruptionCount += 1;
    }
    this.eligibleSinceSec = null;
    this.lastEligibleTimestampSec = null;
    this.stage =
      this.holdDurationSec > 0 ? PlankStage.INTERRUPTED : PlankStage.UNKNOWN;
  }

  public resetReps(): void {
    this.holdDurationSec = 0;
    this.interruptionCount = 0;
    this.eligibleSinceSec = null;
    this.lastEligibleTimestampSec = null;
    this.stage = PlankStage.UNKNOWN;
    this.lastOutput = {
      ...this.lastOutput,
      repetition: {
        ...this.lastOutput.repetition,
        reps: 0,
        holdDurationSec: 0,
        isHolding: false,
        isInProgress: false,
      },
      measurements: {
        ...this.lastOutput.measurements,
        holdDurationSec: 0,
        isHolding: false,
        interruptionCount: 0,
      },
    };
  }

  public resetSession(): void {
    this.resetReps();
    this.previousStage = null;
    this.lastTimestampSec = null;
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
  }

  public getSnapshot(): PlankExerciseOutput {
    return this.lastOutput;
  }

  private buildOutput(
    ts: number,
    hasLandmarks: boolean,
    hasDims: boolean,
    activeElbowAngle: number | null,
    posEval: PlankPositionEvaluation,
    availability: Record<string, MeasurementAvailability>,
    reliableKeys: JointKey[],
    unreliableKeys: JointKey[],
  ): PlankExerciseOutput {
    const isHolding = this.stage === PlankStage.HOLDING;
    const isEligible = posEval.status === PlankEligibilityStatus.ELIGIBLE;
    const isTrackingLost =
      this._lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST;

    return {
      exerciseId: ExerciseId.PLANK,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: this.stage,
        previousStage: this.previousStage,
        stageChanged: this.previousStage !== this.stage,
        source: this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
      },
      repetition: {
        reps: 0,
        trackingMode: ExerciseTrackingMode.HOLD_DURATION,
        holdDurationSec: this.holdDurationSec,
        isHolding,
        isInProgress: isHolding,
        isReady: isEligible,
        repJustCompleted: false,
      },
      reliability: {
        level: isTrackingLost
          ? TrackingReliabilityLevel.LOST
          : isEligible
          ? TrackingReliabilityLevel.RELIABLE
          : TrackingReliabilityLevel.UNRELIABLE,
        isReliableForStaging: !isTrackingLost && isEligible,
        isTrackingLost,
        cameraView: posEval.cameraView,
        isSupportedView: posEval.cameraView === CameraView.SIDE,
        activeSide: this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
        reasons: posEval.reasons,
      },
      measurements: {
        selectedSide: this._selectedSide,
        holdDurationSec: this.holdDurationSec,
        targetHoldDurationSec: this.cfg.targetHoldDurationSec,
        isHolding,
        activeElbowAngle,
        torsoInclinationDeg: posEval.torsoInclinationDeg,
        bodyInclinationDeg: posEval.bodyInclinationDeg,
        positionEligibility: posEval,
        interruptionCount: this.interruptionCount,
      },
      measurementAvailability: availability,
      feedback: [],
      diagnostics: {
        exerciseId: ExerciseId.PLANK,
        timestampSec: ts,
        hasPoseLandmarks: hasLandmarks,
        hasValidFrameDimensions: hasDims,
        reliableJointKeys: reliableKeys,
        unreliableJointKeys: unreliableKeys,
        activeSource:
          this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right',
        cameraView: posEval.cameraView,
        notes: [
          'Experimental forearm plank hold-duration tracker; hold duration does not establish exercise safety or spinal alignment.',
        ],
      },
    };
  }
}

export { DEFAULT_PLANK_POSITION_CONFIG };
