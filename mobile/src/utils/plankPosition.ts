/**
 * Preliminary 2D Forearm Plank Position Eligibility Gate (STEP 6.3.1, Task 2).
 *
 * Provisional engineering thresholds only — NOT validated technique or safety
 * criteria. Projected 2D coordinates cannot verify physical floor contact,
 * spinal alignment, or injury safety.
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
  isLandmarkInFrame,
} from './angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from './torsoInclination.ts';

export const PlankEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type PlankEligibilityStatus =
  (typeof PlankEligibilityStatus)[keyof typeof PlankEligibilityStatus];

export interface PlankPositionConfig {
  minVisibility: number;
  minPresence: number;
  minTorsoInclinationDeg: number;
  maxTorsoInclinationDeg: number;
  minBodyInclinationDeg: number;
  maxBodyInclinationDeg: number;
  minForearmElbowDeg: number;
  maxForearmElbowDeg: number;
  minBodySpanRatio: number;
}

export const DEFAULT_PLANK_POSITION_CONFIG: PlankPositionConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  minTorsoInclinationDeg: 55,
  maxTorsoInclinationDeg: 125,
  minBodyInclinationDeg: 55,
  maxBodyInclinationDeg: 125,
  minForearmElbowDeg: 50,
  maxForearmElbowDeg: 130,
  minBodySpanRatio: 0.12,
};

export interface PlankPositionEvaluation {
  status: PlankEligibilityStatus;
  selectedSide: AnatomicalSide;
  torsoInclinationDeg: number | null;
  bodyInclinationDeg: number | null;
  elbowAngleDeg: number | null;
  cameraView: CameraView;
  reasons: string[];
}

function getSideIndices(side: AnatomicalSide) {
  return side === AnatomicalSide.LEFT
    ? {
        shoulder: LEFT_SHOULDER,
        elbow: LEFT_ELBOW,
        wrist: LEFT_WRIST,
        hip: LEFT_HIP,
        knee: LEFT_KNEE,
        ankle: LEFT_ANKLE,
      }
    : {
        shoulder: RIGHT_SHOULDER,
        elbow: RIGHT_ELBOW,
        wrist: RIGHT_WRIST,
        hip: RIGHT_HIP,
        knee: RIGHT_KNEE,
        ankle: RIGHT_ANKLE,
      };
}

function isLmValid(
  lm: Landmark | undefined,
  minVis: number,
  minPres: number,
): lm is Landmark {
  if (!lm) return false;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  if ((lm.visibility ?? 0) < minVis) return false;
  if (lm.presence !== undefined && lm.presence < minPres) return false;
  return isLandmarkInFrame(lm);
}

export function evaluatePlankPosition(
  landmarks: Landmark[] | null,
  frameWidth: number | null,
  frameHeight: number | null,
  selectedSide: AnatomicalSide,
  selectedElbowAngleDeg: number | null,
  configOverride?: Partial<PlankPositionConfig>,
): PlankPositionEvaluation {
  const cfg: PlankPositionConfig = {
    ...DEFAULT_PLANK_POSITION_CONFIG,
    ...(configOverride ?? {}),
  };
  const reasons: string[] = [];

  if (
    !landmarks ||
    landmarks.length < 29 ||
    !frameWidth ||
    !frameHeight ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return {
      status: PlankEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      torsoInclinationDeg: null,
      bodyInclinationDeg: null,
      elbowAngleDeg: selectedElbowAngleDeg,
      cameraView: CameraView.UNKNOWN,
      reasons: ['Missing landmarks or invalid frame dimensions.'],
    };
  }

  const idx = getSideIndices(selectedSide);
  const sh = landmarks[idx.shoulder];
  const el = landmarks[idx.elbow];
  const hp = landmarks[idx.hip];
  const ak = landmarks[idx.ankle];

  if (
    !isLmValid(sh, cfg.minVisibility, cfg.minPresence) ||
    !isLmValid(el, cfg.minVisibility, cfg.minPresence) ||
    !isLmValid(hp, cfg.minVisibility, cfg.minPresence) ||
    !isLmValid(ak, cfg.minVisibility, cfg.minPresence)
  ) {
    return {
      status: PlankEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      torsoInclinationDeg: null,
      bodyInclinationDeg: null,
      elbowAngleDeg: selectedElbowAngleDeg,
      cameraView: CameraView.UNKNOWN,
      reasons: ['Required selected-side landmarks (shoulder, elbow, hip, ankle) unavailable.'],
    };
  }

  const shPx: [number, number] = [sh.x * frameWidth, sh.y * frameHeight];
  const elPx: [number, number] = [el.x * frameWidth, el.y * frameHeight];
  const hpPx: [number, number] = [hp.x * frameWidth, hp.y * frameHeight];
  const akPx: [number, number] = [ak.x * frameWidth, ak.y * frameHeight];

  const bodySpanPx = Math.hypot(shPx[0] - akPx[0], shPx[1] - akPx[1]);
  const maxDim = Math.max(frameWidth, frameHeight);
  if (bodySpanPx / maxDim < cfg.minBodySpanRatio) {
    return {
      status: PlankEligibilityStatus.NOT_ELIGIBLE,
      selectedSide,
      torsoInclinationDeg: null,
      bodyInclinationDeg: null,
      elbowAngleDeg: selectedElbowAngleDeg,
      cameraView: CameraView.FRONT,
      reasons: ['Projected body span too foreshortened; side camera view required.'],
    };
  }

  const torsoInclinationDeg = calculateTorsoInclinationAngle(shPx, hpPx);
  const bodyInclinationDeg = calculateTorsoInclinationAngle(shPx, akPx);

  if (
    torsoInclinationDeg < cfg.minTorsoInclinationDeg ||
    torsoInclinationDeg > cfg.maxTorsoInclinationDeg
  ) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) outside horizontal plank range.`,
    );
  }
  if (
    bodyInclinationDeg < cfg.minBodyInclinationDeg ||
    bodyInclinationDeg > cfg.maxBodyInclinationDeg
  ) {
    reasons.push(
      `Body line inclination (${bodyInclinationDeg.toFixed(1)}°) outside horizontal plank range.`,
    );
  }

  // Elbow should be below shoulder in image space (Y increases downward) for prone forearm support
  if (elPx[1] <= shPx[1]) {
    reasons.push('Selected elbow is not positioned below shoulder for forearm plank.');
  }

  if (selectedElbowAngleDeg === null || !Number.isFinite(selectedElbowAngleDeg)) {
    return {
      status: PlankEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      torsoInclinationDeg,
      bodyInclinationDeg,
      elbowAngleDeg: null,
      cameraView: CameraView.SIDE,
      reasons: ['Selected elbow angle unavailable.'],
    };
  }

  if (
    selectedElbowAngleDeg < cfg.minForearmElbowDeg ||
    selectedElbowAngleDeg > cfg.maxForearmElbowDeg
  ) {
    reasons.push(
      `Selected elbow angle (${selectedElbowAngleDeg.toFixed(1)}°) outside forearm plank range (${cfg.minForearmElbowDeg}°–${cfg.maxForearmElbowDeg}°).`,
    );
  }

  return {
    status:
      reasons.length === 0
        ? PlankEligibilityStatus.ELIGIBLE
        : PlankEligibilityStatus.NOT_ELIGIBLE,
    selectedSide,
    torsoInclinationDeg,
    bodyInclinationDeg,
    elbowAngleDeg: selectedElbowAngleDeg,
    cameraView: CameraView.SIDE,
    reasons,
  };
}
