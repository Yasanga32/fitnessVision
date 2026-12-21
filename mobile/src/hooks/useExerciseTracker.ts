/**
 * React hook managing the active exercise tracker lifecycle.
 *
 * Connects shared pose landmarks and smoothed joint angles to the modular
 * `ExerciseTrackerManager`, supporting exercise selection, state isolation,
 * tracking-loss handling, and safe handling of unavailable exercises.
 */

import { useRef, useState, useMemo, useCallback } from 'react';
import type { Dims, Landmark } from '../types/pose.ts';
import {
  ExerciseId,
  type AnatomicalSide,
  type ExerciseDefinition,
  type ExerciseFrameOutput,
  type ExerciseSelectionStatus,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import type { JointAngleMeasurement } from '../utils/angles.ts';
import {
  ExerciseTrackerManager,
  type SelectExerciseOptions,
} from '../exercises/exerciseManager.ts';
import type { ExerciseRegistry } from '../exercises/registry.ts';
import { devPerformanceDiagnostics } from '../diagnostics/performanceDiagnostics.ts';

export interface UseExerciseTrackerOptions {
  registry?: ExerciseRegistry;
  initialExerciseId?: ExerciseTypeId;
  trackerOptions?: unknown;
  onResetSharedSmoothing?: () => void;
}

export interface UseExerciseTrackerResult {
  exerciseId: ExerciseTypeId;
  activeDefinition: ExerciseDefinition<any, any, any> | null;
  activeSide: AnatomicalSide | null;
  trackerGeneration: number;
  getTrackerGeneration: () => number;
  selectionStatus: ExerciseSelectionStatus;
  output: ExerciseFrameOutput<any, any>;
  availableExercises: ExerciseDefinition<any, any, any>[];
  allExercises: ExerciseDefinition<any, any, any>[];
  selectExercise: (
    exerciseId: ExerciseTypeId,
    options?: SelectExerciseOptions
  ) => ExerciseSelectionStatus;
  setActiveSide: (side: AnatomicalSide) => boolean;
  resetInProgressRep: () => void;
  resetReps: () => void;
  resetSession: () => void;
}

export function useExerciseTracker(
  measurements: JointAngleMeasurement[],
  landmarks: Landmark[] | null = null,
  frameDimensions: Dims | null = null,
  options: UseExerciseTrackerOptions = {}
): UseExerciseTrackerResult {
  const managerRef = useRef<ExerciseTrackerManager>(
    new ExerciseTrackerManager({
      registry: options.registry,
      initialExerciseId: options.initialExerciseId ?? ExerciseId.SQUAT,
      trackerOptions: options.trackerOptions,
    })
  );

  const [revision, setRevision] = useState<number>(0);

  const lastInputsRef = useRef<{
    measurements: JointAngleMeasurement[];
    landmarks: Landmark[] | null;
    frameDimensions: Dims | null;
  } | null>(null);

  const onResetSmoothingRef = useRef<(() => void) | undefined>(
    options.onResetSharedSmoothing
  );
  onResetSmoothingRef.current = options.onResetSharedSmoothing;

  const selectExercise = useCallback(
    (exerciseId: ExerciseTypeId, selectOptions?: SelectExerciseOptions) => {
      const prevId = managerRef.current.getActiveExerciseId();
      const prevSide = managerRef.current.getActiveSide();
      const willResetSession =
        exerciseId !== prevId || selectOptions?.forceReinitialize === true;
      const status = managerRef.current.selectExercise(
        exerciseId,
        selectOptions
      );
      const nextSide = managerRef.current.getActiveSide();
      if (willResetSession || prevSide !== nextSide) {
        onResetSmoothingRef.current?.();
      }
      setRevision((prev) => prev + 1);
      return status;
    },
    []
  );

  const setActiveSide = useCallback((side: AnatomicalSide) => {
    const changed = managerRef.current.setActiveSide(side);
    if (changed) {
      onResetSmoothingRef.current?.();
      setRevision((prev) => prev + 1);
    }
    return changed;
  }, []);

  const resetInProgressRep = useCallback(() => {
    managerRef.current.resetInProgressRep();
    setRevision((prev) => prev + 1);
  }, []);

  const resetReps = useCallback(() => {
    managerRef.current.resetReps();
    setRevision((prev) => prev + 1);
  }, []);

  const resetSession = useCallback(() => {
    managerRef.current.resetSession();
    onResetSmoothingRef.current?.();
    setRevision((prev) => prev + 1);
  }, []);

  const getTrackerGeneration = useCallback(
    () => managerRef.current.getTrackerGeneration(),
    [],
  );

  const availableExercises = useMemo(
    () => managerRef.current.listAvailableExercises(),
    // Registry is static for the lifetime of the hook instance
    [options.registry],
  );

  const allExercises = useMemo(
    () => managerRef.current.listAllExercises(),
    [options.registry],
  );

  const output = useMemo<ExerciseFrameOutput<any, any>>(() => {
    const inputsChanged =
      lastInputsRef.current === null ||
      lastInputsRef.current.measurements !== measurements ||
      lastInputsRef.current.landmarks !== landmarks ||
      lastInputsRef.current.frameDimensions !== frameDimensions;

    if (inputsChanged) {
      lastInputsRef.current = { measurements, landmarks, frameDimensions };
      const t0 = performance.now();
      const nowSec = t0 / 1000.0;
      const result = managerRef.current.update({
        landmarks,
        frameDimensions,
        jointAngles: measurements,
        timestampSec: nowSec,
      });
      devPerformanceDiagnostics.recordTrackerDurationMs(performance.now() - t0);
      return result;
    }

    return managerRef.current.getSnapshot();
  }, [measurements, landmarks, frameDimensions, revision]);

  return {
    exerciseId: managerRef.current.getActiveExerciseId(),
    activeDefinition: managerRef.current.getActiveDefinition(),
    activeSide: managerRef.current.getActiveSide(),
    trackerGeneration: managerRef.current.getTrackerGeneration(),
    getTrackerGeneration,
    selectionStatus: managerRef.current.getSelectionStatus(),
    output,
    availableExercises,
    allExercises,
    selectExercise,
    setActiveSide,
    resetInProgressRep,
    resetReps,
    resetSession,
  };
}
