/**
 * Standing Dumbbell Lateral Raise Geometry & Position Eligibility Utility
 * (STEP 6.3.2, Exercise 2).
 *
 * Uses frame-scaled 2D projected coordinates of selected-side MediaPipe landmarks:
 * - Shoulder (11/12), Elbow (13/14), Wrist (15/16), Hip (23/24).
 *
 * Important 2D limitations:
 * - Front view is preferred so lateral arm abduction lies in the 2D image plane.
 * - Pose tracking cannot verify dumbbell presence, weight, grip, joint loading,
 *   or exercise safety.
 * - All thresholds are configurable, provisional engineering defaults pending
 *   physical device validation.
 */

import { AnatomicalSide } from '../types/exercise.ts';
import type { Landmark } from '../types/pose.ts';
import {
  LEFT_ELBOW,
  LEFT_HIP,
  LEFT_SHOULDER,
  LEFT_WRIST,
  RIGHT_ELBOW,
  RIGHT_HIP,
  RIGHT_SHOULDER,
  RIGHT_WRIST,
  calculateAngle,
  isLandmarkInFrame,
} from './angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from './torsoInclination.ts';

export const LateralRaiseEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type LateralRaiseEligibilityStatus =
  (typeof LateralRaiseEligibilityStatus)[keyof typeof LateralRaiseEligibilityStatus];

export interface LateralRaiseMetricsConfig {
  minVisibility: number;
  minPresence: number;
  minTorsoLengthRatio: number;
  minFrontViewShoulderToTorsoRatio: number;
  maxTorsoInclinationDeg: number;
  minElbowAngleDeg: number;
}

export const DEFAULT_LATERAL_RAISE_METRICS_CONFIG: LateralRaiseMetricsConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  minTorsoLengthRatio: 0.08,
  minFrontViewShoulderToTorsoRatio: 0.35,
  maxTorsoInclinationDeg: 30,
  minElbowAngleDeg: 120,
};

export interface LateralRaisePositionEvaluation {
  status: LateralRaiseEligibilityStatus;
  selectedSide: AnatomicalSide;
  isFrontViewRecommended: boolean;
  upperArmElevationDeg: number | null;
  torsoInclinationDeg: number | null;
  cameraView: CameraView;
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

export function evaluateLateralRaisePosition(
  landmarks: Landmark[] | null,
  frameWidth: number,
  frameHeight: number,
  selectedSide: AnatomicalSide,
  activeElbowAngleDeg: number | null,
  config: Partial<LateralRaiseMetricsConfig> = {},
): LateralRaisePositionEvaluation {
  const cfg: LateralRaiseMetricsConfig = {
    ...DEFAULT_LATERAL_RAISE_METRICS_CONFIG,
    ...config,
  };

  const empty = (
    status: LateralRaiseEligibilityStatus,
    isFrontViewRecommended: boolean,
    cameraView: CameraView,
    reason: string,
  ): LateralRaisePositionEvaluation => ({
    status,
    selectedSide,
    isFrontViewRecommended,
    upperArmElevationDeg: null,
    torsoInclinationDeg: null,
    cameraView,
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
      LateralRaiseEligibilityStatus.CANNOT_ASSESS,
      false,
      CameraView.UNKNOWN,
      'Pose landmarks or frame dimensions unavailable.',
    );
  }

  const isLeft = selectedSide === AnatomicalSide.LEFT;
  const sh = landmarks[isLeft ? LEFT_SHOULDER : RIGHT_SHOULDER];
  const el = landmarks[isLeft ? LEFT_ELBOW : RIGHT_ELBOW];
  const wr = landmarks[isLeft ? LEFT_WRIST : RIGHT_WRIST];
  const hip = landmarks[isLeft ? LEFT_HIP : RIGHT_HIP];

  if (
    !isLmReliable(sh, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(el, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(wr, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(hip, cfg.minVisibility, cfg.minPresence)
  ) {
    return empty(
      LateralRaiseEligibilityStatus.CANNOT_ASSESS,
      false,
      CameraView.UNKNOWN,
      `Selected-side (${selectedSide}) shoulder, elbow, wrist, or hip landmark unavailable.`,
    );
  }

  const shPx: [number, number] = [sh.x * frameWidth, sh.y * frameHeight];
  const elPx: [number, number] = [el.x * frameWidth, el.y * frameHeight];
  const hipPx: [number, number] = [hip.x * frameWidth, hip.y * frameHeight];

  const torsoLenPx = Math.hypot(shPx[0] - hipPx[0], shPx[1] - hipPx[1]);
  if (torsoLenPx < cfg.minTorsoLengthRatio * frameHeight) {
    return empty(
      LateralRaiseEligibilityStatus.CANNOT_ASSESS,
      false,
      CameraView.UNKNOWN,
      'Projected torso length too small to assess lateral raise geometry.',
    );
  }

  const oppSh = landmarks[isLeft ? RIGHT_SHOULDER : LEFT_SHOULDER];
  let cameraView: CameraView = CameraView.FRONT;
  if (isLmReliable(oppSh, cfg.minVisibility, cfg.minPresence)) {
    const shWidthPx = Math.abs(sh.x - oppSh.x) * frameWidth;
    const ratio = shWidthPx / torsoLenPx;
    if (ratio >= cfg.minFrontViewShoulderToTorsoRatio) {
      cameraView = CameraView.FRONT;
    } else if (ratio >= 0.24) {
      cameraView = CameraView.THREE_QUARTER;
    } else {
      cameraView = CameraView.SIDE;
    }
  }

  if (cameraView === CameraView.SIDE) {
    return empty(
      LateralRaiseEligibilityStatus.CANNOT_ASSESS,
      true,
      cameraView,
      'Front camera view recommended for lateral raise tracking; side view foreshortens abduction.',
    );
  }

  const torsoInclinationDeg = calculateTorsoInclinationAngle(hipPx, shPx);
  const upperArmElevationDeg =
    Math.round(calculateAngle(hipPx, shPx, elPx) * 100) / 100;

  const reasons: string[] = [];
  if (torsoInclinationDeg > cfg.maxTorsoInclinationDeg) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) exceeds upright standing range.`,
    );
  }
  if (
    activeElbowAngleDeg !== null &&
    Number.isFinite(activeElbowAngleDeg) &&
    activeElbowAngleDeg < cfg.minElbowAngleDeg
  ) {
    reasons.push(
      `Elbow angle (${activeElbowAngleDeg.toFixed(1)}°) too flexed for lateral raise.`,
    );
  }

  return {
    status:
      reasons.length === 0
        ? LateralRaiseEligibilityStatus.ELIGIBLE
        : LateralRaiseEligibilityStatus.NOT_ELIGIBLE,
    selectedSide,
    isFrontViewRecommended: false,
    upperArmElevationDeg,
    torsoInclinationDeg,
    cameraView,
    reasons,
  };
}
