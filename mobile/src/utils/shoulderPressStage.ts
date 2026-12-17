/**
 * Standing Dumbbell Shoulder Press Stage Detector & Strict Repetition Counter
 * (STEP 6.3.2, Exercise 1).
 *
 * Ordered movement cycle:
 *   LOWERED -> PRESSING -> EXTENDED -> LOWERING -> LOWERED
 *
 * Provisional engineering thresholds (configurable, not trainer-validated standards).
 */

export const ShoulderPressStage = {
  LOWERED: 'LOWERED',
  PRESSING: 'PRESSING',
  EXTENDED: 'EXTENDED',
  LOWERING: 'LOWERING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type ShoulderPressStage =
  (typeof ShoulderPressStage)[keyof typeof ShoulderPressStage];

export interface ShoulderPressStageConfig {
  loweredEnterElbowDeg: number;
  loweredExitElbowDeg: number;
  loweredEnterWristRatio: number;
  loweredExitWristRatio: number;
  extendedEnterElbowDeg: number;
  extendedExitElbowDeg: number;
  extendedEnterWristRatio: number;
  extendedExitWristRatio: number;
  extendedMinUpperArmDeg: number;
  minWristVelocityPerSec: number;
  minStateDurationSec: number;
  maxFrameGapSec: number;
}

export const DEFAULT_SHOULDER_PRESS_STAGE_CONFIG: ShoulderPressStageConfig = {
  loweredEnterElbowDeg: 115,
  loweredExitElbowDeg: 122,
  loweredEnterWristRatio: 0.35,
  loweredExitWristRatio: 0.40,
  extendedEnterElbowDeg: 150,
  extendedExitElbowDeg: 142,
  extendedEnterWristRatio: 0.55,
  extendedExitWristRatio: 0.48,
  extendedMinUpperArmDeg: 135,
  minWristVelocityPerSec: 0.15,
  minStateDurationSec: 0.08,
  maxFrameGapSec: 0.50,
};

export interface ShoulderPressCycleResult {
  stage: ShoulderPressStage;
  previousStage: ShoulderPressStage | null;
  stageChanged: boolean;
  wristVelocityPerSec: number;
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
}

type ShoulderPressPhase =
  | 'IDLE'
  | 'ARMED_LOWERED'
  | 'PRESSING'
  | 'EXTENDED'
  | 'LOWERING';

export class ShoulderPressStateMachine {
  private readonly cfg: ShoulderPressStageConfig;
  private stage: ShoulderPressStage = ShoulderPressStage.UNKNOWN;
  private phase: ShoulderPressPhase = 'IDLE';
  private reps = 0;
  private lastWristRatio: number | null = null;
  private lastTimestampSec: number | null = null;
  private stageEnteredAtSec: number | null = null;

  constructor(config: Partial<ShoulderPressStageConfig> = {}) {
    this.cfg = { ...DEFAULT_SHOULDER_PRESS_STAGE_CONFIG, ...config };
  }

  public getConfig(): ShoulderPressStageConfig {
    return { ...this.cfg };
  }

  public getReps(): number {
    return this.reps;
  }

  public getStage(): ShoulderPressStage {
    return this.stage;
  }

  public isInProgress(): boolean {
    return (
      this.phase === 'PRESSING' ||
      this.phase === 'EXTENDED' ||
      this.phase === 'LOWERING'
    );
  }

  public abortInProgress(): void {
    this.stage = ShoulderPressStage.UNKNOWN;
    this.phase = 'IDLE';
    this.lastWristRatio = null;
    this.lastTimestampSec = null;
    this.stageEnteredAtSec = null;
  }

  public resetReps(): void {
    this.reps = 0;
    this.abortInProgress();
  }

  public update(
    elbowAngleDeg: number | null,
    upperArmElevationDeg: number | null,
    wristRelativeHeightRatio: number | null,
    timestampSec: number,
  ): ShoulderPressCycleResult {
    const prevStage = this.stage;

    if (
      elbowAngleDeg === null ||
      upperArmElevationDeg === null ||
      wristRelativeHeightRatio === null ||
      !Number.isFinite(elbowAngleDeg) ||
      !Number.isFinite(upperArmElevationDeg) ||
      !Number.isFinite(wristRelativeHeightRatio) ||
      !Number.isFinite(timestampSec)
    ) {
      this.abortInProgress();
      return {
        stage: this.stage,
        previousStage: prevStage,
        stageChanged: prevStage !== this.stage,
        wristVelocityPerSec: 0,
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
          wristVelocityPerSec: 0,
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

    let wristVelocity = 0;
    if (this.lastWristRatio !== null && this.lastTimestampSec !== null) {
      const dt = timestampSec - this.lastTimestampSec;
      if (dt > 0) {
        wristVelocity = (wristRelativeHeightRatio - this.lastWristRatio) / dt;
      }
    }

    this.lastWristRatio = wristRelativeHeightRatio;
    this.lastTimestampSec = timestampSec;

    const canTransition =
      this.stageEnteredAtSec === null ||
      timestampSec - this.stageEnteredAtSec >= this.cfg.minStateDurationSec;

    const isLowered =
      elbowAngleDeg <= this.cfg.loweredEnterElbowDeg &&
      wristRelativeHeightRatio <= this.cfg.loweredEnterWristRatio;
    const isExtended =
      elbowAngleDeg >= this.cfg.extendedEnterElbowDeg &&
      wristRelativeHeightRatio >= this.cfg.extendedEnterWristRatio &&
      upperArmElevationDeg >= this.cfg.extendedMinUpperArmDeg;

    let repJustCompleted = false;

    const setStage = (
      next: ShoulderPressStage,
      nextPhase: ShoulderPressPhase,
    ) => {
      this.stage = next;
      this.phase = nextPhase;
      this.stageEnteredAtSec = timestampSec;
    };

    switch (this.phase) {
      case 'IDLE': {
        // Must establish a reliable racked LOWERED starting posture before arming.
        // Static overhead EXTENDED posture stays unarmed and never counts a rep.
        if (isLowered) {
          setStage(ShoulderPressStage.LOWERED, 'ARMED_LOWERED');
        } else if (isExtended) {
          this.stage = ShoulderPressStage.EXTENDED;
        } else {
          this.stage = ShoulderPressStage.UNKNOWN;
        }
        break;
      }

      case 'ARMED_LOWERED': {
        if (
          canTransition &&
          (elbowAngleDeg >= this.cfg.loweredExitElbowDeg ||
            wristRelativeHeightRatio >= this.cfg.loweredExitWristRatio) &&
          (wristVelocity >= this.cfg.minWristVelocityPerSec ||
            wristRelativeHeightRatio >= this.cfg.loweredExitWristRatio + 0.06)
        ) {
          setStage(ShoulderPressStage.PRESSING, 'PRESSING');
        }
        break;
      }

      case 'PRESSING': {
        if (canTransition && isExtended) {
          setStage(ShoulderPressStage.EXTENDED, 'EXTENDED');
        } else if (canTransition && isLowered) {
          // Incomplete partial press returned to LOWERED without reaching EXTENDED
          setStage(ShoulderPressStage.LOWERED, 'ARMED_LOWERED');
        }
        break;
      }

      case 'EXTENDED': {
        if (
          canTransition &&
          (elbowAngleDeg <= this.cfg.extendedExitElbowDeg ||
            wristRelativeHeightRatio <= this.cfg.extendedExitWristRatio) &&
          (wristVelocity <= -this.cfg.minWristVelocityPerSec ||
            wristRelativeHeightRatio <= this.cfg.extendedExitWristRatio - 0.06)
        ) {
          setStage(ShoulderPressStage.LOWERING, 'LOWERING');
        }
        break;
      }

      case 'LOWERING': {
        if (canTransition && isLowered) {
          this.reps += 1;
          repJustCompleted = true;
          setStage(ShoulderPressStage.LOWERED, 'ARMED_LOWERED');
        } else if (canTransition && isExtended) {
          // Pressed back up before completing descent; remain EXTENDED without counting
          setStage(ShoulderPressStage.EXTENDED, 'EXTENDED');
        }
        break;
      }
    }

    return {
      stage: this.stage,
      previousStage: prevStage,
      stageChanged: prevStage !== this.stage,
      wristVelocityPerSec: Math.round(wristVelocity * 1000) / 1000,
      reps: this.reps,
      isInProgress: this.isInProgress(),
      isReady: this.phase !== 'IDLE',
      repJustCompleted,
    };
  }
}
