/**
 * Hook to manage joint angle calculations and temporal smoothing.
 *
 * Separates angle math and smoothing state from UI rendering and camera hardware.
 */

import { useRef, useMemo, useEffect, useCallback } from 'react';
import type { Landmark, Dims } from '../types/pose';
import {
  TRACKED_JOINTS,
  JointAngleMeasurement,
  getJointAngle,
  evaluateJointReliability,
} from '../utils/angles';
import { AngleSmoother } from '../utils/smoothing';

export interface UseJointAnglesOptions {
  alpha?: number;
  minVisibility?: number;
  minPresence?: number;
}

export interface UseJointAnglesResult {
  measurements: JointAngleMeasurement[];
  resetSmoother: () => void;
}

export function useJointAngles(
  landmarks: Landmark[] | null,
  frameDimensions: Dims | null,
  options: UseJointAnglesOptions = {}
): UseJointAnglesResult {
  const { alpha = 0.45, minVisibility = 0.5, minPresence = 0.5 } = options;

  // Single persistent instance of AngleSmoother per hook lifecycle
  const smootherRef = useRef<AngleSmoother>(new AngleSmoother(alpha));
  // Brief 3-frame (~100ms) grace cache so 1-2 noisy MediaPipe frames (e.g. momentary
  // L/R overlap mid-curl) never nuke the smoother and abort an in-progress rep.
  const lastReliableMapRef = useRef<
    Partial<Record<JointAngleMeasurement['key'], { measurement: JointAngleMeasurement; missedFrames: number }>>
  >({});

  const resetSmoother = useCallback(() => {
    smootherRef.current.resetAll();
    lastReliableMapRef.current = {};
  }, []);

  // Compute angles whenever landmarks or frame dimensions update
  const measurements = useMemo<JointAngleMeasurement[]>(() => {
    if (!landmarks || landmarks.length < 33 || !frameDimensions) {
      smootherRef.current.resetAll();
      lastReliableMapRef.current = {};
      return [];
    }

    const { width: frameW, height: frameH } = frameDimensions;
    if (frameW <= 0 || frameH <= 0) {
      smootherRef.current.resetAll();
      lastReliableMapRef.current = {};
      return [];
    }

    const results: JointAngleMeasurement[] = [];

    for (const jointDef of TRACKED_JOINTS) {
      const jointData = getJointAngle(
        landmarks,
        jointDef.joint,
        frameW,
        frameH,
        minVisibility,
        minPresence
      );

      const reliability = evaluateJointReliability(
        landmarks,
        jointDef.joint,
        jointDef.oppositeJoint,
        frameW,
        frameH,
        minVisibility
      );

      // In a real side-view profile, the near-side joint naturally overlaps the
      // far-side joint in 2D (x, y) while remaining clearly visible in front of the
      // torso. When 'L/R overlap' is the ONLY flag and the selected joint is clearly
      // visible & nearer to the camera, keep tracking smoothly instead of aborting reps.
      let effectiveReliability = reliability;
      if (
        !reliability.isReliable &&
        reliability.reasons.length === 1 &&
        reliability.reasons[0] === 'L/R overlap'
      ) {
        const [sA, sB, sC] = jointDef.joint;
        const [oA, oB, oC] = jointDef.oppositeJoint;
        const selAvgVis =
          ((landmarks[sA]?.visibility ?? 0) +
            (landmarks[sB]?.visibility ?? 0) +
            (landmarks[sC]?.visibility ?? 0)) /
          3;
        const oppAvgVis =
          ((landmarks[oA]?.visibility ?? 0) +
            (landmarks[oB]?.visibility ?? 0) +
            (landmarks[oC]?.visibility ?? 0)) /
          3;
        const selZ = landmarks[sB]?.z ?? 0;
        const oppZ = landmarks[oB]?.z ?? 0;
        const isNearAndClear = selAvgVis >= 0.65 && (selZ <= oppZ + 0.05 || selAvgVis >= oppAvgVis);
        if (isNearAndClear) {
          effectiveReliability = {
            ...reliability,
            isReliable: true,
            reasons: [],
          };
        }
      }

      const vertexLm = landmarks[jointDef.vertexIndex];
      const vertexNorm: [number, number] = vertexLm ? [vertexLm.x, vertexLm.y] : [0, 0];

      if (jointData !== null && effectiveReliability.isReliable) {
        const { angle: rawAngle, vertexPx } = jointData;
        const smoothedAngle = smootherRef.current.update(jointDef.key, rawAngle);

        const measurement: JointAngleMeasurement = {
          key: jointDef.key,
          label: jointDef.label,
          rawAngle,
          smoothedAngle,
          vertexPx,
          vertexNormalized: vertexNorm,
          reliability: effectiveReliability,
          alignRight: jointDef.alignRight,
        };
        lastReliableMapRef.current[jointDef.key] = {
          measurement,
          missedFrames: 0,
        };
        results.push(measurement);
      } else {
        const cached = lastReliableMapRef.current[jointDef.key];
        if (cached && cached.missedFrames < 3) {
          cached.missedFrames += 1;
          results.push(cached.measurement);
        } else {
          // Genuine sustained unreliability -> reset smoother and report unreliable
          delete lastReliableMapRef.current[jointDef.key];
          smootherRef.current.reset(jointDef.key);

          if (jointData !== null) {
            results.push({
              key: jointDef.key,
              label: jointDef.label,
              rawAngle: jointData.angle,
              smoothedAngle: null,
              vertexPx: jointData.vertexPx,
              vertexNormalized: vertexNorm,
              reliability,
              alignRight: jointDef.alignRight,
            });
          }
        }
      }
    }

    return results;
  }, [landmarks, frameDimensions, minVisibility, minPresence]);

  return {
    measurements,
    resetSmoother,
  };
}
