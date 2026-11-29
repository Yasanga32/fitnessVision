/**
 * Reusable 2D joint angle calculation and reliability diagnostics for MediaPipe
 * Pose landmarks in React Native.
 *
 * Direct TypeScript port of Python `doc/angles.py`.
 */

import type { Landmark } from '../types/pose';

export type Point2D = [number, number];

// MediaPipe Pose landmark indices for both arms
export const LEFT_SHOULDER = 11;
export const LEFT_ELBOW = 13;
export const LEFT_WRIST = 15;

export const RIGHT_SHOULDER = 12;
export const RIGHT_ELBOW = 14;
export const RIGHT_WRIST = 16;

// MediaPipe Pose landmark indices for both legs
export const LEFT_HIP = 23;
export const LEFT_KNEE = 25;
export const LEFT_ANKLE = 27;

export const RIGHT_HIP = 24;
export const RIGHT_KNEE = 26;
export const RIGHT_ANKLE = 28;

// Joint triplets ordered as [proximal, vertex/joint, distal]
export const LEFT_ELBOW_JOINT: [number, number, number] = [LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST];
export const RIGHT_ELBOW_JOINT: [number, number, number] = [RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST];
export const LEFT_HIP_JOINT: [number, number, number] = [LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE];
export const RIGHT_HIP_JOINT: [number, number, number] = [RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE];
export const LEFT_KNEE_JOINT: [number, number, number] = [LEFT_HIP, LEFT_KNEE, LEFT_ANKLE];
export const RIGHT_KNEE_JOINT: [number, number, number] = [RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE];

export type JointKey = 'L-Elb' | 'R-Elb' | 'L-Hip' | 'R-Hip' | 'L-Knee' | 'R-Knee';

export interface JointDefinition {
  key: JointKey;
  label: string;
  joint: [number, number, number];
  oppositeJoint: [number, number, number];
  alignRight: boolean;
  vertexIndex: number;
}

export const TRACKED_JOINTS: JointDefinition[] = [
  {
    key: 'L-Elb',
    label: 'L-Elb',
    joint: LEFT_ELBOW_JOINT,
    oppositeJoint: RIGHT_ELBOW_JOINT,
    alignRight: true,
    vertexIndex: LEFT_ELBOW,
  },
  {
    key: 'R-Elb',
    label: 'R-Elb',
    joint: RIGHT_ELBOW_JOINT,
    oppositeJoint: LEFT_ELBOW_JOINT,
    alignRight: false,
    vertexIndex: RIGHT_ELBOW,
  },
  {
    key: 'L-Hip',
    label: 'L-Hip',
    joint: LEFT_HIP_JOINT,
    oppositeJoint: RIGHT_HIP_JOINT,
    alignRight: true,
    vertexIndex: LEFT_HIP,
  },
  {
    key: 'R-Hip',
    label: 'R-Hip',
    joint: RIGHT_HIP_JOINT,
    oppositeJoint: LEFT_HIP_JOINT,
    alignRight: false,
    vertexIndex: RIGHT_HIP,
  },
  {
    key: 'L-Knee',
    label: 'L-Knee',
    joint: LEFT_KNEE_JOINT,
    oppositeJoint: RIGHT_KNEE_JOINT,
    alignRight: true,
    vertexIndex: LEFT_KNEE,
  },
  {
    key: 'R-Knee',
    label: 'R-Knee',
    joint: RIGHT_KNEE_JOINT,
    oppositeJoint: LEFT_KNEE_JOINT,
    alignRight: false,
    vertexIndex: RIGHT_KNEE,
  },
];

export interface JointReliability {
  isReliable: boolean;
  reasons: string[];
  proximalDistPx: number;
  vertexDistPx: number;
  upperSegPx: number;
  lowerSegPx: number;
}

