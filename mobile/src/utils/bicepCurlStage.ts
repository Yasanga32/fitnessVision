/**
 * Rule-based Bicep Curl Movement Stage Detection state machine (STEP 6.1.2).
 *
 * Direct TypeScript port of Python `doc/bicep_curl_stage.py`.
 *
 * Consumes already-smoothed, reliability-filtered left and right elbow angles
 * (0°-180°) from the shared upstream angle pipeline without applying a second
 * EMA filter, tracks only the explicitly selected arm (`LEFT` or `RIGHT`,
 * default `LEFT`), never averages both arms, and never automatically switches
 * arms when the selected arm becomes unreliable.
 *
 * NOTE: All thresholds in `BicepCurlStageConfig` are provisional initial
 * engineering parameters for movement-phase segmentation only. They are NOT
 * trainer-validated technique standards and must NOT be interpreted as proof
 * of exercise safety or effective muscle activation.
 */

export const BicepCurlStage = {
  EXTENDED: 'EXTENDED',
  CURLING: 'CURLING',
  CONTRACTED: 'CONTRACTED',
  LOWERING: 'LOWERING',
  UNKNOWN: 'UNKNOWN',
} as const;

export type BicepCurlStage =
  (typeof BicepCurlStage)[keyof typeof BicepCurlStage];

export const ArmSide = {
  LEFT: 'LEFT',
  RIGHT: 'RIGHT',
} as const;

export type ArmSide = (typeof ArmSide)[keyof typeof ArmSide];

export const BicepCurlTrackingMode = {
  SINGLE_ARM: 'SINGLE_ARM',
  BILATERAL: 'BILATERAL',
  ALTERNATING: 'ALTERNATING',
} as const;

export type BicepCurlTrackingMode =
  (typeof BicepCurlTrackingMode)[keyof typeof BicepCurlTrackingMode];

/** Documented default arm selection for single-arm bicep curl tracking. */
export const DEFAULT_BICEP_CURL_ARM: ArmSide = ArmSide.LEFT;

/** Documented default tracking mode (bilateral/alternating reserved for future steps). */
export const DEFAULT_BICEP_CURL_TRACKING_MODE: BicepCurlTrackingMode =
  BicepCurlTrackingMode.SINGLE_ARM;

export type TimestampDiscontinuity =
  | 'duplicate'
  | 'out_of_order'
  | 'gap_reset'
  | 'invalid_timestamp'
  | null;

export interface BicepCurlStageConfig {
  /** Minimum elbow angle (deg) to enter/confirm full extension (default 155°). */
  extendedEnterDeg: number;
  /** Elbow angle (deg) below/at which extension is exited — 10° hysteresis band (default 145°). */
  extendedExitDeg: number;
  /** Maximum elbow angle (deg) to enter/confirm peak contraction (default 55°). */
  contractedEnterDeg: number;
  /** Elbow angle (deg) above/at which contraction is exited — 10° hysteresis band (default 65°). */
  contractedExitDeg: number;
  /** Minimum angular speed (deg/sec) to classify active concentric/eccentric motion (default 10°/s). */
  minVelocityDegPerSec: number;
  /** Sliding lookback window (seconds) used for velocity estimation (default 0.10s). */
  velocityWindowSec: number;
  /** Continuous duration (seconds) a candidate stage must hold before confirmation (default 0.10s). */
  minStateDurationSec: number;
  /** Extra angular margin (deg) permitting very slow controlled movements past exit thresholds (default 8°). */
  slowTransitionMarginDeg: number;
  /** Maximum elapsed gap (seconds) between valid frames before breaking movement continuity (default 0.50s). */
  maxFrameGapSec: number;
}

/**
 * Provisional initial engineering thresholds for bicep curl stage detection:
 * - 10° hysteresis at both extension (155°/145°) and peak flexion (55°/65°)
 *   prevents rapid boundary oscillation under landmark noise.
 * - 10°/s velocity over a 100ms lookback window filters out static posture jitter,
 *   while `slowTransitionMarginDeg` (8°) allows slow controlled curls once clearly
 *   past exit thresholds (<=137° curling, >=73° lowering).
 * - 100ms state debounce suppresses single-frame tracking glitches.
 * - 500ms frame-gap guard prevents joining disconnected movement segments across stalls.
 */
export const DEFAULT_BICEP_CURL_STAGE_CONFIG: BicepCurlStageConfig = {
  extendedEnterDeg: 155.0,
  extendedExitDeg: 145.0,
  contractedEnterDeg: 55.0,
  contractedExitDeg: 65.0,
  minVelocityDegPerSec: 10.0,
  velocityWindowSec: 0.1,
  minStateDurationSec: 0.1,
  slowTransitionMarginDeg: 8.0,
  maxFrameGapSec: 0.5,
};

