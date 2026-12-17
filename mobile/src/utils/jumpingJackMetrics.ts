/**
 * Standard Jumping Jack Bilateral Geometry & Position Eligibility Utility
 * (STEP 6.3.1c, Task 3).
 *
 * Uses frame-scaled 2D projected coordinates of bilateral MediaPipe landmarks:
 * - Shoulders (11, 12), Wrists (15, 16), Hips (23, 24), Ankles (27, 28).
 *
 * Important 2D limitations:
 * - Measures observable bilateral arm elevation and projected stance width
 *   relative to shoulder width in front-view image coordinates.
 * - Cannot verify that both feet became airborne or physically contacted the floor.
 * - Unsupported variations (step jacks, half jacks, seated jacks, one-arm jacks,
 *   side-view jumping jacks) are not supported by this tracker.
 * - All thresholds are configurable, provisional engineering defaults pending
 *   physical device validation.
 */

import type { Landmark } from '../types/pose.ts';
import {
  LEFT_ANKLE,
  LEFT_HIP,
  LEFT_SHOULDER,
  LEFT_WRIST,
  RIGHT_ANKLE,
  RIGHT_HIP,
  RIGHT_SHOULDER,
  RIGHT_WRIST,
  isLandmarkInFrame,
} from './angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from './torsoInclination.ts';

export const JumpingJackEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type JumpingJackEligibilityStatus =
  (typeof JumpingJackEligibilityStatus)[keyof typeof JumpingJackEligibilityStatus];

export interface JumpingJackMetricsConfig {
  minVisibility: number;
  minPresence: number;
  minTorsoLengthRatio: number;
  minFrontViewShoulderToTorsoRatio: number;
  maxTorsoInclinationDeg: number;
}

export const DEFAULT_JUMPING_JACK_METRICS_CONFIG: JumpingJackMetricsConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  minTorsoLengthRatio: 0.08,
  minFrontViewShoulderToTorsoRatio: 0.38,
  maxTorsoInclinationDeg: 30,
};

export interface JumpingJackBilateralEvaluation {
  status: JumpingJackEligibilityStatus;
  bilateralLandmarksUnavailable: boolean;
  isFrontViewRecommended: boolean;
  cameraView: CameraView;
  leftArmElevationDeg: number | null;
  rightArmElevationDeg: number | null;
  stanceWidthRatio: number | null;
  leftLegAbductionDeg: number | null;
  rightLegAbductionDeg: number | null;
  shoulderWidthPx: number | null;
  ankleSeparationPx: number | null;
  reasons: string[];
}

function isLmReliable(
  lm: Landmark | undefined,
  minVis: number,
  minPres: number,
): lm is Landmark {
  if (!lm) return false;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  if (!isLandmarkInFrame(lm)) return false;
  const vis = lm.visibility ?? 1.0;
  const pres = lm.presence ?? 1.0;
  return vis >= minVis && pres >= minPres;
}

/**
 * Angle in degrees [0, 180] from downward vertical (0, +1) to vector (origin -> target).
 * 0 deg = straight down by side, 90 deg = horizontal, 180 deg = straight overhead.
 */
function angleFromDownwardVertical(
  originPx: [number, number],
  targetPx: [number, number],
): number {
  const vx = targetPx[0] - originPx[0];
  const vy = targetPx[1] - originPx[1];
  const mag = Math.hypot(vx, vy);
  if (mag < 1e-6) return 0;
  const cosTheta = Math.max(-1, Math.min(1, vy / mag));
  return Math.round(((Math.acos(cosTheta) * 180) / Math.PI) * 100) / 100;
}

