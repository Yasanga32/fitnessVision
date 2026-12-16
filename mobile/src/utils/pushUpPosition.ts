/**
 * Preliminary 2D Push-Up Position Eligibility & Body-Line Geometry (STEP 6.1.3).
 *
 * Evaluates whether the selected anatomical body side (`LEFT` or `RIGHT`) is in
 * a plausible projected standard floor push-up posture in 2D pixel space, and
 * provides observational body-line geometry metrics.
 *
 * Scope & Limitations:
 * - Designed for standard floor push-ups observed from a lateral (`SIDE`) camera
 *   positioned roughly level with the exercise plane.
 * - Rejects obvious standing elbow flexion, seated curls, supine (lying-on-back)
 *   arm extensions, steep upright/incline postures, and unsupported/foreshortened
 *   camera projections (`FRONT` / head-on / feet-on views).
 * - Does NOT require rigid 180° hips or knees for eligibility: movement counting
 *   and technique assessment remain strictly separate.
 * - Does NOT detect physical floor contact, 3D spinal alignment, gravitational
 *   vertical, injury risk, or "good/bad" form from monocular 2D coordinates.
 */

import type { Landmark } from '../types/pose.ts';
import { AnatomicalSide } from '../types/exercise.ts';
import {
  LEFT_ANKLE,
  LEFT_ELBOW,
  LEFT_HIP,
  LEFT_KNEE,
  LEFT_SHOULDER,
  LEFT_WRIST,
  RIGHT_ANKLE,
  RIGHT_ELBOW,
  RIGHT_HIP,
  RIGHT_KNEE,
  RIGHT_SHOULDER,
  RIGHT_WRIST,
  calculateAngle,
  isLandmarkInFrame,
  type Point2D,
} from './angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
  measureTorsoInclination,
} from './torsoInclination.ts';

export const PushUpEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type PushUpEligibilityStatus =
  (typeof PushUpEligibilityStatus)[keyof typeof PushUpEligibilityStatus];

export interface SideBodyLandmarkIndices {
  shoulder: number;
  elbow: number;
  wrist: number;
  hip: number;
  knee: number;
  ankle: number;
}

export const LEFT_PUSH_UP_LANDMARKS: SideBodyLandmarkIndices = {
  shoulder: LEFT_SHOULDER,
  elbow: LEFT_ELBOW,
  wrist: LEFT_WRIST,
  hip: LEFT_HIP,
  knee: LEFT_KNEE,
  ankle: LEFT_ANKLE,
};

export const RIGHT_PUSH_UP_LANDMARKS: SideBodyLandmarkIndices = {
  shoulder: RIGHT_SHOULDER,
  elbow: RIGHT_ELBOW,
  wrist: RIGHT_WRIST,
  hip: RIGHT_HIP,
  knee: RIGHT_KNEE,
  ankle: RIGHT_ANKLE,
};

export interface PushUpPositionConfig {
  /** Minimum MediaPipe visibility confidence for selected-side landmarks (default 0.5). */
  minVisibility: number;
  /** Minimum MediaPipe presence confidence for selected-side landmarks (default 0.5). */
  minPresence: number;
  /** Minimum projected shoulder-to-hip length relative to min(frameW, frameH) (default 0.10). */
  minTorsoLengthRatio: number;
  /** Minimum projected shoulder-to-ankle length relative to min(frameW, frameH) (default 0.22). */
  minBodyLengthRatio: number;
  /** Maximum bilateral shoulderWidth/torsoLength ratio before rejecting as frontal/head-on view (default 0.55). */
  maxShoulderToTorsoViewRatio: number;
  /** Minimum hip-to-shoulder angle from upward vertical (0°=upright standing, 90°=horizontal; default 48°). */
  minShoulderToHipInclinationDeg: number;
  /** Maximum hip-to-shoulder angle from upward vertical (default 125°). */
  maxShoulderToHipInclinationDeg: number;
  /** Minimum ankle-to-shoulder angle from upward vertical (0°=upright standing, 90°=horizontal; default 52°). */
  minShoulderToAnkleInclinationDeg: number;
  /** Maximum ankle-to-shoulder angle from upward vertical (default 118°). */
  maxShoulderToAnkleInclinationDeg: number;
  /** Gross minimum hip angle (deg) to reject folded seated postures while allowing hip sag/pike (default 115°). */
  minGrossHipAngleDeg: number;
  /** Gross minimum knee angle (deg) to reject folded seated/tucked postures while allowing soft knees (default 115°). */
  minGrossKneeAngleDeg: number;
  /** Maximum distance wrist may appear above shoulder in image Y as a fraction of shoulder-to-ankle length (default 0.12). */
  maxWristAboveShoulderBodyRatio: number;
  /** Maximum wrist-to-shoulder distance as a fraction of shoulder-to-ankle length (default 0.75). */
  maxWristToShoulderBodyRatio: number;
  /** Consecutive eligible frames required before temporal gate confirms ELIGIBLE (default 2). */
  minConsecutiveEligibleFrames: number;
}

