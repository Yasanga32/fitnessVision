/**
 * Standing Calf Raise Position Eligibility & Foot-Relative Elevation Utility
 * (STEP 6.3.1c, Task 2).
 *
 * Uses frame-scaled 2D projected coordinates of MediaPipe landmarks:
 * - Shoulder (11/12), Hip (23/24), Knee (25/26), Ankle (27/28),
 *   Heel (29/30), Foot Index (31/32).
 *
 * Important 2D limitations:
 * - Measures projected heel elevation relative to foot length in image space.
 * - Cannot verify actual floor contact, plantarflexion torque, or exercise safety.
 * - All thresholds are configurable, provisional engineering defaults pending
 *   physical device validation.
 */

import { AnatomicalSide } from '../types/exercise.ts';
import type { Landmark } from '../types/pose.ts';
import {
  LEFT_ANKLE,
  LEFT_HIP,
  LEFT_KNEE,
  LEFT_SHOULDER,
  RIGHT_ANKLE,
  RIGHT_HIP,
  RIGHT_KNEE,
  RIGHT_SHOULDER,
  calculateAngle,
  isLandmarkInFrame,
} from './angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from './torsoInclination.ts';

export const LEFT_HEEL = 29;
export const RIGHT_HEEL = 30;
export const LEFT_FOOT_INDEX = 31;
export const RIGHT_FOOT_INDEX = 32;

export const CalfRaiseEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type CalfRaiseEligibilityStatus =
  (typeof CalfRaiseEligibilityStatus)[keyof typeof CalfRaiseEligibilityStatus];

export interface CalfRaisePositionConfig {
  minVisibility: number;
  minPresence: number;
  maxTorsoInclinationDeg: number;
  minKneeAngleDeg: number;
  minFootLengthToLegRatio: number;
  sideViewShoulderRatioMax: number;
}

export const DEFAULT_CALF_RAISE_POSITION_CONFIG: CalfRaisePositionConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  maxTorsoInclinationDeg: 35,
  minKneeAngleDeg: 145,
  minFootLengthToLegRatio: 0.06,
  sideViewShoulderRatioMax: 0.35,
};

