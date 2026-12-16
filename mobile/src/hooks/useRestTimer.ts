/**
 * React hook wrapping the deadline-based RestTimer (STEP 6.1.5).
 *
 * Handles periodic UI refresh while RUNNING, cleans up intervals on unmount,
 * and immediately reconciles the deadline on AppState foreground transitions.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';

import { RestTimerStatus } from '../types/workout.ts';
import type { RestTimerState } from '../types/workout.ts';
import { RestTimer } from '../workouts/restTimer.ts';
import type { RestTimerClock } from '../workouts/restTimer.ts';

export interface UseRestTimerOptions {
  clock?: RestTimerClock;
  tickIntervalMs?: number;
  onComplete?: (state: RestTimerState) => void;
}

export interface UseRestTimerResult {
  state: RestTimerState;
  start: (durationSec: number) => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  addTime: (deltaSec: number) => void;
  reset: (configuredDurationSec?: number) => void;
  syncFromExternalState: (snapshot: RestTimerState) => void;
}

export function useRestTimer(options: UseRestTimerOptions = {}): UseRestTimerResult {
  const { clock, tickIntervalMs = 250, onComplete } = options;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const timerRef = useRef<RestTimer | null>(null);
  if (timerRef.current === null) {
    timerRef.current = new RestTimer({
      clock,
      onComplete: (completedState) => {
        onCompleteRef.current?.(completedState);
      },
    });
  }

  const [state, setState] = useState<RestTimerState>(() => timerRef.current!.getState());

  useEffect(() => {
    if (state.status !== RestTimerStatus.RUNNING) {
      return undefined;
    }

    const intervalId = setInterval(() => {
      const result = timerRef.current!.tick();
      setState((prev) =>
        prev.status === result.state.status &&
        prev.remainingSec === result.state.remainingSec &&
        prev.deadlineMs === result.state.deadlineMs
          ? prev
          : result.state,
      );
    }, tickIntervalMs);

    return () => {
      clearInterval(intervalId);
    };
  }, [state.status, tickIntervalMs]);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        const result = timerRef.current!.tick();
        setState(result.state);
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
    };
  }, []);

  const start = useCallback((durationSec: number) => {
    const result = timerRef.current!.start(durationSec);
    setState(result.state);
  }, []);

  const pause = useCallback(() => {
    setState(timerRef.current!.pause());
  }, []);

  const resume = useCallback(() => {
    setState(timerRef.current!.resume());
  }, []);

  const skip = useCallback(() => {
    setState(timerRef.current!.skip());
  }, []);

  const addTime = useCallback((deltaSec: number) => {
    setState(timerRef.current!.addTime(deltaSec));
  }, []);

  const reset = useCallback((configuredDurationSec = 0) => {
    setState(timerRef.current!.reset(configuredDurationSec));
  }, []);

  const syncFromExternalState = useCallback((snapshot: RestTimerState) => {
    const result = timerRef.current!.restoreFromSnapshot(snapshot);
    setState(result.state);
  }, []);

  return {
    state,
    start,
    pause,
    resume,
    skip,
    addTime,
    reset,
    syncFromExternalState,
  };
}
