/**
 * Non-destructive Aspect-Ratio-Aware Feature Preprocessing Foundation
 * (STEP 6.2.1 / audited in STEP 6.2.1a, Task 7).
 *
 * Coordinate Transformation & Normalization Equations:
 * 1. Aspect-ratio projection to common Euclidean pixel units (when W > 0, H > 0):
 *      x_px = x * W
 *      y_px = y * H
 *      z_px = z * W   (per MediaPipe Pose convention, Z shares X scale; negative Z preserved)
 *    (Falls back to normalized units with `coordinateSpaceUsed = 'normalized_fallback'`
 *     only if frame dimensions are missing.)
 * 2. Body-relative centering:
 *      Anchor A = midpoint(L_HIP, R_HIP) if available, else midpoint(L_SHOULDER, R_SHOULDER).
 * 3. Isotropic scale normalization (single scalar S applied equally to X, Y, Z):
 *      S = ||midpoint(shoulders) - midpoint(hips)||_2  (preferred: torso_length)
 *      or S = ||L_SHOULDER - R_SHOULDER||_2            (fallback: shoulder_width)
 *      x_norm = (x_px - A_x) / S
 *      y_norm = (y_px - A_y) / S
 *      z_norm = z_px / S
 *    Degenerate scale (S < MIN_SCALE_EPSILON) safely sets `scaleValid = false`
 *    and preserves `null` normalized coordinates.
 * 4. Original collected `DatasetSequence.frames` are NEVER mutated.
 */

import type { JointKey } from '../utils/angles.ts';
import type {
  DatasetCoordinateConvention,
  DatasetLandmark,
  DatasetPoseFrame,
  DatasetSequence,
} from '../types/dataset.ts';

const LEFT_SHOULDER_IDX = 11;
const RIGHT_SHOULDER_IDX = 12;
const LEFT_HIP_IDX = 23;
const RIGHT_HIP_IDX = 24;
const TOTAL_MEDIAPIPE_LANDMARKS = 33;
const MIN_SCALE_EPSILON = 1e-4;

export const ORDERED_JOINT_KEYS: readonly JointKey[] = [
  'L-Elb',
  'R-Elb',
  'L-Hip',
  'R-Hip',
  'L-Knee',
  'R-Knee',
];

export interface NormalizedLandmarkPoint {
  index: number;
  x: number | null;
  y: number | null;
  z: number | null;
}

export interface PreprocessedPoseFrame {
  frameIndex: number;
  timestampMs: number;
  coordinateSpaceUsed: 'pixel_aspect_corrected' | 'normalized_fallback';
  aspectRatio: number | null;
  anchorSource: 'hip_midpoint' | 'shoulder_midpoint' | 'none';
  scaleSource: 'torso_length' | 'shoulder_width' | 'none';
  scaleValue: number | null;
  scaleValid: boolean;
  normalizedLandmarks: NormalizedLandmarkPoint[];
  /** Length 33 binary mask: 1 = valid normalized landmark, 0 = missing/invalid. */
  landmarkMask: (0 | 1)[];
  /** Ordered `[L-Elb, R-Elb, L-Hip, R-Hip, L-Knee, R-Knee]` smoothed angles (deg or null). */
  jointAnglesDeg: (number | null)[];
  /** Length 6 binary mask: 1 = reliable angle available, 0 = missing/unreliable. */
  jointAngleMask: (0 | 1)[];
  /** Optional angular velocities (deg/sec) aligned to `ORDERED_JOINT_KEYS`. */
  jointAngularVelocityDegPerSec: (number | null)[];
}

export interface PreprocessedSequenceResult {
  recordingId: string;
  coordinateConvention: DatasetCoordinateConvention;
  orderedJointKeys: readonly JointKey[];
  frames: PreprocessedPoseFrame[];
}

function getProjectedValidLandmark(
  landmarks: readonly DatasetLandmark[] | null,
  idx: number,
  minVisibility: number,
  scaleX: number,
  scaleY: number,
): { x: number; y: number; z: number | null } | null {
  if (!landmarks) return null;
  const lm = landmarks[idx];
  if (!lm || lm.x === null || lm.y === null) return null;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
  if (lm.visibility !== null && lm.visibility < minVisibility) return null;
  const zVal =
    lm.z !== null && Number.isFinite(lm.z) ? lm.z * scaleX : null;
  return {
    x: lm.x * scaleX,
    y: lm.y * scaleY,
    z: zVal,
  };
}

function midpoint(
  a: { x: number; y: number } | null,
  b: { x: number; y: number } | null,
): { x: number; y: number } | null {
  if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return a ?? b;
}

function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Produces aspect-ratio-corrected, isotropically normalized body-relative
 * features + explicit missing-value masks without mutating `sequence`.
 */
