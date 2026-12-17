/**
 * Standing Dumbbell Lateral Raise Stage Detector & Strict Repetition Counter
 * (STEP 6.3.2, Exercise 2).
 *
 * Ordered movement cycle:
 *   LOWERED -> RAISING -> RAISED -> LOWERING -> LOWERED
 *
 * Consumes upper-arm elevation angle relative to torso (0 deg = resting at side,
 * 90 deg = raised horizontally to shoulder height).
 * All thresholds are provisional engineering defaults, not trainer-validated standards.
 */

export const LateralRaiseStage = {
  LOWERED: 'LOWERED',
  RAISING: 'RAISING',
  RAISED: 'RAISED',
  LOWERING: 'LOWERING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type LateralRaiseStage =
  (typeof LateralRaiseStage)[keyof typeof LateralRaiseStage];

export interface LateralRaiseStageConfig {
  loweredEnterDeg: number;
  loweredExitDeg: number;
  raisedEnterDeg: number;
  raisedExitDeg: number;
  minVelocityDegPerSec: number;
  minStateDurationSec: number;
  maxFrameGapSec: number;
}

export const DEFAULT_LATERAL_RAISE_STAGE_CONFIG: LateralRaiseStageConfig = {
  loweredEnterDeg: 28,
  loweredExitDeg: 36,
  raisedEnterDeg: 75,
  raisedExitDeg: 65,
  minVelocityDegPerSec: 15,
  minStateDurationSec: 0.08,
  maxFrameGapSec: 0.50,
};

export interface LateralRaiseCycleResult {
  stage: LateralRaiseStage;
  previousStage: LateralRaiseStage | null;
  stageChanged: boolean;
  armVelocityDegPerSec: number;
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
}

type LateralRaisePhase = 'IDLE' | 'ARMED_LOWERED' | 'RAISING' | 'RAISED' | 'LOWERING';

export class LateralRaiseStateMachine {
  private readonly cfg: LateralRaiseStageConfig;
  private stage: LateralRaiseStage = LateralRaiseStage.UNKNOWN;
  private phase: LateralRaisePhase = 'IDLE';
  private reps = 0;
  private lastElevationDeg: number | null = null;
  private lastTimestampSec: number | null = null;
  private stageEnteredAtSec: number | null = null;

  constructor(config: Partial<LateralRaiseStageConfig> = {}) {
    this.cfg = { ...DEFAULT_LATERAL_RAISE_STAGE_CONFIG, ...config };
  }

  public getConfig(): LateralRaiseStageConfig {
    return { ...this.cfg };
  }

  public getReps(): number {
    return this.reps;
  }

  public getStage(): LateralRaiseStage {
    return this.stage;
  }

  public isInProgress(): boolean {
    return (
      this.phase === 'RAISING' ||
      this.phase === 'RAISED' ||
      this.phase === 'LOWERING'
    );
  }

  public abortInProgress(): void {
    this.stage = LateralRaiseStage.UNKNOWN;
    this.phase = 'IDLE';
    this.lastElevationDeg = null;
    this.lastTimestampSec = null;
    this.stageEnteredAtSec = null;
  }

  public resetReps(): void {
    this.reps = 0;
    this.abortInProgress();
  }

  public update(
    upperArmElevationDeg: number | null,
    timestampSec: number,
  ): LateralRaiseCycleResult {
    const prevStage = this.stage;

    if (
      upperArmElevationDeg === null ||
      !Number.isFinite(upperArmElevationDeg) ||
      !Number.isFinite(timestampSec)
    ) {
      this.abortInProgress();
      return {
        stage: this.stage,
        previousStage: prevStage,
        stageChanged: prevStage !== this.stage,
        armVelocityDegPerSec: 0,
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

    let velocity = 0;
    if (this.lastElevationDeg !== null && this.lastTimestampSec !== null) {
      const dt = timestampSec - this.lastTimestampSec;
      if (dt > 0) {
        velocity = (upperArmElevationDeg - this.lastElevationDeg) / dt;
      }
    }

    this.lastElevationDeg = upperArmElevationDeg;
    this.lastTimestampSec = timestampSec;

    const canTransition =
      this.stageEnteredAtSec === null ||
      timestampSec - this.stageEnteredAtSec >= this.cfg.minStateDurationSec;

    let repJustCompleted = false;

    const setStage = (next: LateralRaiseStage, nextPhase: LateralRaisePhase) => {
      this.stage = next;
      this.phase = nextPhase;
      this.stageEnteredAtSec = timestampSec;
    };

    switch (this.phase) {
      case 'IDLE': {
        // Must establish a reliable LOWERED starting position before arming.
        // Static raised arms stay unarmed and never count a rep.
        if (upperArmElevationDeg <= this.cfg.loweredEnterDeg) {
          setStage(LateralRaiseStage.LOWERED, 'ARMED_LOWERED');
        } else if (upperArmElevationDeg >= this.cfg.raisedEnterDeg) {
          this.stage = LateralRaiseStage.RAISED;
        } else {
          this.stage = LateralRaiseStage.UNKNOWN;
        }
        break;
      }

      case 'ARMED_LOWERED': {
        if (
          canTransition &&
          upperArmElevationDeg >= this.cfg.loweredExitDeg &&
          (velocity >= this.cfg.minVelocityDegPerSec ||
            upperArmElevationDeg >= this.cfg.loweredExitDeg + 8)
        ) {
          setStage(LateralRaiseStage.RAISING, 'RAISING');
        }
        break;
      }

      case 'RAISING': {
        if (canTransition && upperArmElevationDeg >= this.cfg.raisedEnterDeg) {
          setStage(LateralRaiseStage.RAISED, 'RAISED');
        } else if (
          canTransition &&
          upperArmElevationDeg <= this.cfg.loweredEnterDeg
        ) {
          // Incomplete partial raise reversed before reaching RAISED
          setStage(LateralRaiseStage.LOWERED, 'ARMED_LOWERED');
        }
        break;
      }

      case 'RAISED': {
        if (
          canTransition &&
          upperArmElevationDeg <= this.cfg.raisedExitDeg &&
          (velocity <= -this.cfg.minVelocityDegPerSec ||
            upperArmElevationDeg <= this.cfg.raisedExitDeg - 8)
        ) {
          setStage(LateralRaiseStage.LOWERING, 'LOWERING');
        }
        break;
      }

      case 'LOWERING': {
        if (canTransition && upperArmElevationDeg <= this.cfg.loweredEnterDeg) {
          this.reps += 1;
          repJustCompleted = true;
          setStage(LateralRaiseStage.LOWERED, 'ARMED_LOWERED');
        } else if (
          canTransition &&
          upperArmElevationDeg >= this.cfg.raisedEnterDeg
        ) {
          // Re-raised before completing descent; remain RAISED without counting
          setStage(LateralRaiseStage.RAISED, 'RAISED');
        }
        break;
      }
    }

    return {
      stage: this.stage,
      previousStage: prevStage,
      stageChanged: prevStage !== this.stage,
      armVelocityDegPerSec: Math.round(velocity * 10) / 10,
      reps: this.reps,
      isInProgress: this.isInProgress(),
      isReady: this.phase !== 'IDLE',
      repJustCompleted,
    };
  }
}
