/**
 * Rule-based Squat Movement Stage Detection state machine.
 *
 * Direct TypeScript port of Python `doc/squat_stage.py`.
 *
 * NOTE: All angle thresholds in `SquatStageConfig` are initial experimental
 * starting values for movement-phase segmentation only. They require calibration
 * per camera angle and user proportions and must NOT be interpreted as proof of
 * correct or safe squat technique.
 */

export const SquatStage = {
  STANDING: 'STANDING',
  DESCENDING: 'DESCENDING',
  BOTTOM: 'BOTTOM',
  ASCENDING: 'ASCENDING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type SquatStage = (typeof SquatStage)[keyof typeof SquatStage];

export interface SquatStageConfig {
  // Standing entry/exit thresholds (degrees) — 10 deg hysteresis band
  standingKneeEnter: number;
  standingHipEnter: number;
  standingKneeExit: number;
  standingHipExit: number;

  // Bottom entry/exit thresholds (degrees) — 10 deg hysteresis band
  bottomKneeEnter: number;
  bottomHipEnter: number;
  bottomKneeExit: number;
  bottomHipExit: number;

  // Extra angular margin allowing very slow controlled transitions even when
  // instantaneous angular velocity stays below `minVelocityDegPerSec`.
  slowTransitionMarginDeg: number;

  // Minimum combined angle change rate (deg/sec) to classify active motion
  minVelocityDegPerSec: number;

  // Lookback window (seconds) used to estimate smooth angular velocity
  velocityWindowSec: number;

  // Minimum continuous time (seconds) a candidate transition must hold
  minStateDurationSec: number;
}

export const DEFAULT_SQUAT_STAGE_CONFIG: SquatStageConfig = {
  standingKneeEnter: 160.0,
  standingHipEnter: 155.0,
  standingKneeExit: 150.0,
  standingHipExit: 145.0,

  bottomKneeEnter: 115.0,
  bottomHipEnter: 125.0,
  bottomKneeExit: 125.0,
  bottomHipExit: 135.0,

  slowTransitionMarginDeg: 8.0,
  minVelocityDegPerSec: 12.0,
  velocityWindowSec: 0.1,
  minStateDurationSec: 0.1,
};

export interface SquatStageResult {
  stage: SquatStage;
  kneeAngle: number | null;
  hipAngle: number | null;
  kneeVelocity: number;
  hipVelocity: number;
  source: 'both' | 'left' | 'right' | 'none';
}

type AngleSample = [number, number, number]; // [timestampSec, kneeAngle, hipAngle]

export class SquatStageDetector {
  public config: SquatStageConfig;
  private _stage: SquatStage = SquatStage.UNKNOWN;
  private _pendingStage: SquatStage | null = null;
  private _pendingSince: number | null = null;
  private _activeSource: 'both' | 'left' | 'right' | 'none' = 'none';
  private _history: AngleSample[] = [];

  constructor(config?: Partial<SquatStageConfig>) {
    this.config = { ...DEFAULT_SQUAT_STAGE_CONFIG, ...config };
  }

  get stage(): SquatStage {
    return this._stage;
  }

  reset(): void {
    this._stage = SquatStage.UNKNOWN;
    this._pendingStage = null;
    this._pendingSince = null;
    this._activeSource = 'none';
    this._history = [];
  }

  /**
   * Combine reliable knee and hip angles without mixing mismatched sides.
   * - If both sides have complete reliable (knee, hip) pairs, average them.
   * - If only one side has a complete reliable (knee, hip) pair, use it.
   * - Otherwise return [null, null, "none"] to indicate insufficient tracking.
   */
  public static selectReliablePair(
    leftKnee: number | null,
    rightKnee: number | null,
    leftHip: number | null,
    rightHip: number | null
  ): [number | null, number | null, 'both' | 'left' | 'right' | 'none'] {
    const leftReady = leftKnee !== null && leftHip !== null;
    const rightReady = rightKnee !== null && rightHip !== null;

    if (leftReady && rightReady) {
      return [0.5 * (leftKnee! + rightKnee!), 0.5 * (leftHip! + rightHip!), 'both'];
    }
    if (leftReady) {
      return [leftKnee, leftHip, 'left'];
    }
    if (rightReady) {
      return [rightKnee, rightHip, 'right'];
    }
    return [null, null, 'none'];
  }

  private computeVelocities(
    timestampSec: number,
    knee: number,
    hip: number
  ): [number, number] {
    this._history.push([timestampSec, knee, hip]);

    // Keep samples within 2x the lookback window (and at least 2 samples)
    const cutoff = timestampSec - Math.max(this.config.velocityWindowSec * 2.0, 0.05);
    while (this._history.length > 2 && this._history[0][0] < cutoff) {
      this._history.shift();
    }

    // Pick sample closest to `timestampSec - velocityWindowSec`
    const targetTime = timestampSec - this.config.velocityWindowSec;
    let [refT, refKnee, refHip] = this._history[0];

    for (const sample of this._history) {
      if (sample[0] <= targetTime) {
        [refT, refKnee, refHip] = sample;
      } else {
        break;
      }
    }

    const dt = timestampSec - refT;
    if (dt <= 1e-6) {
      return [0.0, 0.0];
    }
    return [(knee - refKnee) / dt, (hip - refHip) / dt];
  }

  private evaluateCandidate(
    knee: number,
    hip: number,
    kneeVel: number,
    hipVel: number
  ): SquatStage {
    const cfg = this.config;
    const combinedVel = 0.5 * (kneeVel + hipVel);
    const movingDown = combinedVel <= -cfg.minVelocityDegPerSec;
    const movingUp = combinedVel >= cfg.minVelocityDegPerSec;

    const isStandingPose =
      knee >= cfg.standingKneeEnter && hip >= cfg.standingHipEnter;
    const isBottomPose =
      knee <= cfg.bottomKneeEnter && hip <= cfg.bottomHipEnter;

    if (this._stage === SquatStage.UNKNOWN) {
      if (isStandingPose) return SquatStage.STANDING;
      if (isBottomPose) return SquatStage.BOTTOM;
      if (movingDown) return SquatStage.DESCENDING;
      if (movingUp) return SquatStage.ASCENDING;
      return SquatStage.UNKNOWN;
    }

    if (this._stage === SquatStage.STANDING) {
      const exitedStanding =
        knee <= cfg.standingKneeExit || hip <= cfg.standingHipExit;
      const deeplyExited =
        knee <= cfg.standingKneeExit - cfg.slowTransitionMarginDeg &&
        hip <= cfg.standingHipExit - cfg.slowTransitionMarginDeg;
      if (exitedStanding && (movingDown || deeplyExited)) {
        return SquatStage.DESCENDING;
      }
      return SquatStage.STANDING;
    }

    if (this._stage === SquatStage.DESCENDING) {
      if (isBottomPose) return SquatStage.BOTTOM;
      if (isStandingPose) return SquatStage.STANDING;
      // Incomplete squat: user reversed upward before reaching BOTTOM
      if (movingUp) return SquatStage.ASCENDING;
      return SquatStage.DESCENDING;
    }

    if (this._stage === SquatStage.BOTTOM) {
      const exitedBottom =
        knee >= cfg.bottomKneeExit || hip >= cfg.bottomHipExit;
      const clearlyExited =
        knee >= cfg.bottomKneeExit + cfg.slowTransitionMarginDeg &&
        hip >= cfg.bottomHipExit + cfg.slowTransitionMarginDeg;
      if (exitedBottom && (movingUp || clearlyExited)) {
        return SquatStage.ASCENDING;
      }
      return SquatStage.BOTTOM;
    }

    if (this._stage === SquatStage.ASCENDING) {
      if (isStandingPose) return SquatStage.STANDING;
      if (isBottomPose) return SquatStage.BOTTOM;
      // Re-descending mid-ascent before returning to STANDING
      if (movingDown) return SquatStage.DESCENDING;
      return SquatStage.ASCENDING;
    }

    return SquatStage.UNKNOWN;
  }

  /**
   * Update the squat stage state machine for the current frame.
   *
   * Pass `null` for any joint angle whose landmarks are missing or unreliable.
   * When tracking is insufficient, immediately outputs `SquatStage.UNKNOWN`
   * and makes no new movement decisions.
   */
  update(
    leftKnee: number | null,
    rightKnee: number | null,
    leftHip: number | null,
    rightHip: number | null,
    timestampSec: number
  ): SquatStageResult {
    const [knee, hip, source] = SquatStageDetector.selectReliablePair(
      leftKnee,
      rightKnee,
      leftHip,
      rightHip
    );

    // Insufficient tracking -> immediately report UNKNOWN and clear history
    if (knee === null || hip === null) {
      this.reset();
      return {
        stage: SquatStage.UNKNOWN,
        kneeAngle: null,
        hipAngle: null,
        kneeVelocity: 0.0,
        hipVelocity: 0.0,
        source: 'none',
      };
    }

    // If reliable measurement source changed (e.g. "both" -> "left"),
    // clear velocity history so a small L/R offset doesn't spike velocity.
    if (source !== this._activeSource) {
      this._history = [];
      this._activeSource = source;
    }

    const [kneeVel, hipVel] = this.computeVelocities(timestampSec, knee, hip);
    const candidate = this.evaluateCandidate(knee, hip, kneeVel, hipVel);

    if (candidate === this._stage) {
      this._pendingStage = null;
      this._pendingSince = null;
    } else {
      if (candidate !== this._pendingStage) {
        this._pendingStage = candidate;
        this._pendingSince = timestampSec;
      } else if (
        this._pendingSince !== null &&
        timestampSec - this._pendingSince >= this.config.minStateDurationSec - 1e-9
      ) {
        this._stage = candidate;
        this._pendingStage = null;
        this._pendingSince = null;
      }
    }

    return {
      stage: this._stage,
      kneeAngle: knee,
      hipAngle: hip,
      kneeVelocity: kneeVel,
      hipVelocity: hipVel,
      source,
    };
  }
}
