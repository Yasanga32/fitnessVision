/**
 * Rule-based Standard Floor Push-Up Movement Stage Detection state machine (STEP 6.1.3).
 *
 * Direct TypeScript port of Python `doc/push_up_stage.py`.
 *
 * Consumes already-smoothed, reliability-filtered left and right elbow angles
 * (0°-180°) from the shared upstream angle pipeline together with a timestamp
 * in seconds and a `PushUpEligibilityStatus` position gate. Tracks only the
 * explicitly selected anatomical side (`LEFT` or `RIGHT`, default `LEFT`),
 * never averages both sides, and never automatically switches sides during
 * an in-progress repetition.
 *
 * NOTE: All thresholds in `PushUpStageConfig` are provisional experimental
 * movement-segmentation parameters, NOT validated fitness technique or safety
 * standards.
 */

import { AnatomicalSide } from '../types/exercise.ts';
import {
  isValidElbowAngle,
  isValidTimestamp,
  type TimestampDiscontinuity,
} from './bicepCurlStage.ts';
import { PushUpEligibilityStatus } from './pushUpPosition.ts';

export const PushUpStage = {
  TOP: 'TOP',
  DESCENDING: 'DESCENDING',
  BOTTOM: 'BOTTOM',
  ASCENDING: 'ASCENDING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type PushUpStage = (typeof PushUpStage)[keyof typeof PushUpStage];

/** Documented default anatomical side for single-side floor push-up tracking. */
export const DEFAULT_PUSH_UP_SIDE: AnatomicalSide = AnatomicalSide.LEFT;

export interface PushUpStageConfig {
  /** Minimum elbow angle (deg) to enter/confirm top plank extension (default 155°). */
  topEnterDeg: number;
  /** Elbow angle (deg) at/below which top plank extension is exited — 10° hysteresis (default 145°). */
  topExitDeg: number;
  /** Maximum elbow angle (deg) to enter/confirm bottom push-up flexion (default 95°). */
  bottomEnterDeg: number;
  /** Elbow angle (deg) at/above which bottom push-up flexion is exited — 10° hysteresis (default 105°). */
  bottomExitDeg: number;
  /** Minimum angular speed (deg/sec) to classify active descending/ascending motion (default 10°/s). */
  minVelocityDegPerSec: number;
  /** Sliding lookback window (seconds) used for angular velocity estimation (default 0.10s). */
  velocityWindowSec: number;
  /** Continuous duration (seconds) a candidate stage must hold before confirmation (default 0.10s). */
  minStateDurationSec: number;
  /** Extra angular margin (deg) permitting slow controlled push-ups past exit thresholds (default 8°). */
  slowTransitionMarginDeg: number;
  /** Maximum elapsed gap (seconds) between valid frames before breaking movement continuity (default 0.50s). */
  maxFrameGapSec: number;
}

export const DEFAULT_PUSH_UP_STAGE_CONFIG: PushUpStageConfig = {
  topEnterDeg: 155.0,
  topExitDeg: 145.0,
  bottomEnterDeg: 95.0,
  bottomExitDeg: 105.0,
  minVelocityDegPerSec: 10.0,
  velocityWindowSec: 0.1,
  minStateDurationSec: 0.1,
  slowTransitionMarginDeg: 8.0,
  maxFrameGapSec: 0.5,
};

export function validatePushUpStageConfig(config: PushUpStageConfig): void {
  if (
    !(
      config.topEnterDeg > config.topExitDeg &&
      config.topExitDeg > config.bottomExitDeg &&
      config.bottomExitDeg > config.bottomEnterDeg
    )
  ) {
    throw new Error(
      'Thresholds must satisfy topEnterDeg > topExitDeg > bottomExitDeg > bottomEnterDeg.'
    );
  }
  if (
    !Number.isFinite(config.minVelocityDegPerSec) ||
    config.minVelocityDegPerSec < 0
  ) {
    throw new Error('minVelocityDegPerSec must be a finite number >= 0.');
  }
  if (
    !Number.isFinite(config.velocityWindowSec) ||
    config.velocityWindowSec <= 0
  ) {
    throw new Error('velocityWindowSec must be a finite number > 0.');
  }
  if (
    !Number.isFinite(config.minStateDurationSec) ||
    config.minStateDurationSec < 0
  ) {
    throw new Error('minStateDurationSec must be a finite number >= 0.');
  }
  if (
    !Number.isFinite(config.slowTransitionMarginDeg) ||
    config.slowTransitionMarginDeg < 0
  ) {
    throw new Error('slowTransitionMarginDeg must be a finite number >= 0.');
  }
  if (!Number.isFinite(config.maxFrameGapSec) || config.maxFrameGapSec <= 0) {
    throw new Error('maxFrameGapSec must be a finite number > 0.');
  }
}

export interface PushUpStageResult {
  stage: PushUpStage;
  selectedSide: AnatomicalSide;
  activeElbowAngle: number | null;
  leftElbowAngle: number | null;
  rightElbowAngle: number | null;
  elbowVelocity: number;
  source: 'left' | 'right' | 'none';
  positionEligibility: PushUpEligibilityStatus;
  isPositionEligible: boolean;
  isTimestampValid: boolean;
  timestampDiscontinuity: TimestampDiscontinuity;
}

type AngleSample = [number, number]; // [timestampSec, elbowAngle]

export class PushUpStageDetector {
  public config: PushUpStageConfig;
  private _selectedSide: AnatomicalSide;
  private _stage: PushUpStage = PushUpStage.UNKNOWN;
  private _pendingStage: PushUpStage | null = null;
  private _pendingSince: number | null = null;
  private _lastTimestampSec: number | null = null;
  private _lastVelocity: number = 0.0;
  private _history: AngleSample[] = [];

  constructor(
    config?: Partial<PushUpStageConfig>,
    selectedSide: AnatomicalSide = DEFAULT_PUSH_UP_SIDE
  ) {
    this.config = { ...DEFAULT_PUSH_UP_STAGE_CONFIG, ...config };
    validatePushUpStageConfig(this.config);
    if (
      selectedSide !== AnatomicalSide.LEFT &&
      selectedSide !== AnatomicalSide.RIGHT
    ) {
      throw new Error(`Unsupported selectedSide: ${String(selectedSide)}`);
    }
    this._selectedSide = selectedSide;
  }

  get stage(): PushUpStage {
    return this._stage;
  }

  get selectedSide(): AnatomicalSide {
    return this._selectedSide;
  }

  reset(): void {
    this._stage = PushUpStage.UNKNOWN;
    this._pendingStage = null;
    this._pendingSince = null;
    this._lastTimestampSec = null;
    this._lastVelocity = 0.0;
    this._history = [];
  }

  /**
   * Explicitly switch the tracked anatomical side (`LEFT` or `RIGHT`).
   * Resets internal stage and velocity history when the side changes.
   */
  setSelectedSide(side: AnatomicalSide): boolean {
    if (side !== AnatomicalSide.LEFT && side !== AnatomicalSide.RIGHT) {
      throw new Error(`Unsupported selectedSide: ${String(side)}`);
    }
    if (side !== this._selectedSide) {
      this._selectedSide = side;
      this.reset();
      return true;
    }
    return false;
  }

  private computeVelocity(timestampSec: number, angle: number): number {
    this._history.push([timestampSec, angle]);

    const cutoff =
      timestampSec - Math.max(this.config.velocityWindowSec * 2.0, 0.05);
    while (this._history.length > 2 && this._history[0][0] < cutoff) {
      this._history.shift();
    }

    const targetTime = timestampSec - this.config.velocityWindowSec;
    let [refT, refAngle] = this._history[0];
    for (const [sampleT, sampleAngle] of this._history) {
      if (sampleT <= targetTime) {
        refT = sampleT;
        refAngle = sampleAngle;
      } else {
        break;
      }
    }

    const dt = timestampSec - refT;
    if (dt <= 1e-6) {
      return 0.0;
    }
    return (angle - refAngle) / dt;
  }

  private evaluateCandidate(angle: number, elbowVel: number): PushUpStage {
    const cfg = this.config;
    const isDescendingMotion = elbowVel <= -cfg.minVelocityDegPerSec;
    const isAscendingMotion = elbowVel >= cfg.minVelocityDegPerSec;

    const isTopPose = angle >= cfg.topEnterDeg;
    const isBottomPose = angle <= cfg.bottomEnterDeg;

    if (this._stage === PushUpStage.UNKNOWN) {
      if (isTopPose) return PushUpStage.TOP;
      if (isBottomPose) return PushUpStage.BOTTOM;
      if (isDescendingMotion) return PushUpStage.DESCENDING;
      if (isAscendingMotion) return PushUpStage.ASCENDING;
      return PushUpStage.UNKNOWN;
    }

    if (this._stage === PushUpStage.TOP) {
      const exitedTop = angle <= cfg.topExitDeg;
      const deeplyExited = angle <= cfg.topExitDeg - cfg.slowTransitionMarginDeg;
      if (exitedTop && (isDescendingMotion || deeplyExited)) {
        return PushUpStage.DESCENDING;
      }
      return PushUpStage.TOP;
    }

    if (this._stage === PushUpStage.DESCENDING) {
      if (isBottomPose) return PushUpStage.BOTTOM;
      if (isTopPose) return PushUpStage.TOP;
      if (isAscendingMotion) return PushUpStage.ASCENDING;
      return PushUpStage.DESCENDING;
    }

    if (this._stage === PushUpStage.BOTTOM) {
      const exitedBottom = angle >= cfg.bottomExitDeg;
      const clearlyExited =
        angle >= cfg.bottomExitDeg + cfg.slowTransitionMarginDeg;
      if (exitedBottom && (isAscendingMotion || clearlyExited)) {
        return PushUpStage.ASCENDING;
      }
      return PushUpStage.BOTTOM;
    }

    if (this._stage === PushUpStage.ASCENDING) {
      if (isTopPose) return PushUpStage.TOP;
      if (isBottomPose) return PushUpStage.BOTTOM;
      if (isDescendingMotion) return PushUpStage.DESCENDING;
      return PushUpStage.ASCENDING;
    }

    return PushUpStage.UNKNOWN;
  }

  update(
    leftElbowAngle: number | null,
    rightElbowAngle: number | null,
    timestampSec: number,
    positionEligibility: PushUpEligibilityStatus = PushUpEligibilityStatus.ELIGIBLE
  ): PushUpStageResult {
    const validLeft = isValidElbowAngle(leftElbowAngle) ? leftElbowAngle : null;
    const validRight = isValidElbowAngle(rightElbowAngle)
      ? rightElbowAngle
      : null;
    const isPositionEligible =
      positionEligibility === PushUpEligibilityStatus.ELIGIBLE;

    // 1. Reject non-finite or negative timestamps
    if (!isValidTimestamp(timestampSec)) {
      this.reset();
      return {
        stage: PushUpStage.UNKNOWN,
        selectedSide: this._selectedSide,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        positionEligibility,
        isPositionEligible,
        isTimestampValid: false,
        timestampDiscontinuity: 'invalid_timestamp',
      };
    }

    // 2. Reject out-of-order timestamps
    if (
      this._lastTimestampSec !== null &&
      timestampSec < this._lastTimestampSec
    ) {
      this.reset();
      return {
        stage: PushUpStage.UNKNOWN,
        selectedSide: this._selectedSide,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        positionEligibility,
        isPositionEligible,
        isTimestampValid: false,
        timestampDiscontinuity: 'out_of_order',
      };
    }

    // 3. Position eligibility gate
    if (!isPositionEligible) {
      this.reset();
      return {
        stage: PushUpStage.UNKNOWN,
        selectedSide: this._selectedSide,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        positionEligibility,
        isPositionEligible: false,
        isTimestampValid: true,
        timestampDiscontinuity: null,
      };
    }

    const activeAngle =
      this._selectedSide === AnatomicalSide.LEFT ? validLeft : validRight;
    const activeSource: 'left' | 'right' =
      this._selectedSide === AnatomicalSide.LEFT ? 'left' : 'right';

    // 4. Missing or unreliable selected-side elbow angle (never substitute opposite side)
    if (activeAngle === null) {
      this.reset();
      return {
        stage: PushUpStage.UNKNOWN,
        selectedSide: this._selectedSide,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        positionEligibility,
        isPositionEligible: true,
        isTimestampValid: true,
        timestampDiscontinuity: null,
      };
    }

    // 5. Duplicate timestamp -> idempotent no-op
    if (
      this._lastTimestampSec !== null &&
      timestampSec === this._lastTimestampSec
    ) {
      return {
        stage: this._stage,
        selectedSide: this._selectedSide,
        activeElbowAngle: activeAngle,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: this._lastVelocity,
        source: activeSource,
        positionEligibility,
        isPositionEligible: true,
        isTimestampValid: true,
        timestampDiscontinuity: 'duplicate',
      };
    }

    // 6. Excessive frame gap -> break continuity & emit UNKNOWN on gap frame
    if (
      this._lastTimestampSec !== null &&
      timestampSec - this._lastTimestampSec > this.config.maxFrameGapSec
    ) {
      this._stage = PushUpStage.UNKNOWN;
      this._pendingStage = null;
      this._pendingSince = null;
      this._history = [];
      this._lastVelocity = 0.0;
      this._lastTimestampSec = timestampSec;
      this._history.push([timestampSec, activeAngle]);

      const seedCandidate = this.evaluateCandidate(activeAngle, 0.0);
      if (seedCandidate !== PushUpStage.UNKNOWN) {
        this._pendingStage = seedCandidate;
        this._pendingSince = timestampSec;
      }

      return {
        stage: PushUpStage.UNKNOWN,
        selectedSide: this._selectedSide,
        activeElbowAngle: activeAngle,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: activeSource,
        positionEligibility,
        isPositionEligible: true,
        isTimestampValid: true,
        timestampDiscontinuity: 'gap_reset',
      };
    }

    // 7. Normal monotonic frame update
    this._lastTimestampSec = timestampSec;
    const elbowVel = this.computeVelocity(timestampSec, activeAngle);
    this._lastVelocity = elbowVel;
    const candidate = this.evaluateCandidate(activeAngle, elbowVel);

    if (candidate === this._stage) {
      this._pendingStage = null;
      this._pendingSince = null;
    } else {
      if (candidate !== this._pendingStage) {
        this._pendingStage = candidate;
        this._pendingSince = timestampSec;
        if (this.config.minStateDurationSec <= 0) {
          this._stage = candidate;
          this._pendingStage = null;
          this._pendingSince = null;
        }
      } else if (
        this._pendingSince !== null &&
        timestampSec - this._pendingSince >=
          this.config.minStateDurationSec - 1e-9
      ) {
        this._stage = candidate;
        this._pendingStage = null;
        this._pendingSince = null;
      }
    }

    return {
      stage: this._stage,
      selectedSide: this._selectedSide,
      activeElbowAngle: activeAngle,
      leftElbowAngle: validLeft,
      rightElbowAngle: validRight,
      elbowVelocity: elbowVel,
      source: activeSource,
      positionEligibility,
      isPositionEligible: true,
      isTimestampValid: true,
      timestampDiscontinuity: null,
    };
  }
}
