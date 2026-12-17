/**
 * Glute Bridge Movement-Stage Detector & Strict Repetition Counter (STEP 6.3.1, Task 3).
 *
 * Ordered movement cycle:
 *   LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED
 *
 * Provisional engineering thresholds (configurable, not trainer-validated standards).
 */

export const GluteBridgeStage = {
  LOWERED: 'LOWERED',
  RISING: 'RISING',
  RAISED: 'RAISED',
  LOWERING: 'LOWERING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type GluteBridgeStage =
  (typeof GluteBridgeStage)[keyof typeof GluteBridgeStage];

export interface GluteBridgeStageConfig {
  loweredEnterDeg: number;
  loweredExitDeg: number;
  raisedEnterDeg: number;
  raisedExitDeg: number;
  minVelocityDegPerSec: number;
  minStateDurationSec: number;
  maxFrameGapSec: number;
}

export const DEFAULT_GLUTE_BRIDGE_STAGE_CONFIG: GluteBridgeStageConfig = {
  loweredEnterDeg: 132,
  loweredExitDeg: 140,
  raisedEnterDeg: 162,
  raisedExitDeg: 154,
  minVelocityDegPerSec: 10,
  minStateDurationSec: 0.08,
  maxFrameGapSec: 0.50,
};

export interface GluteBridgeCycleResult {
  stage: GluteBridgeStage;
  previousStage: GluteBridgeStage | null;
  stageChanged: boolean;
  hipVelocityDegPerSec: number;
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
}

type CyclePhase = 'IDLE' | 'ARMED_LOWERED' | 'RISING' | 'RAISED' | 'LOWERING';

export class GluteBridgeStateMachine {
  private readonly cfg: GluteBridgeStageConfig;
  private stage: GluteBridgeStage = GluteBridgeStage.UNKNOWN;
  private previousStage: GluteBridgeStage | null = null;
  private stageEnteredAtSec: number | null = null;
  private lastTimestampSec: number | null = null;
  private lastHipAngleDeg: number | null = null;
  private phase: CyclePhase = 'IDLE';
  private reps = 0;

  constructor(configOverride?: Partial<GluteBridgeStageConfig>) {
    this.cfg = {
      ...DEFAULT_GLUTE_BRIDGE_STAGE_CONFIG,
      ...(configOverride ?? {}),
    };
  }

  public update(
    hipAngleDeg: number | null,
    timestampSec: number,
    isPositionEligible: boolean,
  ): GluteBridgeCycleResult {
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
      !isPositionEligible ||
      hipAngleDeg === null ||
      !Number.isFinite(hipAngleDeg) ||
      gapExceeded
    ) {
      this.lastTimestampSec = timestampSec;
      this.lastHipAngleDeg = hipAngleDeg;
      this.abortInProgress();
      return this.snapshot(prev, 0, false);
    }

    const dt =
      this.lastTimestampSec !== null ? timestampSec - this.lastTimestampSec : 0;
    const velocity =
      dt > 0 && this.lastHipAngleDeg !== null
        ? (hipAngleDeg - this.lastHipAngleDeg) / dt
        : 0;

    this.lastTimestampSec = timestampSec;
    this.lastHipAngleDeg = hipAngleDeg;

    const heldDuration =
      this.stageEnteredAtSec !== null ? timestampSec - this.stageEnteredAtSec : 999;

    let nextStage: GluteBridgeStage = this.stage;

    if (this.stage === GluteBridgeStage.UNKNOWN) {
      if (hipAngleDeg <= this.cfg.loweredEnterDeg) {
        nextStage = GluteBridgeStage.LOWERED;
      } else if (hipAngleDeg >= this.cfg.raisedEnterDeg) {
        nextStage = GluteBridgeStage.RAISED;
      }
    } else if (this.stage === GluteBridgeStage.LOWERED) {
      if (
        hipAngleDeg >= this.cfg.loweredExitDeg &&
        velocity >= this.cfg.minVelocityDegPerSec &&
        heldDuration >= this.cfg.minStateDurationSec
      ) {
        nextStage = GluteBridgeStage.RISING;
      }
    } else if (this.stage === GluteBridgeStage.RISING) {
      if (hipAngleDeg >= this.cfg.raisedEnterDeg) {
        nextStage = GluteBridgeStage.RAISED;
      } else if (hipAngleDeg <= this.cfg.loweredEnterDeg) {
        // Reversed before reaching RAISED -> return to LOWERED without counting
        nextStage = GluteBridgeStage.LOWERED;
      }
    } else if (this.stage === GluteBridgeStage.RAISED) {
      if (
        hipAngleDeg <= this.cfg.raisedExitDeg &&
        velocity <= -this.cfg.minVelocityDegPerSec &&
        heldDuration >= this.cfg.minStateDurationSec
      ) {
        nextStage = GluteBridgeStage.LOWERING;
      }
    } else if (this.stage === GluteBridgeStage.LOWERING) {
      if (hipAngleDeg <= this.cfg.loweredEnterDeg) {
        nextStage = GluteBridgeStage.LOWERED;
      } else if (hipAngleDeg >= this.cfg.raisedEnterDeg) {
        nextStage = GluteBridgeStage.RAISED;
      }
    }

    if (nextStage !== this.stage) {
      this.previousStage = this.stage;
      this.stage = nextStage;
      this.stageEnteredAtSec = timestampSec;
    }

    // Strict cycle counter: LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED
    let repJustCompleted = false;
    if (this.stage === GluteBridgeStage.LOWERED) {
      if (this.phase === 'LOWERING') {
        this.reps += 1;
        repJustCompleted = true;
      }
      this.phase = 'ARMED_LOWERED';
    } else if (this.stage === GluteBridgeStage.RISING) {
      if (this.phase === 'ARMED_LOWERED') {
        this.phase = 'RISING';
      }
    } else if (this.stage === GluteBridgeStage.RAISED) {
      if (this.phase === 'RISING') {
        this.phase = 'RAISED';
      } else if (this.phase === 'LOWERING') {
        // Reversed back to RAISED -> stay RAISED
        this.phase = 'RAISED';
      }
      // Note: starting directly in RAISED keeps phase === 'IDLE' (does NOT arm!)
    } else if (this.stage === GluteBridgeStage.LOWERING) {
      if (this.phase === 'RAISED') {
        this.phase = 'LOWERING';
      }
    } else {
      this.phase = 'IDLE';
    }

    return this.snapshot(prev, velocity, repJustCompleted);
  }

  public abortInProgress(): void {
    this.previousStage = this.stage;
    this.stage = GluteBridgeStage.UNKNOWN;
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
    this.stage = GluteBridgeStage.UNKNOWN;
    this.stageEnteredAtSec = null;
    this.lastTimestampSec = null;
    this.lastHipAngleDeg = null;
    this.phase = 'IDLE';
  }

  private snapshot(
    prev: GluteBridgeStage,
    velocity: number,
    repJustCompleted: boolean,
  ): GluteBridgeCycleResult {
    return {
      stage: this.stage,
      previousStage: this.previousStage,
      stageChanged: prev !== this.stage,
      hipVelocityDegPerSec: Math.round(velocity * 100) / 100,
      reps: this.reps,
      isInProgress:
        this.phase === 'RISING' ||
        this.phase === 'RAISED' ||
        this.phase === 'LOWERING',
      isReady: this.phase === 'ARMED_LOWERED',
      repJustCompleted,
    };
  }
}