export interface JointAngleMeasurement {
  key: JointKey;
  label: string;
  rawAngle: number;
  smoothedAngle: number | null;
  vertexPx: Point2D;
  vertexNormalized: [number, number];
  reliability: JointReliability;
  alignRight: boolean;
}

/**
 * Calculate the 2D interior angle (in degrees, 0-180) at `pointB`
 * formed by the segments BA and BC.
 *
 * @param pointA [x, y] coordinates of first point (e.g. shoulder)
 * @param pointB [x, y] coordinates of vertex point (e.g. elbow)
 * @param pointC [x, y] coordinates of third point (e.g. wrist)
 * @returns Angle in degrees in range [0.0, 180.0]. Returns 0.0 if either segment has zero length.
 */
export function calculateAngle(
  pointA: Point2D,
  pointB: Point2D,
  pointC: Point2D
): number {
  const baX = pointA[0] - pointB[0];
  const baY = pointA[1] - pointB[1];
  const bcX = pointC[0] - pointB[0];
  const bcY = pointC[1] - pointB[1];

  const magBa = Math.hypot(baX, baY);
  const magBc = Math.hypot(bcX, bcY);

  if (magBa === 0.0 || magBc === 0.0) {
    return 0.0;
  }

  // Dot product formula: cos(theta) = (BA . BC) / (|BA| * |BC|)
  let cosAngle = (baX * bcX + baY * bcY) / (magBa * magBc);
  // Clamp to [-1.0, 1.0] to guard against floating-point rounding outside domain
  cosAngle = Math.max(-1.0, Math.min(1.0, cosAngle));

  return (Math.acos(cosAngle) * 180.0) / Math.PI;
}

/**
 * Return true if landmark's normalized (x, y) lies inside the camera frame.
 */
export function isLandmarkInFrame(
  landmark: { x: number; y: number },
  margin: number = 0.0
): boolean {
  return (
    landmark.x >= -margin &&
    landmark.x <= 1.0 + margin &&
    landmark.y >= -margin &&
    landmark.y <= 1.0 + margin
  );
}

/**
 * Compute a 2D joint angle in degrees from pixel-scaled MediaPipe landmarks,
 * only when all three landmarks are present, inside the frame, and meet
 * the visibility threshold.
 */
export function getJointAngle(
  pose: Landmark[],
  jointIndices: [number, number, number],
  frameWidth: number,
  frameHeight: number,
  minVisibility: number = 0.5,
  minPresence: number = 0.5
): { angle: number; vertexPx: Point2D } | null {
  if (!pose || pose.length < 33) {
    return null;
  }

  const [idxA, idxB, idxC] = jointIndices;
  const lmA = pose[idxA];
  const lmB = pose[idxB];
  const lmC = pose[idxC];

  if (!lmA || !lmB || !lmC) {
    return null;
  }

  for (const lm of [lmA, lmB, lmC]) {
    const vis = lm.visibility ?? 1.0;
    const pres = lm.presence ?? 1.0;
    if (vis < minVisibility || pres < minPresence) {
      return null;
    }
    if (!isLandmarkInFrame(lm)) {
      return null;
    }
  }

  // Scale normalized coordinates [0.0, 1.0] into pixel space so aspect ratio
  // does not distort the 2D angle.
  const pointA: Point2D = [lmA.x * frameWidth, lmA.y * frameHeight];
  const pointB: Point2D = [lmB.x * frameWidth, lmB.y * frameHeight];
  const pointC: Point2D = [lmC.x * frameWidth, lmC.y * frameHeight];

  const angle = calculateAngle(pointA, pointB, pointC);
  const vertexPx: Point2D = [Math.trunc(pointB[0]), Math.trunc(pointB[1])];

  return { angle, vertexPx };
}

/**
 * Evaluate whether a 2D joint angle measurement is reliable.
 * Combines 5 independent signals matching Python `doc/angles.py`:
 * 1. All three required landmarks meet `minVisibility`.
 * 2. All three landmarks lie inside the visible frame.
 * 3. The selected joint vertex does not directly overlap its opposite-side counterpart.
 * 4. In a side-facing profile, the selected side is not the occluded far side.
 * 5. Neither adjacent limb segment is severely foreshortened in 2D.
 */
