/**
 * Standard Jumping Jack Stage Detector & Strict Repetition Counter
 * (STEP 6.3.1c, Task 3).
 *
 * Ordered movement cycle:
 *   CLOSED -> OPENING -> OPEN -> CLOSING -> CLOSED
 *
 * Strictly requires coordinated bilateral arm AND leg movement:
 * - Arm-only movement never reaches OPEN and never counts a repetition.
 * - Leg-only movement never reaches OPEN and never counts a repetition.
 * - Static OPEN posture remains unarmed and never counts a repetition.
 * - All thresholds are provisional engineering defaults, not trainer-validated standards.
 */

export const JumpingJackStage = {
  CLOSED: 'CLOSED',
  OPENING: 'OPENING',
  OPEN: 'OPEN',
  CLOSING: 'CLOSING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type JumpingJackStage =
  (typeof JumpingJackStage)[keyof typeof JumpingJackStage];

export interface JumpingJackStageConfig {
  armClosedEnterDeg: number;
  armClosedExitDeg: number;
  armOpenEnterDeg: number;
  armOpenExitDeg: number;
  stanceClosedEnterRatio: number;
  stanceClosedExitRatio: number;
  stanceOpenEnterRatio: number;
  stanceOpenExitRatio: number;
  minArmVelocityDegPerSec: number;
  minStanceVelocityRatioPerSec: number;
  minStateDurationSec: number;
  maxFrameGapSec: number;
}

export const DEFAULT_JUMPING_JACK_STAGE_CONFIG: JumpingJackStageConfig = {
  armClosedEnterDeg: 45,
  armClosedExitDeg: 60,
  armOpenEnterDeg: 130,
  armOpenExitDeg: 115,
  stanceClosedEnterRatio: 0.90,
  stanceClosedExitRatio: 1.05,
  stanceOpenEnterRatio: 1.35,
  stanceOpenExitRatio: 1.18,
  minArmVelocityDegPerSec: 20,
  minStanceVelocityRatioPerSec: 0.15,
  minStateDurationSec: 0.06,
  maxFrameGapSec: 0.50,
};

export interface JumpingJackCycleResult {
  stage: JumpingJackStage;
  previousStage: JumpingJackStage | null;
  stageChanged: boolean;
  armVelocityDegPerSec: number;
  stanceVelocityPerSec: number;
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
}

type JumpingJackPhase = 'IDLE' | 'ARMED_CLOSED' | 'OPENING' | 'OPEN' | 'CLOSING';

export class JumpingJackStateMachine {
  private readonly cfg: JumpingJackStageConfig;
  private stage: JumpingJackStage = JumpingJackStage.UNKNOWN;
  private phase: JumpingJackPhase = 'IDLE';
  private reps = 0;
  private lastMeanArmDeg: number | null = null;
  private lastStanceRatio: number | null = null;
  private lastTimestampSec: number | null = null;
  private stageEnteredAtSec: number | null = null;

  constructor(config: Partial<JumpingJackStageConfig> = {}) {
    this.cfg = { ...DEFAULT_JUMPING_JACK_STAGE_CONFIG, ...config };
  }

  public getConfig(): JumpingJackStageConfig {
    return { ...this.cfg };
  }

  public getReps(): number {
    return this.reps;
  }

  public getStage(): JumpingJackStage {
    return this.stage;
  }

  public isInProgress(): boolean {
    return (
      this.phase === 'OPENING' ||
      this.phase === 'OPEN' ||
      this.phase === 'CLOSING'
    );
  }

  public abortInProgress(): void {
    this.stage = JumpingJackStage.UNKNOWN;
    this.phase = 'IDLE';
    this.lastMeanArmDeg = null;
    this.lastStanceRatio = null;
    this.lastTimestampSec = null;
    this.stageEnteredAtSec = null;
  }

  public resetReps(): void {
    this.reps = 0;
    this.abortInProgress();
  }

  public update(
    leftArmDeg: number | null,
    rightArmDeg: number | null,
    stanceWidthRatio: number | null,
    timestampSec: number,
  ): JumpingJackCycleResult {
    const prevStage = this.stage;

    if (
      leftArmDeg === null ||
      rightArmDeg === null ||
      stanceWidthRatio === null ||
      !Number.isFinite(leftArmDeg) ||
      !Number.isFinite(rightArmDeg) ||
      !Number.isFinite(stanceWidthRatio) ||
      !Number.isFinite(timestampSec)
    ) {
      this.abortInProgress();
      return {
        stage: this.stage,
        previousStage: prevStage,
        stageChanged: prevStage !== this.stage,
        armVelocityDegPerSec: 0,
        stanceVelocityPerSec: 0,
        reps: this.reps,
        isInProgress: false,
        isReady: false,
        repJustCompleted: false,
      };
    }

    if (this.lastTimestampSec !== null) {
      const dt = timestampSec - this.lastTimestampSec;
      if (dt <= 0) {
        return {
          stage: this.stage,
          previousStage: prevStage,
          stageChanged: false,
          armVelocityDegPerSec: 0,
          stanceVelocityPerSec: 0,
          reps: this.reps,
          isInProgress: this.isInProgress(),
          isReady: this.phase !== 'IDLE',
          repJustCompleted: false,
        };
      }
      if (dt > this.cfg.maxFrameGapSec) {
        this.abortInProgress();
      }
    }

    const minArmDeg = Math.min(leftArmDeg, rightArmDeg);
    const maxArmDeg = Math.max(leftArmDeg, rightArmDeg);
    const meanArmDeg = (leftArmDeg + rightArmDeg) / 2;

    let armVelocity = 0;
    let stanceVelocity = 0;
    if (
      this.lastMeanArmDeg !== null &&
      this.lastStanceRatio !== null &&
      this.lastTimestampSec !== null
    ) {
      const dt = timestampSec - this.lastTimestampSec;
      if (dt > 0) {
        armVelocity = (meanArmDeg - this.lastMeanArmDeg) / dt;
        stanceVelocity = (stanceWidthRatio - this.lastStanceRatio) / dt;
      }
    }

    this.lastMeanArmDeg = meanArmDeg;
    this.lastStanceRatio = stanceWidthRatio;
    this.lastTimestampSec = timestampSec;

    const canTransition =
      this.stageEnteredAtSec === null ||
      timestampSec - this.stageEnteredAtSec >= this.cfg.minStateDurationSec;

    const isClosed =
      maxArmDeg <= this.cfg.armClosedEnterDeg &&
      stanceWidthRatio <= this.cfg.stanceClosedEnterRatio;
    const isOpen =
      minArmDeg >= this.cfg.armOpenEnterDeg &&
      stanceWidthRatio >= this.cfg.stanceOpenEnterRatio;

    let repJustCompleted = false;

    const setStage = (next: JumpingJackStage, nextPhase: JumpingJackPhase) => {
      this.stage = next;
      this.phase = nextPhase;
      this.stageEnteredAtSec = timestampSec;
    };

    switch (this.phase) {
      case 'IDLE': {
        // Must establish a reliable CLOSED starting posture before arming.
        // Static OPEN posture stays unarmed and never counts a rep.
        if (isClosed) {
          setStage(JumpingJackStage.CLOSED, 'ARMED_CLOSED');
        } else if (isOpen) {
          this.stage = JumpingJackStage.OPEN;
        } else {
          this.stage = JumpingJackStage.UNKNOWN;
        }
        break;
      }

      case 'ARMED_CLOSED': {
        // Require BOTH arms rising and stance widening to enter OPENING
        // (rejects arm-only or leg-only movements conservatively).
        const armsOpening =
          minArmDeg >= this.cfg.armClosedExitDeg &&
          (armVelocity >= this.cfg.minArmVelocityDegPerSec ||
            minArmDeg >= this.cfg.armClosedExitDeg + 15);
        const legsOpening =
          stanceWidthRatio >= this.cfg.stanceClosedExitRatio &&
          (stanceVelocity >= this.cfg.minStanceVelocityRatioPerSec ||
            stanceWidthRatio >= this.cfg.stanceClosedExitRatio + 0.08);
        if (canTransition && armsOpening && legsOpening) {
          setStage(JumpingJackStage.OPENING, 'OPENING');
        }
        break;
      }

      case 'OPENING': {
        if (canTransition && isOpen) {
          setStage(JumpingJackStage.OPEN, 'OPEN');
        } else if (canTransition && isClosed) {
          // Aborted opening before reaching full coordinated OPEN
          setStage(JumpingJackStage.CLOSED, 'ARMED_CLOSED');
        }
        break;
      }

      case 'OPEN': {
        // Require BOTH arms lowering and stance narrowing to enter CLOSING
        const armsClosing =
          maxArmDeg <= this.cfg.armOpenExitDeg &&
          (armVelocity <= -this.cfg.minArmVelocityDegPerSec ||
            maxArmDeg <= this.cfg.armOpenExitDeg - 15);
        const legsClosing =
          stanceWidthRatio <= this.cfg.stanceOpenExitRatio &&
          (stanceVelocity <= -this.cfg.minStanceVelocityRatioPerSec ||
            stanceWidthRatio <= this.cfg.stanceOpenExitRatio - 0.08);
        if (canTransition && armsClosing && legsClosing) {
          setStage(JumpingJackStage.CLOSING, 'CLOSING');
        }
        break;
      }

      case 'CLOSING': {
        if (canTransition && isClosed) {
          this.reps += 1;
          repJustCompleted = true;
          setStage(JumpingJackStage.CLOSED, 'ARMED_CLOSED');
        } else if (canTransition && isOpen) {
          // Re-opened before completing close; stay OPEN without counting
          setStage(JumpingJackStage.OPEN, 'OPEN');
        }
        break;
      }
    }

    return {
      stage: this.stage,
      previousStage: prevStage,
      stageChanged: prevStage !== this.stage,
      armVelocityDegPerSec: Math.round(armVelocity * 10) / 10,
      stanceVelocityPerSec: Math.round(stanceVelocity * 1000) / 1000,
      reps: this.reps,
      isInProgress: this.isInProgress(),
      isReady: this.phase !== 'IDLE',
      repJustCompleted,
    };
  }
}
