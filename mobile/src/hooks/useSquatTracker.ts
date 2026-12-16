/**
 * React hook connecting reliable smoothed joint angles, torso inclination measurement,
 * squat state machine, and repetition counter.
 *
 * Delegates internally to `SquatExerciseTracker` while preserving the existing
 * `UseSquatTrackerResult` API for backward compatibility.
 */

import { useRef, useState, useMemo, useCallback } from 'react';
import type { Landmark, Dims } from '../types/pose.ts';
import type { JointAngleMeasurement } from '../utils/angles.ts';
import type { SquatStageConfig, SquatStageResult } from '../utils/squatStage.ts';
import type { SquatCounterResult } from '../utils/squatCounter.ts';
import type { TorsoInclinationResult } from '../utils/torsoInclination.ts';
import { SquatExerciseTracker } from '../exercises/squatTrackerAdapter.ts';

export interface UseSquatTrackerOptions {
  config?: Partial<SquatStageConfig>;
  torsoAlpha?: number;
}

export interface UseSquatTrackerResult {
  stageResult: SquatStageResult;
  counterResult: SquatCounterResult;
  torsoResult: TorsoInclinationResult;
  bottomTorsoAngle: number | null;
  resetReps: () => void;
  resetTracking: () => void;
  resetAll: () => void;
}

export function useSquatTracker(
  measurements: JointAngleMeasurement[],
  landmarks: Landmark[] | null = null,
  frameDimensions: Dims | null = null,
  options: UseSquatTrackerOptions = {}
): UseSquatTrackerResult {
  const trackerRef = useRef<SquatExerciseTracker>(
    new SquatExerciseTracker({
      stageConfig: options.config,
      torsoAlpha: options.torsoAlpha,
    })
  );

  const [revision, setRevision] = useState<number>(0);

  const lastInputsRef = useRef<{
    measurements: JointAngleMeasurement[];
    landmarks: Landmark[] | null;
    frameDimensions: Dims | null;
  } | null>(null);

  const resetReps = useCallback(() => {
    trackerRef.current.resetReps();
    setRevision((prev) => prev + 1);
  }, []);

  const resetTracking = useCallback(() => {
    trackerRef.current.resetInProgressRep();
    setRevision((prev) => prev + 1);
  }, []);

  const resetAll = useCallback(() => {
    trackerRef.current.resetSession();
    setRevision((prev) => prev + 1);
  }, []);

  const { stageResult, counterResult, torsoResult, bottomTorsoAngle } = useMemo(() => {
    const inputsChanged =
      lastInputsRef.current === null ||
      lastInputsRef.current.measurements !== measurements ||
      lastInputsRef.current.landmarks !== landmarks ||
      lastInputsRef.current.frameDimensions !== frameDimensions;

    const snapshot = inputsChanged
      ? (() => {
          lastInputsRef.current = { measurements, landmarks, frameDimensions };
          const nowSec = performance.now() / 1000.0;
          return trackerRef.current.update({
            landmarks,
            frameDimensions,
            jointAngles: measurements,
            timestampSec: nowSec,
          });
        })()
      : trackerRef.current.getSnapshot();

    return {
      stageResult: snapshot.measurements.stageResult,
      counterResult: snapshot.measurements.counterResult,
      torsoResult: snapshot.measurements.torsoResult,
      bottomTorsoAngle: snapshot.measurements.bottomTorsoAngle,
    };
  }, [measurements, landmarks, frameDimensions, revision]);

  return {
    stageResult,
    counterResult,
    torsoResult,
    bottomTorsoAngle,
    resetReps,
    resetTracking,
    resetAll,
  };
}
