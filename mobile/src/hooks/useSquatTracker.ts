/**
 * React hook connecting reliable smoothed joint angles, torso inclination measurement,
 * squat state machine, and repetition counter.
 *
 * Keeps movement detection, technique measurement, and counting independent from camera hardware and UI.
 */

import { useRef, useMemo, useCallback } from 'react';
import type { Landmark, Dims } from '../types/pose';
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
import {
  TorsoInclinationResult,
  measureTorsoInclination,
  CameraView,
} from '../utils/torsoInclination';
import { AngleSmoother } from '../utils/smoothing';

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
  const detectorRef = useRef<SquatStageDetector>(new SquatStageDetector(options.config));
  const counterRef = useRef<SquatRepCounter>(new SquatRepCounter());
  const torsoSmootherRef = useRef<AngleSmoother>(new AngleSmoother(options.torsoAlpha ?? 0.45));
  const bottomTorsoAngleRef = useRef<number | null>(null);

  const resetReps = useCallback(() => {
    counterRef.current.reset();
    bottomTorsoAngleRef.current = null;
  }, []);

  const resetTracking = useCallback(() => {
    detectorRef.current.reset();
    counterRef.current.update('UNKNOWN');
    torsoSmootherRef.current.reset('Torso');
    bottomTorsoAngleRef.current = null;
  }, []);

  const resetAll = useCallback(() => {
    detectorRef.current.reset();
    counterRef.current.reset();
    torsoSmootherRef.current.resetAll();
    bottomTorsoAngleRef.current = null;
  }, []);

  const { stageResult, counterResult, torsoResult, bottomTorsoAngle } = useMemo(() => {
    const nowSec = performance.now() / 1000.0;

    // 1. Extract smoothed knee and hip angles if reliable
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

    // 2. Update squat movement stage state machine
    const stageRes = detectorRef.current.update(
      leftKnee,
      rightKnee,
      leftHip,
      rightHip,
      nowSec
    );

    // 3. Update repetition counter
    const counterRes = counterRef.current.update(stageRes);

    // 4. Measure torso inclination angle and camera viewpoint
    const frameW = frameDimensions?.width ?? 0;
    const frameH = frameDimensions?.height ?? 0;
    const torsoRes = measureTorsoInclination(
      landmarks ?? [],
      frameW,
      frameH,
      torsoSmootherRef.current
    );

    // 5. Track torso inclination at the BOTTOM of the squat
    if (stageRes.stage === 'BOTTOM') {
      const currentTorso = torsoRes.smoothedAngle ?? torsoRes.rawAngle;
      if (torsoRes.isReliable && currentTorso !== null) {
        bottomTorsoAngleRef.current = Math.round(currentTorso);
      }
    } else if (stageRes.stage === 'STANDING' && !counterRes.isCounting) {
      // Rep completed or idle in standing
      // Keep previous rep's bottom angle until next rep starts, or reset if idle
    }

    return {
      stageResult: stageRes,
      counterResult: counterRes,
      torsoResult: torsoRes,
      bottomTorsoAngle: bottomTorsoAngleRef.current,
    };
  }, [measurements, landmarks, frameDimensions]);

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