export function evaluateJointReliability(
  pose: Landmark[],
  selectedJoint: [number, number, number],
  oppositeJoint: [number, number, number],
  frameWidth: number,
  frameHeight: number,
  minVisibility: number = 0.5,
  overlapWidthRatio: number = 0.05,
  sideProfileWidthRatio: number = 0.06,
  minBoneWidthRatio: number = 0.03
): JointReliability {
  const [selIdxA, selIdxB, selIdxC] = selectedJoint;
  const [oppIdxA, oppIdxB, oppIdxC] = oppositeJoint;

  const selA = pose[selIdxA];
  const selB = pose[selIdxB];
  const selC = pose[selIdxC];

  const oppA = pose[oppIdxA];
  const oppB = pose[oppIdxB];
  const oppC = pose[oppIdxC];

  if (!selA || !selB || !selC || !oppA || !oppB || !oppC) {
    return {
      isReliable: false,
      reasons: ['low visibility'],
      proximalDistPx: 0,
      vertexDistPx: 0,
      upperSegPx: 0,
      lowerSegPx: 0,
    };
  }

  const toPx = (lm: Landmark): Point2D => [lm.x * frameWidth, lm.y * frameHeight];
  const distPx = (lm1: Landmark, lm2: Landmark): number => {
    const p1 = toPx(lm1);
    const p2 = toPx(lm2);
    return Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
  };

  const proximalDistPx = distPx(selA, oppA);
  const vertexDistPx = distPx(selB, oppB);
  const upperSegPx = distPx(selA, selB);
  const lowerSegPx = distPx(selB, selC);

  const overlapThresholdPx = frameWidth * overlapWidthRatio;
  const sideProfileThresholdPx = frameWidth * sideProfileWidthRatio;
  const minBonePx = frameWidth * minBoneWidthRatio;

  const reasons: string[] = [];

  // 1. Missing or low-confidence landmarks on the selected joint
  const selVis = [selA.visibility, selB.visibility, selC.visibility];
  if (selVis.some((v) => v === undefined || v < minVisibility)) {
    reasons.push('low visibility');
  }

  // 2. Extrapolated landmarks outside the camera frame
  if (!isLandmarkInFrame(selA) || !isLandmarkInFrame(selB) || !isLandmarkInFrame(selC)) {
    reasons.push('out of frame');
  }

  // 3. Direct 2D overlap between left and right joint vertices
  if (vertexDistPx < overlapThresholdPx) {
    reasons.push('L/R overlap');
  }

  // 4. Side-facing profile: flag the occluded far side behind the torso
  if (proximalDistPx < sideProfileThresholdPx) {
    const oppVis = [oppA.visibility ?? 1.0, oppB.visibility ?? 1.0, oppC.visibility ?? 1.0];
    const selAvgVis = selVis.reduce<number>((sum, v) => sum + (v ?? 1.0), 0) / 3.0;
    const oppAvgVis = oppVis.reduce<number>((sum, v) => sum + v, 0) / 3.0;

    const selZ = selB.z;
    const oppZ = oppB.z;
    const isFarther = selZ !== undefined && oppZ !== undefined && selZ - oppZ > 0.05;

    if (oppAvgVis - selAvgVis > 0.1 || isFarther) {
      reasons.push('far-side occluded');
    }
  }

  // 5. Severe 2D foreshortening (limb pointing toward/away from camera)
  if (upperSegPx < minBonePx || lowerSegPx < minBonePx) {
    reasons.push('foreshortened');
  }

  return {
    isReliable: reasons.length === 0,
    reasons,
    proximalDistPx,
    vertexDistPx,
    upperSegPx,
    lowerSegPx,
  };
}