export function evaluateJumpingJackBilateral(
  landmarks: Landmark[] | null,
  frameWidth: number,
  frameHeight: number,
  config: Partial<JumpingJackMetricsConfig> = {},
): JumpingJackBilateralEvaluation {
  const cfg: JumpingJackMetricsConfig = {
    ...DEFAULT_JUMPING_JACK_METRICS_CONFIG,
    ...config,
  };

  const empty = (
    status: JumpingJackEligibilityStatus,
    bilateralLandmarksUnavailable: boolean,
    isFrontViewRecommended: boolean,
    cameraView: CameraView,
    reason: string,
  ): JumpingJackBilateralEvaluation => ({
    status,
    bilateralLandmarksUnavailable,
    isFrontViewRecommended,
    cameraView,
    leftArmElevationDeg: null,
    rightArmElevationDeg: null,
    stanceWidthRatio: null,
    leftLegAbductionDeg: null,
    rightLegAbductionDeg: null,
    shoulderWidthPx: null,
    ankleSeparationPx: null,
    reasons: [reason],
  });

  if (
    !landmarks ||
    landmarks.length < 33 ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(frameHeight) ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return empty(
      JumpingJackEligibilityStatus.CANNOT_ASSESS,
      true,
      false,
      CameraView.UNKNOWN,
      'Pose landmarks or frame dimensions unavailable.',
    );
  }

  const lSh = landmarks[LEFT_SHOULDER];
  const rSh = landmarks[RIGHT_SHOULDER];
  const lWr = landmarks[LEFT_WRIST];
  const rWr = landmarks[RIGHT_WRIST];
  const lHip = landmarks[LEFT_HIP];
  const rHip = landmarks[RIGHT_HIP];
  const lAnk = landmarks[LEFT_ANKLE];
  const rAnk = landmarks[RIGHT_ANKLE];

  if (
    !isLmReliable(lSh, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(rSh, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(lWr, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(rWr, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(lHip, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(rHip, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(lAnk, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(rAnk, cfg.minVisibility, cfg.minPresence)
  ) {
    return empty(
      JumpingJackEligibilityStatus.CANNOT_ASSESS,
      true,
      false,
      CameraView.UNKNOWN,
      'Required bilateral landmarks (shoulders, wrists, hips, ankles) unavailable.',
    );
  }

  const lShPx: [number, number] = [lSh.x * frameWidth, lSh.y * frameHeight];
  const rShPx: [number, number] = [rSh.x * frameWidth, rSh.y * frameHeight];
  const lWrPx: [number, number] = [lWr.x * frameWidth, lWr.y * frameHeight];
  const rWrPx: [number, number] = [rWr.x * frameWidth, rWr.y * frameHeight];
  const lHipPx: [number, number] = [lHip.x * frameWidth, lHip.y * frameHeight];
  const rHipPx: [number, number] = [rHip.x * frameWidth, rHip.y * frameHeight];
  const lAnkPx: [number, number] = [lAnk.x * frameWidth, lAnk.y * frameHeight];
  const rAnkPx: [number, number] = [rAnk.x * frameWidth, rAnk.y * frameHeight];

  const midShPx: [number, number] = [
    (lShPx[0] + rShPx[0]) / 2,
    (lShPx[1] + rShPx[1]) / 2,
  ];
  const midHipPx: [number, number] = [
    (lHipPx[0] + rHipPx[0]) / 2,
    (lHipPx[1] + rHipPx[1]) / 2,
  ];
  const torsoLenPx = Math.hypot(
    midShPx[0] - midHipPx[0],
    midShPx[1] - midHipPx[1],
  );
  if (torsoLenPx < cfg.minTorsoLengthRatio * frameHeight) {
    return empty(
      JumpingJackEligibilityStatus.CANNOT_ASSESS,
      true,
      false,
      CameraView.UNKNOWN,
      'Projected torso length too small to assess jumping jack geometry.',
    );
  }

  const shoulderWidthPx = Math.abs(lShPx[0] - rShPx[0]);
  const shRatio = shoulderWidthPx / torsoLenPx;
  const cameraView: CameraView =
    shRatio >= cfg.minFrontViewShoulderToTorsoRatio
      ? CameraView.FRONT
      : shRatio >= 0.28
        ? CameraView.THREE_QUARTER
        : CameraView.SIDE;

  if (cameraView !== CameraView.FRONT) {
    return empty(
      JumpingJackEligibilityStatus.CANNOT_ASSESS,
      false,
      true,
      cameraView,
      'Front camera view recommended for bilateral jumping jack tracking.',
    );
  }

  const torsoInclinationDeg = calculateTorsoInclinationAngle(midHipPx, midShPx);
  const leftArmElevationDeg = angleFromDownwardVertical(lShPx, lWrPx);
  const rightArmElevationDeg = angleFromDownwardVertical(rShPx, rWrPx);
  const leftLegAbductionDeg = angleFromDownwardVertical(lHipPx, lAnkPx);
  const rightLegAbductionDeg = angleFromDownwardVertical(rHipPx, rAnkPx);
  const ankleSeparationPx = Math.abs(lAnkPx[0] - rAnkPx[0]);
  const stanceWidthRatio =
    Math.round((ankleSeparationPx / Math.max(1, shoulderWidthPx)) * 1000) / 1000;

  const reasons: string[] = [];
  if (torsoInclinationDeg > cfg.maxTorsoInclinationDeg) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) exceeds upright jumping jack posture.`,
    );
  }
  const midAnkY = (lAnkPx[1] + rAnkPx[1]) / 2;
  if (midAnkY <= midHipPx[1]) {
    reasons.push('Ankles are not below hips; upright standing posture not recognized.');
  }

  return {
    status:
      reasons.length === 0
        ? JumpingJackEligibilityStatus.ELIGIBLE
        : JumpingJackEligibilityStatus.NOT_ELIGIBLE,
    bilateralLandmarksUnavailable: false,
    isFrontViewRecommended: false,
    cameraView,
    leftArmElevationDeg,
    rightArmElevationDeg,
    stanceWidthRatio,
    leftLegAbductionDeg,
    rightLegAbductionDeg,
    shoulderWidthPx: Math.round(shoulderWidthPx * 10) / 10,
    ankleSeparationPx: Math.round(ankleSeparationPx * 10) / 10,
    reasons,
  };
}
