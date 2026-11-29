/**
 * Reusable 2D Torso Inclination Calculation and Camera-View Diagnostics for MediaPipe Pose.
 *
 * Calculates the 2D inclination angle (in degrees, 0° = vertical upright) of the
 * shoulder-to-hip torso vector relative to the camera image's vertical axis.
 *
 * Evaluates camera viewpoint (SIDE, THREE_QUARTER, FRONT) and conservatively flags
 * measurements as unreliable when monocular 2D projection cannot support meaningful
 * sagittal plane interpretation (e.g., pure frontal view).
 */

import type { Landmark } from '../types/pose';
import type { AngleSmoother } from './smoothing';

export type Point2D = [number, number];

export function isLandmarkInFrame(lm: Landmark, margin: number = 0.0): boolean {
  return (
    lm.x >= -margin &&
    lm.x <= 1.0 + margin &&
    lm.y >= -margin &&
    lm.y <= 1.0 + margin
  );
}

// MediaPipe landmark indices
export const LEFT_SHOULDER = 11;
export const RIGHT_SHOULDER = 12;
export const LEFT_HIP = 23;
export const RIGHT_HIP = 24;

export const CameraView = {
  SIDE: 'SIDE',
  THREE_QUARTER: 'THREE_QUARTER',
  FRONT: 'FRONT',
  UNKNOWN: 'UNKNOWN',
} as const;

export type CameraView = (typeof CameraView)[keyof typeof CameraView];

export interface TorsoInclinationResult {
  rawAngle: number | null;
  smoothedAngle: number | null;
  cameraView: CameraView;
  isReliable: boolean;
  reasons: string[];
  source: 'both' | 'left' | 'right' | 'none';
  shoulderPx: Point2D | null;
  hipPx: Point2D | null;
}

export interface TorsoClassifierConfig {
  minVisibility: number;
  minPresence: number;
  sideViewThresholdRatio: number; // shoulder_width / torso_length < 0.28 => SIDE view
  threeQuarterThresholdRatio: number; // shoulder_width / torso_length < 0.65 => 45-degree view
  minTorsoLengthRatio: number; // torso_length / frame_width >= 0.05
}

export const DEFAULT_TORSO_CONFIG: TorsoClassifierConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  sideViewThresholdRatio: 0.28,
  threeQuarterThresholdRatio: 0.65,
  minTorsoLengthRatio: 0.05,
};

/**
 * Calculate the 2D inclination angle (in degrees) of a vector from hip to shoulder
 * relative to the upward vertical axis (0, -1).
 *
 * @param hipPx [x, y] coordinates of the hip in pixels
 * @param shoulderPx [x, y] coordinates of the shoulder in pixels
 * @returns Angle in degrees [0.0, 180.0]. 0° = vertical upright.
 */
export function calculateTorsoInclinationAngle(
  hipPx: Point2D,
  shoulderPx: Point2D
): number {
  // Vector from hip pointing upward toward shoulder
  const vx = shoulderPx[0] - hipPx[0];
  const vy = shoulderPx[1] - hipPx[1];

  const length = Math.hypot(vx, vy);
  if (length <= 1e-6) {
    return 0.0;
  }

  // Upward vertical unit vector in image coordinates (where y=0 is top): u = [0, -1]
  // Dot product: v . u = -vy = (hipPx[1] - shoulderPx[1])
  // cos(theta) = (v . u) / length = (hipPx[1] - shoulderPx[1]) / length
  let cosTheta = (hipPx[1] - shoulderPx[1]) / length;
  cosTheta = Math.max(-1.0, Math.min(1.0, cosTheta));

  return (Math.acos(cosTheta) * 180.0) / Math.PI;
}

/**
 * Measure torso inclination and assess camera view perspective.
 */