export function preprocessDatasetSequence(
  sequence: DatasetSequence,
  options: {
    minVisibility?: number;
    maxVelocityGapSec?: number;
  } = {},
): PreprocessedSequenceResult {
  const minVisibility = options.minVisibility ?? 0.5;
  const maxVelocityGapSec = options.maxVelocityGapSec ?? 0.5;

  const orderedFrames: DatasetPoseFrame[] = [...sequence.frames].sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );

  const outputFrames: PreprocessedPoseFrame[] = [];

  for (let i = 0; i < orderedFrames.length; i++) {
    const f = orderedFrames[i];
    const hasDims =
      f.frameWidth !== null &&
      f.frameHeight !== null &&
      Number.isFinite(f.frameWidth) &&
      Number.isFinite(f.frameHeight) &&
      f.frameWidth > 0 &&
      f.frameHeight > 0;

    const scaleX = hasDims ? f.frameWidth! : 1.0;
    const scaleY = hasDims ? f.frameHeight! : 1.0;
    const coordinateSpaceUsed: 'pixel_aspect_corrected' | 'normalized_fallback' =
      hasDims ? 'pixel_aspect_corrected' : 'normalized_fallback';
    const aspectRatio = hasDims
      ? Math.round((f.frameWidth! / f.frameHeight!) * 10000) / 10000
      : null;

    const lSh = getProjectedValidLandmark(
      f.landmarks,
      LEFT_SHOULDER_IDX,
      minVisibility,
      scaleX,
      scaleY,
    );
    const rSh = getProjectedValidLandmark(
      f.landmarks,
      RIGHT_SHOULDER_IDX,
      minVisibility,
      scaleX,
      scaleY,
    );
    const lHip = getProjectedValidLandmark(
      f.landmarks,
      LEFT_HIP_IDX,
      minVisibility,
      scaleX,
      scaleY,
    );
    const rHip = getProjectedValidLandmark(
      f.landmarks,
      RIGHT_HIP_IDX,
      minVisibility,
      scaleX,
      scaleY,
    );

    const shMid = midpoint(lSh, rSh);
    const hipMid = midpoint(lHip, rHip);

    let anchor: { x: number; y: number } | null = null;
    let anchorSource: 'hip_midpoint' | 'shoulder_midpoint' | 'none' = 'none';
    if (hipMid) {
      anchor = hipMid;
      anchorSource = 'hip_midpoint';
    } else if (shMid) {
      anchor = shMid;
      anchorSource = 'shoulder_midpoint';
    }

    // Isotropic scale in common Euclidean units (torso length preferred, shoulder width fallback)
    const minScale = hasDims ? MIN_SCALE_EPSILON * Math.max(scaleX, scaleY) : MIN_SCALE_EPSILON;
    let scaleValue: number | null = null;
    let scaleSource: 'torso_length' | 'shoulder_width' | 'none' = 'none';
    if (shMid && hipMid) {
      const torsoLen = dist2D(shMid, hipMid);
      if (Number.isFinite(torsoLen) && torsoLen >= minScale) {
        scaleValue = torsoLen;
        scaleSource = 'torso_length';
      }
    }
    if (scaleValue === null && lSh && rSh) {
      const shWidth = dist2D(lSh, rSh);
      if (Number.isFinite(shWidth) && shWidth >= minScale) {
        scaleValue = shWidth;
        scaleSource = 'shoulder_width';
      }
    }

    const scaleValid = anchor !== null && scaleValue !== null;
    const normalizedLandmarks: NormalizedLandmarkPoint[] = [];
    const landmarkMask: (0 | 1)[] = [];

    for (let idx = 0; idx < TOTAL_MEDIAPIPE_LANDMARKS; idx++) {
      const validLm = getProjectedValidLandmark(
        f.landmarks,
        idx,
        minVisibility,
        scaleX,
        scaleY,
      );
      if (scaleValid && validLm && anchor && scaleValue !== null) {
        normalizedLandmarks.push({
          index: idx,
          x: (validLm.x - anchor.x) / scaleValue,
          y: (validLm.y - anchor.y) / scaleValue,
          // Preserve relative Z sign (including negative Z) scaled isotropically
          z: validLm.z !== null ? validLm.z / scaleValue : null,
        });
        landmarkMask.push(1);
      } else {
        normalizedLandmarks.push({ index: idx, x: null, y: null, z: null });
        landmarkMask.push(0);
      }
    }

    // Joint-angle vector + explicit mask
    const angleByKey = new Map(f.jointAngles.map((a) => [a.key, a]));
    const jointAnglesDeg: (number | null)[] = [];
    const jointAngleMask: (0 | 1)[] = [];
    for (const key of ORDERED_JOINT_KEYS) {
      const sample = angleByKey.get(key);
      if (
        sample &&
        sample.isReliable &&
        sample.smoothedAngleDeg !== null &&
        Number.isFinite(sample.smoothedAngleDeg)
      ) {
        jointAnglesDeg.push(sample.smoothedAngleDeg);
        jointAngleMask.push(1);
      } else {
        jointAnglesDeg.push(null);
        jointAngleMask.push(0);
      }
    }

    // Timestamp-based angular velocity across consecutive valid frames
    const prevOut = i > 0 ? outputFrames[i - 1] : null;
    const dtSec =
      prevOut !== null ? (f.timestampMs - prevOut.timestampMs) / 1000 : 0;
    const jointAngularVelocityDegPerSec: (number | null)[] =
      ORDERED_JOINT_KEYS.map((_key, idx) => {
        if (!prevOut || dtSec <= 0 || dtSec > maxVelocityGapSec) {
          return null;
        }
        const curr = jointAnglesDeg[idx];
        const prev = prevOut.jointAnglesDeg[idx];
        if (curr === null || prev === null) return null;
        return Math.round(((curr - prev) / dtSec) * 100) / 100;
      });

    outputFrames.push({
      frameIndex: f.frameIndex,
      timestampMs: f.timestampMs,
      coordinateSpaceUsed,
      aspectRatio,
      anchorSource,
      scaleSource,
      scaleValue,
      scaleValid,
      normalizedLandmarks,
      landmarkMask,
      jointAnglesDeg,
      jointAngleMask,
      jointAngularVelocityDegPerSec,
    });
  }

  return {
    recordingId: sequence.recordingId,
    coordinateConvention: { ...sequence.coordinateConvention },
    orderedJointKeys: ORDERED_JOINT_KEYS,
    frames: outputFrames,
  };
}
