/**
 * Stationary Split-Stance Lunge Stage Detector & Strict Repetition Counter
 * (STEP 6.3.1, Task 4).
 *
 * Ordered movement cycle:
 *   TOP -> DESCENDING -> BOTTOM -> ASCENDING -> TOP
 *
 * Provisional engineering thresholds (configurable, not trainer-validated standards).
 */

export const LungeStage = {
  TOP: 'TOP',
  DESCENDING: 'DESCENDING',
  BOTTOM: 'BOTTOM',
  ASCENDING: 'ASCENDING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type LungeStage = (typeof LungeStage)[keyof typeof LungeStage];

export const LungeStanceStatus = {
  ELIGIBLE: 'ELIGIBLE',
  UNSUPPORTED_VARIATION: 'UNSUPPORTED_VARIATION',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type LungeStanceStatus =
  (typeof LungeStanceStatus)[keyof typeof LungeStanceStatus];

export interface LungeStageConfig {
  topEnterDeg: number;
  topExitDeg: number;
  bottomEnterDeg: number;
  bottomExitDeg: number;
  minVelocityDegPerSec: number;
  minStateDurationSec: number;
  maxFrameGapSec: number;
}

export const DEFAULT_LUNGE_STAGE_CONFIG: LungeStageConfig = {
  topEnterDeg: 158,
  topExitDeg: 148,
  bottomEnterDeg: 105,
  bottomExitDeg: 115,
  minVelocityDegPerSec: 10,
  minStateDurationSec: 0.08,
  maxFrameGapSec: 0.50,
};

export interface LungeCycleResult {
  stage: LungeStage;
  previousStage: LungeStage | null;
  stageChanged: boolean;
  kneeVelocityDegPerSec: number;
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
}

type LungePhase = 'IDLE' | 'ARMED_TOP' | 'DESCENDING' | 'BOTTOM' | 'ASCENDING';

export class LungeStateMachine {
  private readonly cfg: LungeStageConfig;
  private stage: LungeStage = LungeStage.UNKNOWN;
  private previousStage: LungeStage | null = null;
  private stageEnteredAtSec: number | null = null;
  private lastTimestampSec: number | null = null;
  private lastKneeAngleDeg: number | null = null;
  private phase: LungePhase = 'IDLE';
  private reps = 0;

  constructor(configOverride?: Partial<LungeStageConfig>) {
    this.cfg = {
      ...DEFAULT_LUNGE_STAGE_CONFIG,
      ...(configOverride ?? {}),
    };
  }

  public update(
    leadKneeAngleDeg: number | null,
    timestampSec: number,
    isStanceEligible: boolean,
  ): LungeCycleResult {
    const prev = this.stage;
    if (!Number.isFinite(timestampSec) || timestampSec < 0) {
      return this.snapshot(prev, 0, false);
    }
    if (this.lastTimestampSec !== null && timestampSec <= this.lastTimestampSec) {
      return this.snapshot(prev, 0, false);
    }

    const gapExceeded =
      this.lastTimestampSec !== null &&
      timestampSec - this.lastTimestampSec > this.cfg.maxFrameGapSec;

    if (
      !isStanceEligible ||
      leadKneeAngleDeg === null ||
      !Number.isFinite(leadKneeAngleDeg) ||
      gapExceeded
    ) {
      this.lastTimestampSec = timestampSec;
      this.lastKneeAngleDeg = leadKneeAngleDeg;
      this.abortInProgress();
      return this.snapshot(prev, 0, false);
    }

    const dt =
      this.lastTimestampSec !== null ? timestampSec - this.lastTimestampSec : 0;
    const velocity =
      dt > 0 && this.lastKneeAngleDeg !== null
        ? (leadKneeAngleDeg - this.lastKneeAngleDeg) / dt
        : 0;

    this.lastTimestampSec = timestampSec;
    this.lastKneeAngleDeg = leadKneeAngleDeg;

    const heldDuration =
      this.stageEnteredAtSec !== null ? timestampSec - this.stageEnteredAtSec : 999;

    let nextStage: LungeStage = this.stage;

    if (this.stage === LungeStage.UNKNOWN) {
      if (leadKneeAngleDeg >= this.cfg.topEnterDeg) {
        nextStage = LungeStage.TOP;
      } else if (leadKneeAngleDeg <= this.cfg.bottomEnterDeg) {
        nextStage = LungeStage.BOTTOM;
      }
    } else if (this.stage === LungeStage.TOP) {
      if (
        leadKneeAngleDeg <= this.cfg.topExitDeg &&
        velocity <= -this.cfg.minVelocityDegPerSec &&
        heldDuration >= this.cfg.minStateDurationSec
      ) {
        nextStage = LungeStage.DESCENDING;
      }
    } else if (this.stage === LungeStage.DESCENDING) {
      if (leadKneeAngleDeg <= this.cfg.bottomEnterDeg) {
        nextStage = LungeStage.BOTTOM;
      } else if (leadKneeAngleDeg >= this.cfg.topEnterDeg) {
        nextStage = LungeStage.TOP;
      }
    } else if (this.stage === LungeStage.BOTTOM) {
      if (
        leadKneeAngleDeg >= this.cfg.bottomExitDeg &&
        velocity >= this.cfg.minVelocityDegPerSec &&
        heldDuration >= this.cfg.minStateDurationSec
      ) {
        nextStage = LungeStage.ASCENDING;
      }
    } else if (this.stage === LungeStage.ASCENDING) {
      if (leadKneeAngleDeg >= this.cfg.topEnterDeg) {
        nextStage = LungeStage.TOP;
      } else if (leadKneeAngleDeg <= this.cfg.bottomEnterDeg) {
        nextStage = LungeStage.BOTTOM;
      }
    }

    if (nextStage !== this.stage) {
      this.previousStage = this.stage;
      this.stage = nextStage;
      this.stageEnteredAtSec = timestampSec;
    }

    let repJustCompleted = false;
    if (this.stage === LungeStage.TOP) {
      if (this.phase === 'ASCENDING') {
        this.reps += 1;
        repJustCompleted = true;
      }
      this.phase = 'ARMED_TOP';
    } else if (this.stage === LungeStage.DESCENDING) {
      if (this.phase === 'ARMED_TOP') {
        this.phase = 'DESCENDING';
      }
    } else if (this.stage === LungeStage.BOTTOM) {
      if (this.phase === 'DESCENDING' || this.phase === 'ASCENDING') {
        this.phase = 'BOTTOM';
      }
    } else if (this.stage === LungeStage.ASCENDING) {
      if (this.phase === 'BOTTOM') {
        this.phase = 'ASCENDING';
      }
    } else {
      this.phase = 'IDLE';
    }

    return this.snapshot(prev, velocity, repJustCompleted);
  }

  public abortInProgress(): void {
    this.previousStage = this.stage;
    this.stage = LungeStage.UNKNOWN;
    this.stageEnteredAtSec = null;
    this.phase = 'IDLE';
  }

  public resetReps(): void {
    this.reps = 0;
    this.abortInProgress();
  }

  public resetSession(): void {
    this.reps = 0;
    this.previousStage = null;
    this.stage = LungeStage.UNKNOWN;
    this.stageEnteredAtSec = null;
    this.lastTimestampSec = null;
    this.lastKneeAngleDeg = null;
    this.phase = 'IDLE';
  }

  private snapshot(
    prev: LungeStage,
    velocity: number,
    repJustCompleted: boolean,
  ): LungeCycleResult {
    return {
      stage: this.stage,
      previousStage: this.previousStage,
      stageChanged: prev !== this.stage,
      kneeVelocityDegPerSec: Math.round(velocity * 100) / 100,
      reps: this.reps,
      isInProgress:
        this.phase === 'DESCENDING' ||
        this.phase === 'BOTTOM' ||
        this.phase === 'ASCENDING',
      isReady: this.phase === 'ARMED_TOP',
      repJustCompleted,
    };
  }
}
