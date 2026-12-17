/**
 * Standing Calf Raise Stage Detector & Strict Repetition Counter
 * (STEP 6.3.1c, Task 2).
 *
 * Ordered movement cycle:
 *   LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED
 *
 * Consumes normalized foot-relative heel elevation ratio (`heelLiftPx / footLengthPx`).
 * All thresholds are provisional engineering defaults, not trainer-validated standards.
 */

export const CalfRaiseStage = {
  LOWERED: 'LOWERED',
  RISING: 'RISING',
  RAISED: 'RAISED',
  LOWERING: 'LOWERING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type CalfRaiseStage =
  (typeof CalfRaiseStage)[keyof typeof CalfRaiseStage];

export interface CalfRaiseStageConfig {
  loweredEnterRatio: number;
  loweredExitRatio: number;
  raisedEnterRatio: number;
  raisedExitRatio: number;
  minVelocityRatioPerSec: number;
  minStateDurationSec: number;
  maxFrameGapSec: number;
}

export const DEFAULT_CALF_RAISE_STAGE_CONFIG: CalfRaiseStageConfig = {
  loweredEnterRatio: 0.10,
  loweredExitRatio: 0.15,
  raisedEnterRatio: 0.28,
  raisedExitRatio: 0.22,
  minVelocityRatioPerSec: 0.12,
  minStateDurationSec: 0.08,
  maxFrameGapSec: 0.50,
};

export interface CalfRaiseCycleResult {
  stage: CalfRaiseStage;
  previousStage: CalfRaiseStage | null;
  stageChanged: boolean;
  elevationVelocityPerSec: number;
  reps: number;
  isInProgress: boolean;
  isReady: boolean;
  repJustCompleted: boolean;
}

type CalfRaisePhase = 'IDLE' | 'ARMED_LOWERED' | 'RISING' | 'RAISED' | 'LOWERING';

export class CalfRaiseStateMachine {
  private readonly cfg: CalfRaiseStageConfig;
  private stage: CalfRaiseStage = CalfRaiseStage.UNKNOWN;
  private phase: CalfRaisePhase = 'IDLE';
  private reps = 0;
  private lastRatio: number | null = null;
  private lastTimestampSec: number | null = null;
  private stageEnteredAtSec: number | null = null;

  constructor(config: Partial<CalfRaiseStageConfig> = {}) {
    this.cfg = { ...DEFAULT_CALF_RAISE_STAGE_CONFIG, ...config };
  }

  public getConfig(): CalfRaiseStageConfig {
    return { ...this.cfg };
  }

  public getReps(): number {
    return this.reps;
  }

  public getStage(): CalfRaiseStage {
    return this.stage;
  }

  public isInProgress(): boolean {
    return (
      this.phase === 'RISING' ||
      this.phase === 'RAISED' ||
      this.phase === 'LOWERING'
    );
  }

  public abortInProgress(): void {
    this.stage = CalfRaiseStage.UNKNOWN;
    this.phase = 'IDLE';
    this.lastRatio = null;
    this.lastTimestampSec = null;
    this.stageEnteredAtSec = null;
  }

  public resetReps(): void {
    this.reps = 0;
    this.abortInProgress();
  }

  public update(
    heelElevationRatio: number | null,
    timestampSec: number,
  ): CalfRaiseCycleResult {
    const prevStage = this.stage;

    if (
      heelElevationRatio === null ||
      !Number.isFinite(heelElevationRatio) ||
      !Number.isFinite(timestampSec)
    ) {
      this.abortInProgress();
      return {
        stage: this.stage,
        previousStage: prevStage,
        stageChanged: prevStage !== this.stage,
        elevationVelocityPerSec: 0,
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
          elevationVelocityPerSec: 0,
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
    if (this.lastRatio !== null && this.lastTimestampSec !== null) {
      const dt = timestampSec - this.lastTimestampSec;
      if (dt > 0) {
        velocity = (heelElevationRatio - this.lastRatio) / dt;
      }
    }

    this.lastRatio = heelElevationRatio;
    this.lastTimestampSec = timestampSec;

    const canTransition =
      this.stageEnteredAtSec === null ||
      timestampSec - this.stageEnteredAtSec >= this.cfg.minStateDurationSec;

    let repJustCompleted = false;

    const setStage = (next: CalfRaiseStage, nextPhase: CalfRaisePhase) => {
      this.stage = next;
      this.phase = nextPhase;
      this.stageEnteredAtSec = timestampSec;
    };

    switch (this.phase) {
      case 'IDLE': {
        // Must establish a reliable LOWERED starting position before arming.
        // Static raised heels stay unarmed and never count a rep.
        if (heelElevationRatio <= this.cfg.loweredEnterRatio) {
          setStage(CalfRaiseStage.LOWERED, 'ARMED_LOWERED');
        } else if (heelElevationRatio >= this.cfg.raisedEnterRatio) {
          this.stage = CalfRaiseStage.RAISED;
        } else {
          this.stage = CalfRaiseStage.UNKNOWN;
        }
        break;
      }

      case 'ARMED_LOWERED': {
        if (
          canTransition &&
          heelElevationRatio >= this.cfg.loweredExitRatio &&
          (velocity >= this.cfg.minVelocityRatioPerSec ||
            heelElevationRatio >= this.cfg.loweredExitRatio + 0.04)
        ) {
          setStage(CalfRaiseStage.RISING, 'RISING');
        }
        break;
      }

      case 'RISING': {
        if (canTransition && heelElevationRatio >= this.cfg.raisedEnterRatio) {
          setStage(CalfRaiseStage.RAISED, 'RAISED');
        } else if (
          canTransition &&
          heelElevationRatio <= this.cfg.loweredEnterRatio
        ) {
          // Incomplete partial raise reversed before reaching RAISED
          setStage(CalfRaiseStage.LOWERED, 'ARMED_LOWERED');
        }
        break;
      }

      case 'RAISED': {
        if (
          canTransition &&
          heelElevationRatio <= this.cfg.raisedExitRatio &&
          (velocity <= -this.cfg.minVelocityRatioPerSec ||
            heelElevationRatio <= this.cfg.raisedExitRatio - 0.04)
        ) {
          setStage(CalfRaiseStage.LOWERING, 'LOWERING');
        }
        break;
      }

      case 'LOWERING': {
        if (canTransition && heelElevationRatio <= this.cfg.loweredEnterRatio) {
          this.reps += 1;
          repJustCompleted = true;
          setStage(CalfRaiseStage.LOWERED, 'ARMED_LOWERED');
        } else if (
          canTransition &&
          heelElevationRatio >= this.cfg.raisedEnterRatio
        ) {
          // Re-ascended before returning to LOWERED; remain in RAISED without counting
          setStage(CalfRaiseStage.RAISED, 'RAISED');
        }
        break;
      }
    }

    return {
      stage: this.stage,
      previousStage: prevStage,
      stageChanged: prevStage !== this.stage,
      elevationVelocityPerSec: Math.round(velocity * 1000) / 1000,
      reps: this.reps,
      isInProgress: this.isInProgress(),
      isReady: this.phase !== 'IDLE',
      repJustCompleted,
    };
  }
}