export function validateBicepCurlStageConfig(
  config: BicepCurlStageConfig
): void {
  if (
    !(
      config.extendedEnterDeg > config.extendedExitDeg &&
      config.extendedExitDeg > config.contractedExitDeg &&
      config.contractedExitDeg > config.contractedEnterDeg
    )
  ) {
    throw new Error(
      'Thresholds must satisfy extendedEnterDeg > extendedExitDeg > contractedExitDeg > contractedEnterDeg.'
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

export function isValidElbowAngle(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0.0 &&
    value <= 180.0
  );
}

export function isValidTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.0;
}

export interface BicepCurlStageResult {
  stage: BicepCurlStage;
  selectedArm: ArmSide;
  activeElbowAngle: number | null;
  leftElbowAngle: number | null;
  rightElbowAngle: number | null;
  elbowVelocity: number;
  source: 'left' | 'right' | 'none';
  isTimestampValid: boolean;
  timestampDiscontinuity: TimestampDiscontinuity;
}

type AngleSample = [number, number]; // [timestampSec, elbowAngle]

export class BicepCurlStageDetector {
  public config: BicepCurlStageConfig;
  private _selectedArm: ArmSide;
  private _stage: BicepCurlStage = BicepCurlStage.UNKNOWN;
  private _pendingStage: BicepCurlStage | null = null;
  private _pendingSince: number | null = null;
  private _lastTimestampSec: number | null = null;
  private _lastVelocity: number = 0.0;
  private _history: AngleSample[] = [];

  constructor(
    config?: Partial<BicepCurlStageConfig>,
    selectedArm: ArmSide = DEFAULT_BICEP_CURL_ARM
  ) {
    this.config = { ...DEFAULT_BICEP_CURL_STAGE_CONFIG, ...config };
    validateBicepCurlStageConfig(this.config);
    if (selectedArm !== ArmSide.LEFT && selectedArm !== ArmSide.RIGHT) {
      throw new Error(`Unsupported selectedArm: ${String(selectedArm)}`);
    }
    this._selectedArm = selectedArm;
  }

  get stage(): BicepCurlStage {
    return this._stage;
  }

  get selectedArm(): ArmSide {
    return this._selectedArm;
  }

  reset(): void {
    this._stage = BicepCurlStage.UNKNOWN;
    this._pendingStage = null;
    this._pendingSince = null;
    this._lastTimestampSec = null;
    this._lastVelocity = 0.0;
    this._history = [];
  }

  /**
   * Explicitly switch the tracked arm (`LEFT` or `RIGHT`).
   * Resets internal stage and velocity history when the arm changes.
   * Returns `true` if the arm changed, `false` if already selected.
   */
  setSelectedArm(arm: ArmSide): boolean {
    if (arm !== ArmSide.LEFT && arm !== ArmSide.RIGHT) {
      throw new Error(`Unsupported selectedArm: ${String(arm)}`);
    }
    if (arm !== this._selectedArm) {
      this._selectedArm = arm;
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

  private evaluateCandidate(angle: number, elbowVel: number): BicepCurlStage {
    const cfg = this.config;
    const isCurlingMotion = elbowVel <= -cfg.minVelocityDegPerSec;
    const isLoweringMotion = elbowVel >= cfg.minVelocityDegPerSec;

    const isExtendedPose = angle >= cfg.extendedEnterDeg;
    const isContractedPose = angle <= cfg.contractedEnterDeg;

    if (this._stage === BicepCurlStage.UNKNOWN) {
      if (isExtendedPose) return BicepCurlStage.EXTENDED;
      if (isContractedPose) return BicepCurlStage.CONTRACTED;
      if (isCurlingMotion) return BicepCurlStage.CURLING;
      if (isLoweringMotion) return BicepCurlStage.LOWERING;
      return BicepCurlStage.UNKNOWN;
    }

    if (this._stage === BicepCurlStage.EXTENDED) {
      const exitedExtended = angle <= cfg.extendedExitDeg;
      const deeplyExited =
        angle <= cfg.extendedExitDeg - cfg.slowTransitionMarginDeg;
      if (exitedExtended && (isCurlingMotion || deeplyExited)) {
        return BicepCurlStage.CURLING;
      }
      return BicepCurlStage.EXTENDED;
    }

    if (this._stage === BicepCurlStage.CURLING) {
      if (isContractedPose) return BicepCurlStage.CONTRACTED;
      if (isExtendedPose) return BicepCurlStage.EXTENDED;
      // Mid-curl reversal downward before reaching CONTRACTED
      if (isLoweringMotion) return BicepCurlStage.LOWERING;
      return BicepCurlStage.CURLING;
    }

    if (this._stage === BicepCurlStage.CONTRACTED) {
      const exitedContracted = angle >= cfg.contractedExitDeg;
      const clearlyExited =
        angle >= cfg.contractedExitDeg + cfg.slowTransitionMarginDeg;
      if (exitedContracted && (isLoweringMotion || clearlyExited)) {
        return BicepCurlStage.LOWERING;
      }
      return BicepCurlStage.CONTRACTED;
    }

    if (this._stage === BicepCurlStage.LOWERING) {
      if (isExtendedPose) return BicepCurlStage.EXTENDED;
      if (isContractedPose) return BicepCurlStage.CONTRACTED;
      // Mid-lowering reversal upward before returning to EXTENDED
      if (isCurlingMotion) return BicepCurlStage.CURLING;
      return BicepCurlStage.LOWERING;
    }

    return BicepCurlStage.UNKNOWN;
  }

  /**
   * Update the bicep curl stage state machine for the current frame.
   *
   * Pass `null` for any arm whose landmarks are missing or unreliable.
   * Only `selectedArm` drives stage transitions; the opposite arm is recorded
   * separately and is never substituted when `selectedArm` is unreliable.
   */
  update(
    leftElbowAngle: number | null,
    rightElbowAngle: number | null,
    timestampSec: number
  ): BicepCurlStageResult {
    const validLeft = isValidElbowAngle(leftElbowAngle) ? leftElbowAngle : null;
    const validRight = isValidElbowAngle(rightElbowAngle)
      ? rightElbowAngle
      : null;

    // 1. Reject non-finite or negative timestamps
    if (!isValidTimestamp(timestampSec)) {
      this.reset();
      return {
        stage: BicepCurlStage.UNKNOWN,
        selectedArm: this._selectedArm,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        isTimestampValid: false,
        timestampDiscontinuity: 'invalid_timestamp',
      };
    }

    // 2. Reject out-of-order (non-monotonic backward) timestamps
    if (
      this._lastTimestampSec !== null &&
      timestampSec < this._lastTimestampSec
    ) {
      this.reset();
      return {
        stage: BicepCurlStage.UNKNOWN,
        selectedArm: this._selectedArm,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        isTimestampValid: false,
        timestampDiscontinuity: 'out_of_order',
      };
    }

    const activeAngle =
      this._selectedArm === ArmSide.LEFT ? validLeft : validRight;
    const activeSource: 'left' | 'right' =
      this._selectedArm === ArmSide.LEFT ? 'left' : 'right';

    // 3. Selected arm missing or unreliable -> never fall back to opposite arm
    if (activeAngle === null) {
      this.reset();
      return {
        stage: BicepCurlStage.UNKNOWN,
        selectedArm: this._selectedArm,
        activeElbowAngle: null,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: 'none',
        isTimestampValid: true,
        timestampDiscontinuity: null,
      };
    }

    // 4. Duplicate timestamp -> idempotent no-op preserving confirmed stage
    if (
      this._lastTimestampSec !== null &&
      timestampSec === this._lastTimestampSec
    ) {
      return {
        stage: this._stage,
        selectedArm: this._selectedArm,
        activeElbowAngle: activeAngle,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: this._lastVelocity,
        source: activeSource,
        isTimestampValid: true,
        timestampDiscontinuity: 'duplicate',
      };
    }

    // 5. Excessive timestamp gap -> break continuity & emit UNKNOWN on gap frame
    if (
      this._lastTimestampSec !== null &&
      timestampSec - this._lastTimestampSec > this.config.maxFrameGapSec
    ) {
      this._stage = BicepCurlStage.UNKNOWN;
      this._pendingStage = null;
      this._pendingSince = null;
      this._history = [];
      this._lastVelocity = 0.0;
      this._lastTimestampSec = timestampSec;
      this._history.push([timestampSec, activeAngle]);

      const seedCandidate = this.evaluateCandidate(activeAngle, 0.0);
      if (seedCandidate !== BicepCurlStage.UNKNOWN) {
        this._pendingStage = seedCandidate;
        this._pendingSince = timestampSec;
      }

      return {
        stage: BicepCurlStage.UNKNOWN,
        selectedArm: this._selectedArm,
        activeElbowAngle: activeAngle,
        leftElbowAngle: validLeft,
        rightElbowAngle: validRight,
        elbowVelocity: 0.0,
        source: activeSource,
        isTimestampValid: true,
        timestampDiscontinuity: 'gap_reset',
      };
    }

    // 6. Normal monotonic frame update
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
      selectedArm: this._selectedArm,
      activeElbowAngle: activeAngle,
      leftElbowAngle: validLeft,
      rightElbowAngle: validRight,
      elbowVelocity: elbowVel,
      source: activeSource,
      isTimestampValid: true,
      timestampDiscontinuity: null,
    };
  }
}