export function measureTorsoInclination(
  pose: Landmark[],
  frameWidth: number,
  frameHeight: number,
  smoother?: AngleSmoother,
  config: Partial<TorsoClassifierConfig> = {}
): TorsoInclinationResult {
  const cfg = { ...DEFAULT_TORSO_CONFIG, ...config };

  if (!pose || pose.length < 33 || frameWidth <= 0 || frameHeight <= 0) {
    if (smoother) smoother.reset('Torso');
    return {
      rawAngle: null,
      smoothedAngle: null,
      cameraView: CameraView.UNKNOWN,
      isReliable: false,
      reasons: ['tracking loss'],
      source: 'none',
      shoulderPx: null,
      hipPx: null,
    };
  }

  const lSh = pose[LEFT_SHOULDER];
  const rSh = pose[RIGHT_SHOULDER];
  const lHip = pose[LEFT_HIP];
  const rHip = pose[RIGHT_HIP];

  const isLmValid = (lm: Landmark | undefined): boolean => {
    if (!lm) return false;
    const vis = lm.visibility ?? 1.0;
    const pres = lm.presence ?? 1.0;
    return vis >= cfg.minVisibility && pres >= cfg.minPresence && isLandmarkInFrame(lm);
  };

  const leftValid = isLmValid(lSh) && isLmValid(lHip);
  const rightValid = isLmValid(rSh) && isLmValid(rHip);

  if (!leftValid && !rightValid) {
    if (smoother) smoother.reset('Torso');
    return {
      rawAngle: null,
      smoothedAngle: null,
      cameraView: CameraView.UNKNOWN,
      isReliable: false,
      reasons: ['low visibility or out of frame'],
      source: 'none',
      shoulderPx: null,
      hipPx: null,
    };
  }

  const toPx = (lm: Landmark): Point2D => [lm.x * frameWidth, lm.y * frameHeight];

  let source: 'both' | 'left' | 'right' = 'both';
  let shoulderPx: Point2D;
  let hipPx: Point2D;
  let cameraView: CameraView = CameraView.UNKNOWN;
  const reasons: string[] = [];

  if (leftValid && rightValid) {
    source = 'both';
    const lShPx = toPx(lSh);
    const rShPx = toPx(rSh);
    const lHipPx = toPx(lHip);
    const rHipPx = toPx(rHip);

    // Midpoints
    shoulderPx = [0.5 * (lShPx[0] + rShPx[0]), 0.5 * (lShPx[1] + rShPx[1])];
    hipPx = [0.5 * (lHipPx[0] + rHipPx[0]), 0.5 * (lHipPx[1] + rHipPx[1])];

    const shoulderWidthPx = Math.hypot(lShPx[0] - rShPx[0], lShPx[1] - rShPx[1]);
    const torsoLengthPx = Math.hypot(shoulderPx[0] - hipPx[0], shoulderPx[1] - hipPx[1]);

    if (torsoLengthPx < frameWidth * cfg.minTorsoLengthRatio) {
      reasons.push('foreshortened');
    }

    const ratio = torsoLengthPx > 1e-4 ? shoulderWidthPx / torsoLengthPx : 1.0;

    if (ratio < cfg.sideViewThresholdRatio) {
      cameraView = CameraView.SIDE;
    } else if (ratio < cfg.threeQuarterThresholdRatio) {
      cameraView = CameraView.THREE_QUARTER;
    } else {
      cameraView = CameraView.FRONT;
      // In pure frontal view, sagittal forward lean happens along Z-axis (orthogonal to camera)
      // and cannot be reliably measured in 2D without 3D depth sensors.
      reasons.push('frontal view: sagittal inclination cannot be measured in 2D');
    }
  } else if (leftValid) {
    source = 'left';
    cameraView = CameraView.SIDE;
    shoulderPx = toPx(lSh);
    hipPx = toPx(lHip);

    const torsoLengthPx = Math.hypot(shoulderPx[0] - hipPx[0], shoulderPx[1] - hipPx[1]);
    if (torsoLengthPx < frameWidth * cfg.minTorsoLengthRatio) {
      reasons.push('foreshortened');
    }
  } else {
    source = 'right';
    cameraView = CameraView.SIDE;
    shoulderPx = toPx(rSh);
    hipPx = toPx(rHip);

    const torsoLengthPx = Math.hypot(shoulderPx[0] - hipPx[0], shoulderPx[1] - hipPx[1]);
    if (torsoLengthPx < frameWidth * cfg.minTorsoLengthRatio) {
      reasons.push('foreshortened');
    }
  }

  const rawAngle = calculateTorsoInclinationAngle(hipPx, shoulderPx);
  const isReliable = reasons.length === 0;

  let smoothedAngle: number | null = null;
  if (smoother) {
    if (isReliable) {
      smoothedAngle = smoother.update('Torso', rawAngle);
    } else {
      smoother.reset('Torso');
    }
  }

  return {
    rawAngle,
    smoothedAngle,
    cameraView,
    isReliable,
    reasons,
    source,
    shoulderPx: [Math.trunc(shoulderPx[0]), Math.trunc(shoulderPx[1])],
    hipPx: [Math.trunc(hipPx[0]), Math.trunc(hipPx[1])],
  };
}
