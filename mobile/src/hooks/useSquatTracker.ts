/**
 * React hook connecting reliable smoothed joint angles to the squat state machine
 * and repetition counter.
 *
 * Keeps movement detection and counting independent from camera hardware and UI.
 */

import { useRef, useMemo, useCallback } from 'react';
import { JointAngleMeasurement } from '../utils/angles';
import {
  SquatStage,
  SquatStageConfig,
  SquatStageResult,
  SquatStageDetector,
} from '../utils/squatStage';
import {
  SquatCounterResult,
  SquatRepCounter,
} from '../utils/squatCounter';

export interface UseSquatTrackerOptions {
  config?: Partial<SquatStageConfig>;
}

export interface UseSquatTrackerResult {
  stageResult: SquatStageResult;
  counterResult: SquatCounterResult;
  resetReps: () => void;
  resetTracking: () => void;
  resetAll: () => void;
}

export function useSquatTracker(
  measurements: JointAngleMeasurement[],
  options: UseSquatTrackerOptions = {}
): UseSquatTrackerResult {
  const detectorRef = useRef<SquatStageDetector>(new SquatStageDetector(options.config));
  const counterRef = useRef<SquatRepCounter>(new SquatRepCounter());

  const resetReps = useCallback(() => {
    counterRef.current.reset();
  }, []);

  const resetTracking = useCallback(() => {
    detectorRef.current.reset();
    counterRef.current.update('UNKNOWN');
  }, []);

  const resetAll = useCallback(() => {
    detectorRef.current.reset();
    counterRef.current.reset();
  }, []);

  const { stageResult, counterResult } = useMemo(() => {
    const nowSec = performance.now() / 1000.0;

    // Extract smoothed angles if reliable (null if unmeasured/unreliable)
    let leftKnee: number | null = null;
    let rightKnee: number | null = null;
    let leftHip: number | null = null;
    let rightHip: number | null = null;

    for (const m of measurements) {
      if (m.key === 'L-Knee' && m.reliability.isReliable) {
        leftKnee = m.smoothedAngle;
      } else if (m.key === 'R-Knee' && m.reliability.isReliable) {
        rightKnee = m.smoothedAngle;
      } else if (m.key === 'L-Hip' && m.reliability.isReliable) {
        leftHip = m.smoothedAngle;
      } else if (m.key === 'R-Hip' && m.reliability.isReliable) {
        rightHip = m.smoothedAngle;
      }
    }

    const stageRes = detectorRef.current.update(
      leftKnee,
      rightKnee,
      leftHip,
      rightHip,
      nowSec
    );

    const counterRes = counterRef.current.update(stageRes);

    return {
      stageResult: stageRes,
      counterResult: counterRes,
    };
  }, [measurements]);

  return {
    stageResult,
    counterResult,
    resetReps,
    resetTracking,
    resetAll,
  };
}
