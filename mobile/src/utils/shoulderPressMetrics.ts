/**
 * Standing Dumbbell Shoulder Press Geometry & Position Eligibility Utility
 * (STEP 6.3.2, Exercise 1).
 *
 * Uses frame-scaled 2D projected coordinates of selected-side MediaPipe landmarks:
 * - Shoulder (11/12), Elbow (13/14), Wrist (15/16), Hip (23/24).
 *
 * Important 2D limitations:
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

export const ShoulderPressEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type ShoulderPressEligibilityStatus =
  (typeof ShoulderPressEligibilityStatus)[keyof typeof ShoulderPressEligibilityStatus];

export interface ShoulderPressMetricsConfig {
  minVisibility: number;
  minPresence: number;
  minTorsoLengthRatio: number;
  maxTorsoInclinationDeg: number;
}

export const DEFAULT_SHOULDER_PRESS_METRICS_CONFIG: ShoulderPressMetricsConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  minTorsoLengthRatio: 0.08,
  maxTorsoInclinationDeg: 30,
};

export interface ShoulderPressPositionEvaluation {
  status: ShoulderPressEligibilityStatus;
  selectedSide: AnatomicalSide;
  upperArmElevationDeg: number | null;
  wristRelativeHeightRatio: number | null;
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

export function evaluateShoulderPressPosition(
  landmarks: Landmark[] | null,
  frameWidth: number,
  frameHeight: number,
  selectedSide: AnatomicalSide,
  config: Partial<ShoulderPressMetricsConfig> = {},
): ShoulderPressPositionEvaluation {
  const cfg: ShoulderPressMetricsConfig = {
    ...DEFAULT_SHOULDER_PRESS_METRICS_CONFIG,
    ...config,
  };

  const empty = (
    status: ShoulderPressEligibilityStatus,
    reason: string,
  ): ShoulderPressPositionEvaluation => ({
    status,
    selectedSide,
    upperArmElevationDeg: null,
    wristRelativeHeightRatio: null,
    torsoInclinationDeg: null,
    cameraView: CameraView.UNKNOWN,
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
      ShoulderPressEligibilityStatus.CANNOT_ASSESS,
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
      ShoulderPressEligibilityStatus.CANNOT_ASSESS,
      `Selected-side (${selectedSide}) shoulder, elbow, wrist, or hip landmark unavailable.`,
    );
  }

  const shPx: [number, number] = [sh.x * frameWidth, sh.y * frameHeight];
  const elPx: [number, number] = [el.x * frameWidth, el.y * frameHeight];
  const wrPx: [number, number] = [wr.x * frameWidth, wr.y * frameHeight];
  const hipPx: [number, number] = [hip.x * frameWidth, hip.y * frameHeight];

  const torsoLenPx = Math.hypot(shPx[0] - hipPx[0], shPx[1] - hipPx[1]);
  if (torsoLenPx < cfg.minTorsoLengthRatio * frameHeight) {
    return empty(
      ShoulderPressEligibilityStatus.CANNOT_ASSESS,
      'Projected torso length too small to assess shoulder press geometry.',
    );
  }

  // Classify camera view from shoulder separation if opposite shoulder is visible
  const oppSh = landmarks[isLeft ? RIGHT_SHOULDER : LEFT_SHOULDER];
  let cameraView: CameraView = CameraView.FRONT;
  if (isLmReliable(oppSh, cfg.minVisibility, cfg.minPresence)) {
    const shWidthPx = Math.abs(sh.x - oppSh.x) * frameWidth;
    const ratio = shWidthPx / torsoLenPx;
    if (ratio >= 0.42) {
      cameraView = CameraView.FRONT;
    } else if (ratio >= 0.24) {
      cameraView = CameraView.THREE_QUARTER;
    } else {
      cameraView = CameraView.SIDE;
    }
  }

  const torsoInclinationDeg = calculateTorsoInclinationAngle(hipPx, shPx);
  // Shoulder abduction/elevation angle: hip -> shoulder -> elbow (0 deg = down, 180 deg = straight up)
  const upperArmElevationDeg =
    Math.round(calculateAngle(hipPx, shPx, elPx) * 100) / 100;
  // Positive when wrist is above shoulder in image coordinates (y increases downward)
  const wristRelativeHeightRatio =
    Math.round(((shPx[1] - wrPx[1]) / torsoLenPx) * 1000) / 1000;

  const reasons: string[] = [];
  if (torsoInclinationDeg > cfg.maxTorsoInclinationDeg) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) exceeds upright standing range.`,
    );
  }

  return {
    status:
      reasons.length === 0
        ? ShoulderPressEligibilityStatus.ELIGIBLE
        : ShoulderPressEligibilityStatus.NOT_ELIGIBLE,
    selectedSide,
    upperArmElevationDeg,
    wristRelativeHeightRatio,
    torsoInclinationDeg,
    cameraView,
    reasons,
  };
}
