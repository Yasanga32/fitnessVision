/**
 * React hook integrating CameraReadinessEngine, optional pre-exercise
 * countdown, AppState background reset, and workout rest exemption
 * (STEP 6.3.4, Sections 4–6).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type {
  AnatomicalSide,
  ExerciseFrameOutput,
  ExerciseTypeId,
} from '../types/exercise';
import type { Landmark } from '../types/pose';
import {
  CameraReadinessState,
  ReadinessGatePhase,
  type CameraReadinessSnapshot,
} from '../types/readiness';
import {
  CameraReadinessEngine,
  type CameraReadinessConfig,
} from '../camera/cameraReadinessEngine';
import { getCameraSetupProfile } from '../camera/cameraProfiles';

export interface UseCameraReadinessParams {
  exerciseId: ExerciseTypeId;
  selectedSide: AnatomicalSide | null;
  landmarks: Landmark[] | null;
  frameDimensions: { width: number; height: number } | null;
  output: ExerciseFrameOutput<any, any> | null;
  trackerGeneration: number;
  isPersonDetected: boolean;
  isStale: boolean;
  /** Ordinary workout rest periods do not require camera readiness. */
  isResting?: boolean;
  onResetIncompleteBeforeStart?: () => void;
  onReadyToBeginExercise?: () => void;
  config?: Partial<CameraReadinessConfig>;
}

export interface UseCameraReadinessResult {
  snapshot: CameraReadinessSnapshot;
  phase: ReadinessGatePhase;
  countdownRemainingSec: number | null;
  /** True during CHECKING, COUNTDOWN, or INTERRUPTED — blocks rep/hold ingestion. */
  isCountingBlocked: boolean;
  /** True when the pre-exercise CameraSetup overlay should be displayed. */
  isSetupOverlayVisible: boolean;
  beginSetup: () => void;
  startExerciseNow: () => void;
  startWithCountdown: (seconds?: number) => void;
  cancelSetup: () => void;
  retrySetup: () => void;
}

