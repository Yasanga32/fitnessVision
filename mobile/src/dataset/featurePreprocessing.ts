/**
 * Non-destructive Feature Preprocessing Foundation for Future TypeScript /
 * Python Parity (STEP 6.2.1, Task 6).
 *
 * - Body-relative centering (hip midpoint anchor, fallback to shoulder midpoint).
 * - Isotropic scale normalization (single scalar torso length / shoulder width
 *   applied identically to X and Y so joint geometry is never distorted).
 * - Explicit binary missing-value masks (`0` = missing, `1` = valid).
 * - Joint-angle feature vector with `null` preserved for missing/unreliable angles.
 * - Optional timestamp-based angular velocity across continuous frames.
 * - Never overwrites original collected `DatasetSequence.frames`.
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

function getValidLandmark(
  landmarks: readonly DatasetLandmark[] | null,
  idx: number,
  minVisibility: number,
): { x: number; y: number; z: number | null } | null {
  if (!landmarks) return null;
  const lm = landmarks[idx];
  if (!lm || lm.x === null || lm.y === null) return null;
  if (!Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
  if (lm.visibility !== null && lm.visibility < minVisibility) return null;
  return { x: lm.x, y: lm.y, z: lm.z };
}

function midpoint(
  a: { x: number; y: number } | null,
  b: { x: number; y: number } | null,
): { x: number; y: number } | null {
  if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return a ?? b;
}

function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Produces normalized, body-relative features + explicit missing-value masks
 * without mutating `sequence`.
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

  // Ensure monotonic temporal order copy (never mutates original array)
  const orderedFrames: DatasetPoseFrame[] = [...sequence.frames].sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );

  const outputFrames: PreprocessedPoseFrame[] = [];

  for (let i = 0; i < orderedFrames.length; i++) {
    const f = orderedFrames[i];
    const lSh = getValidLandmark(f.landmarks, LEFT_SHOULDER_IDX, minVisibility);
    const rSh = getValidLandmark(f.landmarks, RIGHT_SHOULDER_IDX, minVisibility);
    const lHip = getValidLandmark(f.landmarks, LEFT_HIP_IDX, minVisibility);
    const rHip = getValidLandmark(f.landmarks, RIGHT_HIP_IDX, minVisibility);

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

    // Isotropic scale (torso length preferred, shoulder width fallback)
    let scaleValue: number | null = null;
    let scaleSource: 'torso_length' | 'shoulder_width' | 'none' = 'none';
    if (shMid && hipMid) {
      const torsoLen = dist2D(shMid, hipMid);
      if (Number.isFinite(torsoLen) && torsoLen >= MIN_SCALE_EPSILON) {
        scaleValue = torsoLen;
        scaleSource = 'torso_length';
      }
    }
    if (scaleValue === null && lSh && rSh) {
      const shWidth = dist2D(lSh, rSh);
      if (Number.isFinite(shWidth) && shWidth >= MIN_SCALE_EPSILON) {
        scaleValue = shWidth;
        scaleSource = 'shoulder_width';
      }
    }

    const scaleValid = anchor !== null && scaleValue !== null;
    const normalizedLandmarks: NormalizedLandmarkPoint[] = [];
    const landmarkMask: (0 | 1)[] = [];

    for (let idx = 0; idx < TOTAL_MEDIAPIPE_LANDMARKS; idx++) {
      const validLm = getValidLandmark(f.landmarks, idx, minVisibility);
      if (scaleValid && validLm && anchor && scaleValue !== null) {
        normalizedLandmarks.push({
          index: idx,
          x: (validLm.x - anchor.x) / scaleValue,
          y: (validLm.y - anchor.y) / scaleValue,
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