export const DEFAULT_PUSH_UP_POSITION_CONFIG: PushUpPositionConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  minTorsoLengthRatio: 0.1,
  minBodyLengthRatio: 0.22,
  maxShoulderToTorsoViewRatio: 0.55,
  minShoulderToHipInclinationDeg: 48.0,
  maxShoulderToHipInclinationDeg: 125.0,
  minShoulderToAnkleInclinationDeg: 52.0,
  maxShoulderToAnkleInclinationDeg: 118.0,
  minGrossHipAngleDeg: 115.0,
  minGrossKneeAngleDeg: 115.0,
  maxWristAboveShoulderBodyRatio: 0.12,
  maxWristToShoulderBodyRatio: 0.75,
  minConsecutiveEligibleFrames: 2,
};

export interface PushUpPositionEvaluation {
  /** Temporally stabilized position eligibility status. */
  status: PushUpEligibilityStatus;
  /** Instantaneous current-frame eligibility status prior to temporal entry stabilization. */
  rawFrameStatus: PushUpEligibilityStatus;
  selectedSide: AnatomicalSide;
  cameraView: CameraView;
  isTemporallyStable: boolean;
  consecutiveEligibleFrames: number;
  /** Projected hip->shoulder inclination from upward vertical in degrees (0°=upright, 90°=horizontal). */
  shoulderToHipInclinationDeg: number | null;
  /** Projected ankle->shoulder inclination from upward vertical in degrees (0°=upright, 90°=horizontal). */
  shoulderToAnkleInclinationDeg: number | null;
  /** Experimental 2D signed perpendicular offset (px) of hip from shoulder->ankle line (+ = lower in image Y). */
  hipDisplacementPx: number | null;
  /** Experimental 2D signed perpendicular hip offset normalized by projected shoulder->ankle length. */
  hipDisplacementRatio: number | null;
  /** Instantaneous 2D pixel-scaled selected-side hip interior angle (deg). */
  projectedHipAngleDeg: number | null;
  /** Instantaneous 2D pixel-scaled selected-side knee interior angle (deg). */
  projectedKneeAngleDeg: number | null;
  shoulderToHipLengthPx: number | null;
  shoulderToAnkleLengthPx: number | null;
  reasons: string[];
}

function isFiniteLandmark(lm: Landmark | undefined): lm is Landmark {
  if (!lm) return false;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  if (lm.z !== undefined && !Number.isFinite(lm.z)) return false;
  if (lm.visibility !== undefined && !Number.isFinite(lm.visibility)) {
    return false;
  }
  if (lm.presence !== undefined && !Number.isFinite(lm.presence)) {
    return false;
  }
  return true;
}

/**
 * Compute experimental 2D perpendicular offset of `hipPx` relative to the
 * `shoulderPx -> anklePx` segment.
 *
 * Sign convention:
 * - Positive (+): `hipPx` projects below the shoulder-to-ankle line in image Y (`hipY > lineY`).
 * - Negative (-): `hipPx` projects above the shoulder-to-ankle line in image Y (`hipY < lineY`).
 */
export function calculateProjectedHipDisplacement(
  shoulderPx: Point2D,
  hipPx: Point2D,
  anklePx: Point2D
): { displacementPx: number; displacementRatio: number } | null {
  const dx = anklePx[0] - shoulderPx[0];
  const dy = anklePx[1] - shoulderPx[1];
  const lengthSq = dx * dx + dy * dy;
  const length = Math.sqrt(lengthSq);

  if (!Number.isFinite(length) || length <= 1e-6) {
    return null;
  }

  const t =
    ((hipPx[0] - shoulderPx[0]) * dx + (hipPx[1] - shoulderPx[1]) * dy) /
    lengthSq;
  const projX = shoulderPx[0] + t * dx;
  const projY = shoulderPx[1] + t * dy;

  const perpDist = Math.hypot(hipPx[0] - projX, hipPx[1] - projY);
  const sign = hipPx[1] >= projY ? 1.0 : -1.0;
  const signedPx = sign * perpDist;

  return {
    displacementPx: signedPx,
    displacementRatio: signedPx / length,
  };
}

