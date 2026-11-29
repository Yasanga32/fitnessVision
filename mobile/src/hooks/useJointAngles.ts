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

  const resetSmoother = useCallback(() => {
    smootherRef.current.resetAll();
  }, []);

  // Compute angles whenever landmarks or frame dimensions update
  const measurements = useMemo<JointAngleMeasurement[]>(() => {
    if (!landmarks || landmarks.length < 33 || !frameDimensions) {
      smootherRef.current.resetAll();
      return [];
    }

    const { width: frameW, height: frameH } = frameDimensions;
    if (frameW <= 0 || frameH <= 0) {
      smootherRef.current.resetAll();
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

      const vertexLm = landmarks[jointDef.vertexIndex];
      const vertexNorm: [number, number] = vertexLm ? [vertexLm.x, vertexLm.y] : [0, 0];

      if (jointData !== null && reliability.isReliable) {
        const { angle: rawAngle, vertexPx } = jointData;
        const smoothedAngle = smootherRef.current.update(jointDef.key, rawAngle);

        results.push({
          key: jointDef.key,
          label: jointDef.label,
          rawAngle,
          smoothedAngle,
          vertexPx,
          vertexNormalized: vertexNorm,
          reliability,
          alignRight: jointDef.alignRight,
        });
      } else {
        // Reset this joint's smoother immediately on tracking loss or low reliability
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

    return results;
  }, [landmarks, frameDimensions, minVisibility, minPresence]);

  return {
    measurements,
    resetSmoother,
  };
}
