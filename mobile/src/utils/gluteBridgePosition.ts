/**
 * Preliminary 2D Glute Bridge Position Eligibility Gate (STEP 6.3.1, Task 3).
 *
 * Provisional engineering thresholds only. Projected 2D coordinates do NOT
 * measure actual floor contact, pelvic tilt, or spinal alignment.
 */

import type { Landmark } from '../types/pose.ts';
import { AnatomicalSide } from '../types/exercise.ts';
import {
  LEFT_ANKLE,
  LEFT_HIP,
  LEFT_KNEE,
  LEFT_SHOULDER,
  RIGHT_ANKLE,
  RIGHT_HIP,
  RIGHT_KNEE,
  RIGHT_SHOULDER,
  isLandmarkInFrame,
} from './angles.ts';
import {
  CameraView,
  calculateTorsoInclinationAngle,
} from './torsoInclination.ts';

export const GluteBridgeEligibilityStatus = {
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  CANNOT_ASSESS: 'CANNOT_ASSESS',
} as const;

export type GluteBridgeEligibilityStatus =
  (typeof GluteBridgeEligibilityStatus)[keyof typeof GluteBridgeEligibilityStatus];

export interface GluteBridgePositionConfig {
  minVisibility: number;
  minPresence: number;
  minTorsoInclinationDeg: number;
  maxTorsoInclinationDeg: number;
  minBentKneeDeg: number;
  maxBentKneeDeg: number;
  minBodySpanRatio: number;
}

export const DEFAULT_GLUTE_BRIDGE_POSITION_CONFIG: GluteBridgePositionConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  minTorsoInclinationDeg: 45,
  maxTorsoInclinationDeg: 135,
  minBentKneeDeg: 45,
  maxBentKneeDeg: 135,
  minBodySpanRatio: 0.12,
};

export interface GluteBridgePositionEvaluation {
  status: GluteBridgeEligibilityStatus;
  selectedSide: AnatomicalSide;
  torsoInclinationDeg: number | null;
  kneeAngleDeg: number | null;
  cameraView: CameraView;
  reasons: string[];
}

function isLmValid(lm: Landmark | undefined, minVis: number, minPres: number): lm is Landmark {
  if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  if ((lm.visibility ?? 0) < minVis) return false;
  if (lm.presence !== undefined && lm.presence < minPres) return false;
  return isLandmarkInFrame(lm);
}

export function evaluateGluteBridgePosition(
  landmarks: Landmark[] | null,
  frameWidth: number | null,
  frameHeight: number | null,
  selectedSide: AnatomicalSide,
  selectedKneeAngleDeg: number | null,
  configOverride?: Partial<GluteBridgePositionConfig>,
): GluteBridgePositionEvaluation {
  const cfg = {
    ...DEFAULT_GLUTE_BRIDGE_POSITION_CONFIG,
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
      status: GluteBridgeEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      torsoInclinationDeg: null,
      kneeAngleDeg: selectedKneeAngleDeg,
      cameraView: CameraView.UNKNOWN,
      reasons: ['Missing landmarks or invalid frame dimensions.'],
    };
  }

  const shIdx = selectedSide === AnatomicalSide.LEFT ? LEFT_SHOULDER : RIGHT_SHOULDER;
  const hpIdx = selectedSide === AnatomicalSide.LEFT ? LEFT_HIP : RIGHT_HIP;
  const knIdx = selectedSide === AnatomicalSide.LEFT ? LEFT_KNEE : RIGHT_KNEE;
  const akIdx = selectedSide === AnatomicalSide.LEFT ? LEFT_ANKLE : RIGHT_ANKLE;

  const sh = landmarks[shIdx];
  const hp = landmarks[hpIdx];
  const kn = landmarks[knIdx];
  const ak = landmarks[akIdx];

  if (
    !isLmValid(sh, cfg.minVisibility, cfg.minPresence) ||
    !isLmValid(hp, cfg.minVisibility, cfg.minPresence) ||
    !isLmValid(kn, cfg.minVisibility, cfg.minPresence) ||
    !isLmValid(ak, cfg.minVisibility, cfg.minPresence)
  ) {
    return {
      status: GluteBridgeEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      torsoInclinationDeg: null,
      kneeAngleDeg: selectedKneeAngleDeg,
      cameraView: CameraView.UNKNOWN,
      reasons: ['Required selected-side landmarks (shoulder, hip, knee, ankle) unavailable.'],
    };
  }

  const shPx: [number, number] = [sh.x * frameWidth, sh.y * frameHeight];
  const hpPx: [number, number] = [hp.x * frameWidth, hp.y * frameHeight];
  const knPx: [number, number] = [kn.x * frameWidth, kn.y * frameHeight];
  const akPx: [number, number] = [ak.x * frameWidth, ak.y * frameHeight];

  const bodySpan = Math.hypot(shPx[0] - akPx[0], shPx[1] - akPx[1]);
  if (bodySpan / Math.max(frameWidth, frameHeight) < cfg.minBodySpanRatio) {
    return {
      status: GluteBridgeEligibilityStatus.NOT_ELIGIBLE,
      selectedSide,
      torsoInclinationDeg: null,
      kneeAngleDeg: selectedKneeAngleDeg,
      cameraView: CameraView.FRONT,
      reasons: ['Projected body span too foreshortened; side view recommended.'],
    };
  }

  const torsoInclinationDeg = calculateTorsoInclinationAngle(shPx, hpPx);
  if (
    torsoInclinationDeg < cfg.minTorsoInclinationDeg ||
    torsoInclinationDeg > cfg.maxTorsoInclinationDeg
  ) {
    reasons.push(
      `Torso inclination (${torsoInclinationDeg.toFixed(1)}°) outside supine bridge range.`,
    );
  }

  // In supine bridge, knee is elevated (smaller image Y) relative to ankle
  if (knPx[1] >= akPx[1]) {
    reasons.push('Knee is not elevated above ankle for supine glute bridge.');
  }

  if (selectedKneeAngleDeg === null || !Number.isFinite(selectedKneeAngleDeg)) {
    return {
      status: GluteBridgeEligibilityStatus.CANNOT_ASSESS,
      selectedSide,
      torsoInclinationDeg,
      kneeAngleDeg: null,
      cameraView: CameraView.SIDE,
      reasons: ['Selected knee angle unavailable.'],
    };
  }

  if (
    selectedKneeAngleDeg < cfg.minBentKneeDeg ||
    selectedKneeAngleDeg > cfg.maxBentKneeDeg
  ) {
    reasons.push(
      `Knee angle (${selectedKneeAngleDeg.toFixed(1)}°) outside bent-knee bridge range.`,
    );
  }

  return {
    status:
      reasons.length === 0
        ? GluteBridgeEligibilityStatus.ELIGIBLE
        : GluteBridgeEligibilityStatus.NOT_ELIGIBLE,
    selectedSide,
    torsoInclinationDeg,
    kneeAngleDeg: selectedKneeAngleDeg,
    cameraView: CameraView.SIDE,
    reasons,
  };
}