/**
 * Stateless single-frame push-up position eligibility evaluation.
 */
export function evaluatePushUpPositionFrame(
  pose: Landmark[] | null | undefined,
  frameWidth: number,
  frameHeight: number,
  selectedSide: AnatomicalSide = AnatomicalSide.LEFT,
  config: Partial<PushUpPositionConfig> = {}
): Omit<
  PushUpPositionEvaluation,
  'status' | 'isTemporallyStable' | 'consecutiveEligibleFrames'
> & {
  status: PushUpEligibilityStatus;
} {
  const cfg: PushUpPositionConfig = {
    ...DEFAULT_PUSH_UP_POSITION_CONFIG,
    ...config,
  };

  if (
    !pose ||
    pose.length < 33 ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(frameHeight) ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return {
      status: PushUpEligibilityStatus.CANNOT_ASSESS,
      rawFrameStatus: PushUpEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      cameraView: CameraView.UNKNOWN,
      shoulderToHipInclinationDeg: null,
      shoulderToAnkleInclinationDeg: null,
      hipDisplacementPx: null,
      hipDisplacementRatio: null,
      projectedHipAngleDeg: null,
      projectedKneeAngleDeg: null,
      shoulderToHipLengthPx: null,
      shoulderToAnkleLengthPx: null,
      reasons: ['missing pose landmarks or invalid frame dimensions'],
    };
  }

  const indices =
    selectedSide === AnatomicalSide.LEFT
      ? LEFT_PUSH_UP_LANDMARKS
      : RIGHT_PUSH_UP_LANDMARKS;

  const namedLandmarks: Array<[string, Landmark | undefined]> = [
    ['shoulder', pose[indices.shoulder]],
    ['elbow', pose[indices.elbow]],
    ['wrist', pose[indices.wrist]],
    ['hip', pose[indices.hip]],
    ['knee', pose[indices.knee]],
    ['ankle', pose[indices.ankle]],
  ];

  const missingOrInvalid: string[] = [];
  for (const [name, lm] of namedLandmarks) {
    if (!isFiniteLandmark(lm)) {
      missingOrInvalid.push(`${name} missing or non-finite`);
      continue;
    }
    const vis = lm.visibility ?? 1.0;
    const pres = lm.presence ?? 1.0;
    if (vis < cfg.minVisibility || pres < cfg.minPresence) {
      missingOrInvalid.push(`${name} low visibility`);
      continue;
    }
    if (!isLandmarkInFrame(lm)) {
      missingOrInvalid.push(`${name} out of frame`);
    }
  }

  // Evaluate camera view from torso landmarks when finite
  let cameraView: CameraView = CameraView.UNKNOWN;
  let bilateralRatio: number | null = null;
  const torsoCheckLandmarksValid = [
    pose[LEFT_SHOULDER],
    pose[RIGHT_SHOULDER],
    pose[LEFT_HIP],
    pose[RIGHT_HIP],
  ].every((lm) => lm === undefined || isFiniteLandmark(lm));

  if (torsoCheckLandmarksValid) {
    const torsoViewRes = measureTorsoInclination(pose, frameWidth, frameHeight, undefined, {
      minVisibility: cfg.minVisibility,
      minPresence: cfg.minPresence,
    });
    cameraView = torsoViewRes.cameraView;
    bilateralRatio = torsoViewRes.ratio ?? null;
  }

  if (missingOrInvalid.length > 0) {
    return {
      status: PushUpEligibilityStatus.CANNOT_ASSESS,
      rawFrameStatus: PushUpEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      cameraView,
      shoulderToHipInclinationDeg: null,
      shoulderToAnkleInclinationDeg: null,
      hipDisplacementPx: null,
      hipDisplacementRatio: null,
      projectedHipAngleDeg: null,
      projectedKneeAngleDeg: null,
      shoulderToHipLengthPx: null,
      shoulderToAnkleLengthPx: null,
      reasons: missingOrInvalid,
    };
  }

  const toPx = (lm: Landmark): Point2D => [
    lm.x * frameWidth,
    lm.y * frameHeight,
  ];

  const shoulderPx = toPx(pose[indices.shoulder]);
  const wristPx = toPx(pose[indices.wrist]);
  const hipPx = toPx(pose[indices.hip]);
  const kneePx = toPx(pose[indices.knee]);
  const anklePx = toPx(pose[indices.ankle]);

  const shoulderToHipLengthPx = Math.hypot(
    shoulderPx[0] - hipPx[0],
    shoulderPx[1] - hipPx[1]
  );
  const shoulderToAnkleLengthPx = Math.hypot(
    shoulderPx[0] - anklePx[0],
    shoulderPx[1] - anklePx[1]
  );
  const wristToShoulderLengthPx = Math.hypot(
    wristPx[0] - shoulderPx[0],
    wristPx[1] - shoulderPx[1]
  );

  const minFrameDim = Math.min(frameWidth, frameHeight);
  const cannotAssessReasons: string[] = [];

  if (
    cameraView === CameraView.FRONT ||
    (bilateralRatio !== null &&
      bilateralRatio >= cfg.maxShoulderToTorsoViewRatio)
  ) {
    cannotAssessReasons.push(
      'unsupported frontal/head-on camera view: side camera view required'
    );
  }

  if (shoulderToHipLengthPx < minFrameDim * cfg.minTorsoLengthRatio) {
    cannotAssessReasons.push('projected torso severely foreshortened');
  }

  if (shoulderToAnkleLengthPx < minFrameDim * cfg.minBodyLengthRatio) {
    cannotAssessReasons.push('projected body line severely foreshortened');
  }

  const shoulderToHipInclinationDeg = calculateTorsoInclinationAngle(
    hipPx,
    shoulderPx
  );
  const shoulderToAnkleInclinationDeg = calculateTorsoInclinationAngle(
    anklePx,
    shoulderPx
  );
  const projectedHipAngleDeg = calculateAngle(shoulderPx, hipPx, kneePx);
  const projectedKneeAngleDeg = calculateAngle(hipPx, kneePx, anklePx);
  const hipDisp = calculateProjectedHipDisplacement(
    shoulderPx,
    hipPx,
    anklePx
  );

  if (cannotAssessReasons.length > 0) {
    return {
      status: PushUpEligibilityStatus.CANNOT_ASSESS,
      rawFrameStatus: PushUpEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      cameraView,
      shoulderToHipInclinationDeg,
      shoulderToAnkleInclinationDeg,
      hipDisplacementPx: hipDisp ? hipDisp.displacementPx : null,
      hipDisplacementRatio: hipDisp ? hipDisp.displacementRatio : null,
      projectedHipAngleDeg,
      projectedKneeAngleDeg,
      shoulderToHipLengthPx,
      shoulderToAnkleLengthPx,
      reasons: cannotAssessReasons,
    };
  }

  const ineligibleReasons: string[] = [];

  // 1. Shoulder-to-hip orientation (rejects upright standing/seated postures & steep inversions)
  if (shoulderToHipInclinationDeg < cfg.minShoulderToHipInclinationDeg) {
    ineligibleReasons.push(
      `torso too upright (${shoulderToHipInclinationDeg.toFixed(1)}° < ${cfg.minShoulderToHipInclinationDeg}°)`
    );
  } else if (shoulderToHipInclinationDeg > cfg.maxShoulderToHipInclinationDeg) {
    ineligibleReasons.push(
      `torso excessively inverted (${shoulderToHipInclinationDeg.toFixed(1)}° > ${cfg.maxShoulderToHipInclinationDeg}°)`
    );
  }

  // 2. Shoulder-to-ankle body orientation (rejects standing, seated, steep incline, steep decline)
  if (shoulderToAnkleInclinationDeg < cfg.minShoulderToAnkleInclinationDeg) {
    ineligibleReasons.push(
      `body line too upright (${shoulderToAnkleInclinationDeg.toFixed(1)}° < ${cfg.minShoulderToAnkleInclinationDeg}°)`
    );
  } else if (
    shoulderToAnkleInclinationDeg > cfg.maxShoulderToAnkleInclinationDeg
  ) {
    ineligibleReasons.push(
      `body line excessively declined (${shoulderToAnkleInclinationDeg.toFixed(1)}° > ${cfg.maxShoulderToAnkleInclinationDeg}°)`
    );
  }

  // 3. Gross hip/knee unfolded check (rejects seated/tucked postures without requiring rigid 180° form)
  if (projectedHipAngleDeg < cfg.minGrossHipAngleDeg) {
    ineligibleReasons.push(
      `hip posture folded (${projectedHipAngleDeg.toFixed(1)}° < ${cfg.minGrossHipAngleDeg}°)`
    );
  }
  if (projectedKneeAngleDeg < cfg.minGrossKneeAngleDeg) {
    ineligibleReasons.push(
      `knee posture folded (${projectedKneeAngleDeg.toFixed(1)}° < ${cfg.minGrossKneeAngleDeg}°)`
    );
  }

  // 4. Relative wrist-to-shoulder support check (rejects supine arm raises above body)
  const wristMinusShoulderY = wristPx[1] - shoulderPx[1];
  if (
    wristMinusShoulderY <
    -cfg.maxWristAboveShoulderBodyRatio * shoulderToAnkleLengthPx
  ) {
    ineligibleReasons.push(
      'wrist positioned above shoulder in frame (non-prone support posture)'
    );
  }
  if (
    wristToShoulderLengthPx >
    cfg.maxWristToShoulderBodyRatio * shoulderToAnkleLengthPx
  ) {
    ineligibleReasons.push(
      'wrist too far from shoulder relative to body length'
    );
  }

  const rawStatus =
    ineligibleReasons.length === 0
      ? PushUpEligibilityStatus.ELIGIBLE
      : PushUpEligibilityStatus.NOT_ELIGIBLE;

  return {
    status: rawStatus,
    rawFrameStatus: rawStatus,
    selectedSide,
    cameraView,
    shoulderToHipInclinationDeg,
    shoulderToAnkleInclinationDeg,
    hipDisplacementPx: hipDisp ? hipDisp.displacementPx : null,
    hipDisplacementRatio: hipDisp ? hipDisp.displacementRatio : null,
    projectedHipAngleDeg,
    projectedKneeAngleDeg,
    shoulderToHipLengthPx,
    shoulderToAnkleLengthPx,
    reasons: ineligibleReasons,
  };
}