export interface CalfRaisePositionEvaluation {
  status: CalfRaiseEligibilityStatus;
  selectedSide: AnatomicalSide;
  footLandmarksUnavailable: boolean;
  heelElevationRatio: number | null;
  footPitchDeg: number | null;
  torsoInclinationDeg: number | null;
  kneeAngleDeg: number | null;
  footLengthPx: number | null;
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

export function evaluateCalfRaisePosition(
  landmarks: Landmark[] | null,
  frameWidth: number,
  frameHeight: number,
  selectedSide: AnatomicalSide,
  config: Partial<CalfRaisePositionConfig> = {},
): CalfRaisePositionEvaluation {
  const cfg: CalfRaisePositionConfig = {
    ...DEFAULT_CALF_RAISE_POSITION_CONFIG,
    ...config,
  };

  const empty = (
    status: CalfRaiseEligibilityStatus,
    footLandmarksUnavailable: boolean,
    reason: string,
  ): CalfRaisePositionEvaluation => ({
    status,
    selectedSide,
    footLandmarksUnavailable,
    heelElevationRatio: null,
    footPitchDeg: null,
    torsoInclinationDeg: null,
    kneeAngleDeg: null,
    footLengthPx: null,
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
      CalfRaiseEligibilityStatus.CANNOT_ASSESS,
      true,
      'Pose landmarks or frame dimensions unavailable.',
    );
  }

  const isLeft = selectedSide === AnatomicalSide.LEFT;
  const sh = landmarks[isLeft ? LEFT_SHOULDER : RIGHT_SHOULDER];
  const hip = landmarks[isLeft ? LEFT_HIP : RIGHT_HIP];
  const knee = landmarks[isLeft ? LEFT_KNEE : RIGHT_KNEE];
  const ankle = landmarks[isLeft ? LEFT_ANKLE : RIGHT_ANKLE];
  const heel = landmarks[isLeft ? LEFT_HEEL : RIGHT_HEEL];
  const footIndex = landmarks[isLeft ? LEFT_FOOT_INDEX : RIGHT_FOOT_INDEX];

  const heelOk = isLmReliable(heel, cfg.minVisibility, cfg.minPresence);
  const footIndexOk = isLmReliable(footIndex, cfg.minVisibility, cfg.minPresence);
  const ankleOk = isLmReliable(ankle, cfg.minVisibility, cfg.minPresence);

  if (!heelOk || !footIndexOk || !ankleOk) {
    return empty(
      CalfRaiseEligibilityStatus.CANNOT_ASSESS,
      true,
      `Selected-side (${selectedSide}) foot/ankle landmarks unavailable.`,
    );
  }

  if (
    !isLmReliable(sh, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(hip, cfg.minVisibility, cfg.minPresence) ||
    !isLmReliable(knee, cfg.minVisibility, cfg.minPresence)
  ) {
    return empty(
      CalfRaiseEligibilityStatus.CANNOT_ASSESS,
      false,
      `Selected-side (${selectedSide}) shoulder, hip, or knee landmark unavailable.`,
    );
  }

  const shPx: [number, number] = [sh.x * frameWidth, sh.y * frameHeight];
  const hipPx: [number, number] = [hip.x * frameWidth, hip.y * frameHeight];
  const kneePx: [number, number] = [knee.x * frameWidth, knee.y * frameHeight];
  const anklePx: [number, number] = [ankle.x * frameWidth, ankle.y * frameHeight];
  const heelPx: [number, number] = [heel.x * frameWidth, heel.y * frameHeight];
  const footIndexPx: [number, number] = [
    footIndex.x * frameWidth,
    footIndex.y * frameHeight,
  ];

  // Estimate camera view from shoulder separation vs torso length if opposite shoulder is visible
  const oppSh = landmarks[isLeft ? RIGHT_SHOULDER : LEFT_SHOULDER];
  const torsoLen = Math.max(1, Math.hypot(shPx[0] - hipPx[0], shPx[1] - hipPx[1]));
  let cameraView: CameraView = CameraView.SIDE;
  if (isLmReliable(oppSh, cfg.minVisibility, cfg.minPresence)) {
    const shWidthPx = Math.abs(sh.x - oppSh.x) * frameWidth;
    const ratio = shWidthPx / torsoLen;
    if (ratio >= 0.65) {
      cameraView = CameraView.FRONT;
    } else if (ratio >= cfg.sideViewShoulderRatioMax) {
      cameraView = CameraView.THREE_QUARTER;
    } else {
      cameraView = CameraView.SIDE;
    }
  }

  const torsoInclinationDeg = calculateTorsoInclinationAngle(hipPx, shPx);
  const kneeAngleDeg = calculateAngle(hipPx, kneePx, anklePx);
  const legLengthPx = Math.max(
    1,
    Math.hypot(anklePx[0] - hipPx[0], anklePx[1] - hipPx[1]),
  );
  const footLengthPx = Math.hypot(
    footIndexPx[0] - heelPx[0],
    footIndexPx[1] - heelPx[1],
  );

  if (footLengthPx < cfg.minFootLengthToLegRatio * legLengthPx) {
    return {
      status: CalfRaiseEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      footLandmarksUnavailable: true,
      heelElevationRatio: null,
      footPitchDeg: null,
      torsoInclinationDeg,
      kneeAngleDeg,
      footLengthPx,
      cameraView,
      reasons: [
        'Projected foot length is too foreshortened to assess heel elevation reliably; side view recommended.',
      ],
    };
  }

  // Positive when heel rises above foot index in image coordinates (y increases downward)
  const heelLiftPx = footIndexPx[1] - heelPx[1];
  const heelElevationRatio =
    Math.round((heelLiftPx / footLengthPx) * 10000) / 10000;
  const footDx = Math.max(1e-6, Math.abs(footIndexPx[0] - heelPx[0]));
  const footPitchDeg =
    Math.round(((Math.atan2(heelLiftPx, footDx) * 180) / Math.PI) * 100) / 100;

  const reasons: string[] = [];
  if (torsoInclinationDeg > cfg.maxTorsoInclinationDeg) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) exceeds upright standing range.`,
    );
  }
  if (kneeAngleDeg < cfg.minKneeAngleDeg) {
    reasons.push(
      `Knee angle (${kneeAngleDeg.toFixed(1)}°) too flexed for standing calf raise.`,
    );
  }
  // Ensure foot is below hip (standing orientation, not supine/inverted)
  if (anklePx[1] <= hipPx[1]) {
    reasons.push('Ankle is not below hip; standing posture not recognized.');
  }

  return {
    status:
      reasons.length === 0
        ? CalfRaiseEligibilityStatus.ELIGIBLE
        : CalfRaiseEligibilityStatus.NOT_ELIGIBLE,
    selectedSide,
    footLandmarksUnavailable: false,
    heelElevationRatio,
    footPitchDeg,
    torsoInclinationDeg,
    kneeAngleDeg,
    footLengthPx: Math.round(footLengthPx * 10) / 10,
    cameraView,
    reasons,
  };
}