export function useCameraReadiness(
  params: UseCameraReadinessParams,
): UseCameraReadinessResult {
  const {
    exerciseId,
    selectedSide,
    landmarks,
    frameDimensions,
    output,
    trackerGeneration,
    isPersonDetected,
    isStale,
    isResting = false,
    onResetIncompleteBeforeStart,
    onReadyToBeginExercise,
    config,
  } = params;

  const engineRef = useRef<CameraReadinessEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new CameraReadinessEngine(config);
  }

  const [phase, setPhase] = useState<ReadinessGatePhase>(ReadinessGatePhase.IDLE);
  const [countdownRemainingSec, setCountdownRemainingSec] = useState<number | null>(
    null,
  );

  // Evaluate readiness on every live frame update (skipped visually during rest)
  const snapshot = useMemo<CameraReadinessSnapshot>(() => {
    return engineRef.current!.evaluate({
      exerciseId,
      selectedSide,
      landmarks,
      frameDimensions,
      output,
      expectedTrackerGeneration: trackerGeneration,
      outputTrackerGeneration: trackerGeneration,
      isPersonDetected,
      isStale,
      timestampMs: Date.now(),
    });
  }, [
    exerciseId,
    selectedSide,
    landmarks,
    frameDimensions,
    output,
    trackerGeneration,
    isPersonDetected,
    isStale,
  ]);

  // Cancel countdown if readiness drops before countdown finishes
  useEffect(() => {
    if (phase === ReadinessGatePhase.COUNTDOWN && !snapshot.isReady) {
      setCountdownRemainingSec(null);
      setPhase(ReadinessGatePhase.CHECKING);
    }
  }, [phase, snapshot.isReady]);

  // Tick countdown cleanly (1s intervals)
  useEffect(() => {
    if (phase !== ReadinessGatePhase.COUNTDOWN || countdownRemainingSec === null) {
      return undefined;
    }
    if (countdownRemainingSec <= 0) {
      onResetIncompleteBeforeStart?.();
      setCountdownRemainingSec(null);
      setPhase(ReadinessGatePhase.ACTIVE);
      onReadyToBeginExercise?.();
      return undefined;
    }
    const timer = setTimeout(() => {
      setCountdownRemainingSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [
    phase,
    countdownRemainingSec,
    onResetIncompleteBeforeStart,
    onReadyToBeginExercise,
  ]);

  // In-workout recovery gating: if active and tracking is lost or view becomes unsuitable,
  // enter INTERRUPTED until readiness stabilizes again.
  useEffect(() => {
    if (isResting) return;
    if (
      phase === ReadinessGatePhase.ACTIVE &&
      (snapshot.state === CameraReadinessState.NO_PERSON_DETECTED ||
        snapshot.state === CameraReadinessState.TRACKING_UNSTABLE ||
        snapshot.state === CameraReadinessState.CAMERA_VIEW_UNSUITABLE)
    ) {
      onResetIncompleteBeforeStart?.();
      setPhase(ReadinessGatePhase.INTERRUPTED);
    } else if (phase === ReadinessGatePhase.INTERRUPTED && snapshot.isReady) {
      onResetIncompleteBeforeStart?.();
      setPhase(ReadinessGatePhase.ACTIVE);
    }
  }, [phase, snapshot.state, snapshot.isReady, isResting, onResetIncompleteBeforeStart]);

  // Reset setup/countdown on app backgrounding
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        engineRef.current!.reset();
        setCountdownRemainingSec(null);
        setPhase((prev) =>
          prev === ReadinessGatePhase.COUNTDOWN
            ? ReadinessGatePhase.CHECKING
            : prev === ReadinessGatePhase.ACTIVE
              ? ReadinessGatePhase.INTERRUPTED
              : prev,
        );
      }
    });
    return () => sub.remove();
  }, []);

  const beginSetup = useCallback(() => {
    engineRef.current!.reset();
    onResetIncompleteBeforeStart?.();
    setCountdownRemainingSec(null);
    setPhase(ReadinessGatePhase.CHECKING);
  }, [onResetIncompleteBeforeStart]);

  const startExerciseNow = useCallback(() => {
    onResetIncompleteBeforeStart?.();
    setCountdownRemainingSec(null);
    setPhase(ReadinessGatePhase.ACTIVE);
    onReadyToBeginExercise?.();
  }, [onResetIncompleteBeforeStart, onReadyToBeginExercise]);

  const startWithCountdown = useCallback(
    (seconds: number = 3) => {
      if (!snapshot.isReady) return;
      onResetIncompleteBeforeStart?.();
      setCountdownRemainingSec(Math.max(1, Math.round(seconds)));
      setPhase(ReadinessGatePhase.COUNTDOWN);
    },
    [snapshot.isReady, onResetIncompleteBeforeStart],
  );

  const cancelSetup = useCallback(() => {
    setCountdownRemainingSec(null);
    setPhase(ReadinessGatePhase.IDLE);
  }, []);

  const retrySetup = useCallback(() => {
    engineRef.current!.reset();
    onResetIncompleteBeforeStart?.();
    setCountdownRemainingSec(null);
    setPhase(ReadinessGatePhase.CHECKING);
  }, [onResetIncompleteBeforeStart]);

  const isSetupOverlayVisible =
    !isResting &&
    (phase === ReadinessGatePhase.CHECKING ||
      phase === ReadinessGatePhase.COUNTDOWN);

  const isCountingBlocked =
    !isResting &&
    (phase === ReadinessGatePhase.CHECKING ||
      phase === ReadinessGatePhase.COUNTDOWN ||
      phase === ReadinessGatePhase.INTERRUPTED);

  // Ensure profile exists cleanly even for unknown exercise IDs
  void getCameraSetupProfile(exerciseId);

  return {
    snapshot,
    phase,
    countdownRemainingSec,
    isCountingBlocked,
    isSetupOverlayVisible,
    beginSetup,
    startExerciseNow,
    startWithCountdown,
    cancelSetup,
    retrySetup,
  };
}