/**
 * Stateful push-up position eligibility gate with temporal entry stabilization
 * and immediate drop on eligibility loss.
 */
export class PushUpPositionGate {
  public config: PushUpPositionConfig;
  private _consecutiveEligibleFrames: number = 0;
  private _activeSide: AnatomicalSide = AnatomicalSide.LEFT;

  constructor(config: Partial<PushUpPositionConfig> = {}) {
    this.config = { ...DEFAULT_PUSH_UP_POSITION_CONFIG, ...config };
  }

  reset(): void {
    this._consecutiveEligibleFrames = 0;
  }

  evaluate(
    pose: Landmark[] | null | undefined,
    frameWidth: number,
    frameHeight: number,
    selectedSide: AnatomicalSide = AnatomicalSide.LEFT
  ): PushUpPositionEvaluation {
    if (selectedSide !== this._activeSide) {
      this._activeSide = selectedSide;
      this._consecutiveEligibleFrames = 0;
    }

    const frameRes = evaluatePushUpPositionFrame(
      pose,
      frameWidth,
      frameHeight,
      selectedSide,
      this.config
    );

    const requiredFrames = Math.max(
      1,
      Math.trunc(this.config.minConsecutiveEligibleFrames)
    );

    if (frameRes.rawFrameStatus === PushUpEligibilityStatus.ELIGIBLE) {
      this._consecutiveEligibleFrames += 1;
      const isStable = this._consecutiveEligibleFrames >= requiredFrames;
      return {
        ...frameRes,
        status: isStable
          ? PushUpEligibilityStatus.ELIGIBLE
          : PushUpEligibilityStatus.CANNOT_ASSESS,
        isTemporallyStable: isStable,
        consecutiveEligibleFrames: this._consecutiveEligibleFrames,
        reasons: isStable
          ? []
          : ['awaiting temporal stabilization of push-up position'],
      };
    }

    // Immediate drop on NOT_ELIGIBLE or CANNOT_ASSESS so active incomplete reps abort cleanly
    this._consecutiveEligibleFrames = 0;
    return {
      ...frameRes,
      status: frameRes.rawFrameStatus,
      isTemporallyStable: false,
      consecutiveEligibleFrames: 0,
    };
  }
}
