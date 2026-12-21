/**
 * React hook integrating WorkoutSessionManager, WorkoutRepository,
 * ExerciseTracker outputs, AppState backgrounding, and opt-in squat telemetry
 * isolation (STEP 6.1.5).
 *
 * - Preserves free-tracking mode when `session === null`.
 * - Persists unfinished snapshots only on meaningful lifecycle events and
 *   recorded repetitions (never on every pose frame).
 * - Deduplicates tracker outputs via `trackerGeneration` + cumulative rep delta.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';

import type {
  AnatomicalSide,
  ExerciseFrameOutput,
  ExerciseTypeId,
} from '../types/exercise.ts';
import { WorkoutSessionStatus } from '../types/workout.ts';
import type {
  WorkoutDurationBreakdown,
  WorkoutHistoryEntry,
  WorkoutSession,
  WorkoutSessionEvent,
  WorkoutSummary,
} from '../types/workout.ts';
import { WorkoutRepository } from '../workouts/workoutRepository.ts';
import { WorkoutSessionManager } from '../workouts/workoutSessionManager.ts';
import type { CreateWorkoutOptions } from '../workouts/workoutSessionManager.ts';

export type WorkoutSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface UseWorkoutSessionParams {
  exerciseOutput: ExerciseFrameOutput<any, any>;
  trackerGeneration: number;
  getTrackerGeneration: () => number;
  isStale: boolean;
  /** Explicit readiness confirmation flag (STEP 6.3.5 ingestion audit). */
  isReadinessConfirmed?: boolean;
  /** Raw un-debounced camera readiness state for ingestion gating. */
  readinessRawState?: string;
  onSyncTrackerToExercise: (
    exerciseId: ExerciseTypeId,
    selectedSide?: AnatomicalSide | null,
    forceReinitialize?: boolean,
  ) => void;
  onResetTrackerForSet: () => void;
  onSetTrackerSide: (side: AnatomicalSide) => void;
  /** Optional authenticated account namespace for isolated local history/recovery. */
  accountId?: string | null;
  repository?: WorkoutRepository;
}

export interface UseWorkoutSessionResult {
  session: WorkoutSession | null;
  lastWorkoutEvent: WorkoutSessionEvent | null;
  isHydrated: boolean;
  isWorkoutActive: boolean;
  isActiveSet: boolean;
  liveDurations: WorkoutDurationBreakdown;
  pendingRecovery: WorkoutSession | null;
  recoveryError: string | null;
  history: WorkoutHistoryEntry[];
  isLoadingHistory: boolean;
  historyError: string | null;
  completedSummary: WorkoutSummary | null;
  saveStatus: WorkoutSaveStatus;
  saveError: string | null;
  storageInfo: { backendName: string; isPersistent: boolean };
  lastActionError: string | null;
  startNewWorkout: (options: CreateWorkoutOptions) => boolean;
  startSet: () => boolean;
  completeSet: (options?: { startRest?: boolean }) => boolean;
  completeSetManually: (options?: {
    manualReps?: number;
    manualHoldDurationSec?: number;
    startRest?: boolean;
  }) => boolean;
  cancelActiveSet: () => boolean;
  skipRest: () => boolean;
  addRestTime: (deltaSec: number) => boolean;
  pauseWorkout: () => boolean;
  resumeWorkout: () => boolean;
  selectWorkoutExercise: (indexOrInstanceId: number | string) => boolean;
  moveToNextExercise: () => boolean;
  skipCurrentExercise: () => boolean;
  updateActiveExerciseSide: (side: AnatomicalSide) => boolean;
  finishWorkout: () => Promise<WorkoutSummary | null>;
  retrySaveSummary: () => Promise<boolean>;
  discardWorkout: () => Promise<boolean>;
  dismissSummary: () => void;
  resumeRecoveredWorkout: () => boolean;
  discardRecoveredWorkout: () => Promise<void>;
  deleteHistoryEntry: (workoutId: string) => Promise<boolean>;
  refreshHistory: () => Promise<void>;
}

export function useWorkoutSession(
  params: UseWorkoutSessionParams,
): UseWorkoutSessionResult {
  const {
    exerciseOutput,
    trackerGeneration,
    getTrackerGeneration,
    isStale,
    isReadinessConfirmed,
    readinessRawState,
    onSyncTrackerToExercise,
    onResetTrackerForSet,
    onSetTrackerSide,
    accountId = null,
    repository: injectedRepository,
  } = params;

  const managerRef = useRef<WorkoutSessionManager | null>(null);
  if (managerRef.current === null) {
    managerRef.current = new WorkoutSessionManager();
  }

  const repositoryRef = useRef<WorkoutRepository | null>(null);
  if (repositoryRef.current === null) {
    repositoryRef.current =
      injectedRepository ?? new WorkoutRepository({ accountNamespace: accountId });
  }

  const [session, setSession] = useState<WorkoutSession | null>(null);
  const [lastWorkoutEvent, setLastWorkoutEvent] =
    useState<WorkoutSessionEvent | null>(null);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [liveDurations, setLiveDurations] = useState<WorkoutDurationBreakdown>(() =>
    managerRef.current!.getLiveDurations(),
  );
  const [pendingRecovery, setPendingRecovery] = useState<WorkoutSession | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [history, setHistory] = useState<WorkoutHistoryEntry[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [completedSummary, setCompletedSummary] = useState<WorkoutSummary | null>(null);
  const [saveStatus, setSaveStatus] = useState<WorkoutSaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastActionError, setLastActionError] = useState<string | null>(null);

  const isFinishingRef = useRef<boolean>(false);
  const isHydratedRef = useRef<boolean>(false);
  const pendingRecoveryRef = useRef<WorkoutSession | null>(null);
  pendingRecoveryRef.current = pendingRecovery;

  const persistSnapshotIfUnfinished = useCallback((nextSession: WorkoutSession | null) => {
    if (
      !nextSession ||
      nextSession.status === WorkoutSessionStatus.COMPLETED ||
      nextSession.status === WorkoutSessionStatus.CANCELLED
    ) {
      return;
    }
    void repositoryRef.current!.saveUnfinishedWorkout(nextSession);
  }, []);

  const refreshHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    const result = await repositoryRef.current!.loadWorkoutHistory();
    if (result.ok) {
      setHistory(result.entries);
      setHistoryError(null);
    } else {
      setHistory(result.entries);
      setHistoryError(result.error ?? 'Unable to load local workout history.');
    }
    setIsLoadingHistory(false);
  }, []);

  // Switch account namespace cleanly when auth state changes so User B never
  // sees User A's cached history or unfinished recovery snapshots.
  const prevAccountIdRef = useRef<string | null>(accountId);
  useEffect(() => {
    if (prevAccountIdRef.current === accountId) return;
    prevAccountIdRef.current = accountId;
    repositoryRef.current!.setAccountNamespace(accountId);
    let cancelled = false;
    setIsLoadingHistory(true);
    void repositoryRef.current!.reconcileStartupState().then((res) => {
      if (cancelled) return;
      setHistory(res.history.ok ? res.history.entries : []);
      setHistoryError(res.history.ok ? null : (res.history.error ?? null));
      setPendingRecovery(res.unfinished.ok ? res.unfinished.session : null);
      setRecoveryError(res.unfinished.ok ? null : (res.unfinished.error ?? null));
      setIsLoadingHistory(false);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // Load local history and reconcile any unfinished workout snapshot on mount
  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      const reconciled = await repositoryRef.current!.reconcileStartupState();
      if (!mounted) return;

      const { history: historyRes, unfinished: unfinishedRes } = reconciled;
      if (historyRes.ok) {
        setHistory(historyRes.entries);
        setHistoryError(null);
      } else {
        setHistory(historyRes.entries);
        setHistoryError(historyRes.error ?? 'Unable to load local workout history.');
      }
      setIsLoadingHistory(false);

      if (unfinishedRes.ok && unfinishedRes.session) {
        setPendingRecovery(unfinishedRes.session);
        setRecoveryError(null);
      } else if (!unfinishedRes.ok && unfinishedRes.error) {
        setPendingRecovery(null);
        setRecoveryError(unfinishedRes.error);
      } else {
        setPendingRecovery(null);
        setRecoveryError(null);
      }

      isHydratedRef.current = true;
      setIsHydrated(true);
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, []);

  const lastPersistedHoldWholeSecRef = useRef<number>(-1);

  // Ingest AI exercise tracker outputs into the active workout set
  useEffect(() => {
    if (!session || session.status !== WorkoutSessionStatus.ACTIVE_SET) {
      lastPersistedHoldWholeSecRef.current = -1;
      return;
    }
    const result = managerRef.current!.ingestTrackerOutput(
      exerciseOutput,
      trackerGeneration,
      {
        isStale,
        isReadinessConfirmed,
        readinessRawState,
      },
    );
    const hasRepUpdate = result.deltaReps > 0;
    const hasHoldUpdate = (result.deltaHoldSec ?? 0) > 0;
    if ((hasRepUpdate || hasHoldUpdate) && result.session) {
      setSession(result.session);
      if (result.event) setLastWorkoutEvent(result.event);
      if (hasRepUpdate) {
        persistSnapshotIfUnfinished(result.session);
      } else if (hasHoldUpdate) {
        const wholeSec = Math.floor(
          result.session.activeSet?.actualHoldDurationSec ?? 0,
        );
        if (wholeSec > lastPersistedHoldWholeSecRef.current) {
          lastPersistedHoldWholeSecRef.current = wholeSec;
          persistSnapshotIfUnfinished(result.session);
        }
      }
    }
  }, [
    exerciseOutput,
    trackerGeneration,
    isStale,
    isReadinessConfirmed,
    readinessRawState,
    session?.status,
    persistSnapshotIfUnfinished,
  ]);

  // Periodic tick for rest timer and live workout duration display
  const isWorkoutActive =
    session !== null &&
    session.status !== WorkoutSessionStatus.COMPLETED &&
    session.status !== WorkoutSessionStatus.CANCELLED;

  useEffect(() => {
    if (!isWorkoutActive) {
      return undefined;
    }

    const intervalMs = session?.status === WorkoutSessionStatus.RESTING ? 250 : 1000;
    const intervalId = setInterval(() => {
      if (managerRef.current!.getSession()?.status === WorkoutSessionStatus.RESTING) {
        const tickRes = managerRef.current!.tickRest();
        if (tickRes.session) {
          setSession(tickRes.session);
          if (tickRes.event?.type === 'REST_COMPLETED') {
            setLastWorkoutEvent(tickRes.event);
            persistSnapshotIfUnfinished(tickRes.session);
          }
        }
      }
      setLiveDurations(managerRef.current!.getLiveDurations());
    }, intervalMs);

    return () => clearInterval(intervalId);
  }, [isWorkoutActive, session?.status, persistSnapshotIfUnfinished]);

  // AppState background/foreground lifecycle handling
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        const res = managerRef.current!.handleAppBackground();
        if (res.session) {
          setSession(res.session);
          persistSnapshotIfUnfinished(res.session);
        }
      } else {
        const res = managerRef.current!.handleAppForeground();
        if (res.session) {
          setSession(res.session);
          if (res.event?.type === 'REST_COMPLETED') {
            persistSnapshotIfUnfinished(res.session);
          }
        }
        setLiveDurations(managerRef.current!.getLiveDurations());
      }
    });
    return () => sub.remove();
  }, [persistSnapshotIfUnfinished]);

  // -------------------------------------------------------------------------
  // Workout Actions
  // -------------------------------------------------------------------------

  const startNewWorkout = useCallback(
    (options: CreateWorkoutOptions): boolean => {
      if (!isHydratedRef.current) {
        setLastActionError(
          'Local workout storage is still loading. Please wait a moment.',
        );
        return false;
      }
      if (pendingRecoveryRef.current !== null) {
        setLastActionError(
          'Resume or discard the unfinished workout before starting a new one.',
        );
        return false;
      }
      const created = managerRef.current!.createWorkout(options);
      if (!created.ok) {
        setLastActionError(created.reason ?? 'Could not create workout.');
        return false;
      }
      const started = managerRef.current!.startWorkout();
      if (!started.ok || !started.session) {
        setLastActionError(started.reason ?? 'Could not start workout.');
        return false;
      }

      const firstExercise = started.session.exercises[started.session.activeExerciseIndex];
      if (firstExercise) {
        onSyncTrackerToExercise(
          firstExercise.exerciseId,
          firstExercise.selectedSide,
          true,
        );
      }

      setCompletedSummary(null);
      setSaveStatus('idle');
      setSaveError(null);
      setLastActionError(null);
      setSession(started.session);
      if (started.event) setLastWorkoutEvent(started.event);
      setLiveDurations(managerRef.current!.getLiveDurations());
      persistSnapshotIfUnfinished(started.session);
      return true;
    },
    [onSyncTrackerToExercise, persistSnapshotIfUnfinished],
  );

  const startSet = useCallback((): boolean => {
    const current = managerRef.current!.getSession();
    if (!current || current.status !== WorkoutSessionStatus.READY) {
      setLastActionError('Workout must be READY before starting a set.');
      return false;
    }

    const activeExercise = current.exercises[current.activeExerciseIndex];
    if (activeExercise) {
      onSyncTrackerToExercise(
        activeExercise.exerciseId,
        activeExercise.selectedSide,
        false,
      );
    }
    onResetTrackerForSet();
    const freshGeneration = getTrackerGeneration();

    const res = managerRef.current!.startSet(freshGeneration);
    if (!res.ok || !res.session) {
      setLastActionError(res.reason ?? 'Unable to start set.');
      return false;
    }

    setLastActionError(null);
    setSession(res.session);
    if (res.event) setLastWorkoutEvent(res.event);
    setLiveDurations(managerRef.current!.getLiveDurations());
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [
    getTrackerGeneration,
    onResetTrackerForSet,
    onSyncTrackerToExercise,
    persistSnapshotIfUnfinished,
  ]);

  const completeSet = useCallback(
    (options?: { startRest?: boolean }): boolean => {
      const res = managerRef.current!.completeSet(options);
      if (!res.ok || !res.session) {
        setLastActionError(res.reason ?? 'Unable to complete set.');
        return false;
      }
      onResetTrackerForSet();
      setLastActionError(null);
      setSession(res.session);
      if (res.event) setLastWorkoutEvent(res.event);
      setLiveDurations(managerRef.current!.getLiveDurations());
      persistSnapshotIfUnfinished(res.session);
      return true;
    },
    [onResetTrackerForSet, persistSnapshotIfUnfinished],
  );

  const cancelActiveSet = useCallback((): boolean => {
    const res = managerRef.current!.cancelActiveSet();
    if (!res.ok || !res.session) {
      setLastActionError(res.reason ?? 'Unable to cancel set.');
      return false;
    }
    onResetTrackerForSet();
    setLastActionError(null);
    setSession(res.session);
    setLiveDurations(managerRef.current!.getLiveDurations());
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [onResetTrackerForSet, persistSnapshotIfUnfinished]);

  const skipRest = useCallback((): boolean => {
    const res = managerRef.current!.skipRest();
    if (!res.ok || !res.session) {
      setLastActionError(res.reason ?? 'Unable to skip rest.');
      return false;
    }
    setLastActionError(null);
    setSession(res.session);
    setLiveDurations(managerRef.current!.getLiveDurations());
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [persistSnapshotIfUnfinished]);

  const addRestTime = useCallback(
    (deltaSec: number): boolean => {
      const res = managerRef.current!.addRestTime(deltaSec);
      if (!res.ok || !res.session) {
        setLastActionError(res.reason ?? 'Unable to add rest time.');
        return false;
      }
      setLastActionError(null);
      setSession(res.session);
      persistSnapshotIfUnfinished(res.session);
      return true;
    },
    [persistSnapshotIfUnfinished],
  );

  const pauseWorkout = useCallback((): boolean => {
    const res = managerRef.current!.pauseWorkout('user');
    if (!res.ok || !res.session) {
      setLastActionError(res.reason ?? 'Unable to pause workout.');
      return false;
    }
    setLastActionError(null);
    setSession(res.session);
    setLiveDurations(managerRef.current!.getLiveDurations());
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [persistSnapshotIfUnfinished]);

  const resumeWorkout = useCallback((): boolean => {
    const current = managerRef.current!.getSession();
    if (!current || current.status !== WorkoutSessionStatus.PAUSED) {
      setLastActionError('Workout is not paused.');
      return false;
    }

    let freshGen: number | undefined;
    if (current.lastActiveStatusBeforePause === WorkoutSessionStatus.ACTIVE_SET) {
      const activeExercise = current.exercises[current.activeExerciseIndex];
      if (activeExercise) {
        onSyncTrackerToExercise(
          activeExercise.exerciseId,
          activeExercise.selectedSide,
          false,
        );
      }
      onResetTrackerForSet();
      freshGen = getTrackerGeneration();
    }

    const res = managerRef.current!.resumeWorkout(freshGen);
    if (!res.ok || !res.session) {
      setLastActionError(res.reason ?? 'Unable to resume workout.');
      return false;
    }

    setLastActionError(null);
    setSession(res.session);
    setLiveDurations(managerRef.current!.getLiveDurations());
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [
    getTrackerGeneration,
    onResetTrackerForSet,
    onSyncTrackerToExercise,
    persistSnapshotIfUnfinished,
  ]);

  const selectWorkoutExercise = useCallback(
    (indexOrInstanceId: number | string): boolean => {
      const res = managerRef.current!.selectWorkoutExercise(indexOrInstanceId);
      if (!res.ok || !res.session) {
        setLastActionError(res.reason ?? 'Unable to switch workout exercise.');
        return false;
      }

      const nextExercise = res.session.exercises[res.session.activeExerciseIndex];
      if (nextExercise) {
        onSyncTrackerToExercise(
          nextExercise.exerciseId,
          nextExercise.selectedSide,
          true,
        );
      }

      setLastActionError(null);
      setSession(res.session);
      persistSnapshotIfUnfinished(res.session);
      return true;
    },
    [onSyncTrackerToExercise, persistSnapshotIfUnfinished],
  );

  const moveToNextExercise = useCallback((): boolean => {
    const current = managerRef.current!.getSession();
    if (!current) return false;
    return selectWorkoutExercise(current.activeExerciseIndex + 1);
  }, [selectWorkoutExercise]);

  const completeSetManually = useCallback(
    (options?: {
      manualReps?: number;
      manualHoldDurationSec?: number;
      startRest?: boolean;
    }): boolean => {
      const res = managerRef.current!.completeSetManually(options);
      if (!res.ok || !res.session) {
        setLastActionError(res.reason ?? 'Unable to record manual completion.');
        return false;
      }
      setLastActionError(null);
      setSession(res.session);
      if (res.event) setLastWorkoutEvent(res.event);
      persistSnapshotIfUnfinished(res.session);
      return true;
    },
    [persistSnapshotIfUnfinished],
  );

  const skipCurrentExercise = useCallback((): boolean => {
    const res = managerRef.current!.skipCurrentExercise();
    if (!res.ok || !res.session) {
      setLastActionError(res.reason ?? 'Unable to skip exercise.');
      return false;
    }
    const nextExercise = res.session.exercises[res.session.activeExerciseIndex];
    if (nextExercise) {
      onSyncTrackerToExercise(
        nextExercise.exerciseId,
        nextExercise.selectedSide,
        true,
      );
    }
    setLastActionError(null);
    setSession(res.session);
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [onSyncTrackerToExercise, persistSnapshotIfUnfinished]);

  const updateActiveExerciseSide = useCallback(
    (side: AnatomicalSide): boolean => {
      const current = managerRef.current!.getSession();
      if (!current) return false;
      const activeExercise = current.exercises[current.activeExerciseIndex];
      if (!activeExercise) return false;

      const res = managerRef.current!.updateExerciseConfig(activeExercise.instanceId, {
        selectedSide: side,
      });
      if (!res.ok || !res.session) {
        setLastActionError(res.reason ?? 'Unable to change anatomical side.');
        return false;
      }

      onSetTrackerSide(side);
      setLastActionError(null);
      setSession(res.session);
      persistSnapshotIfUnfinished(res.session);
      return true;
    },
    [onSetTrackerSide, persistSnapshotIfUnfinished],
  );

  const persistCompletedSummary = useCallback(
    async (summary: WorkoutSummary): Promise<boolean> => {
      setSaveStatus('saving');
      setSaveError(null);

      const writeRes = await repositoryRef.current!.saveCompletedWorkout(summary);
      if (writeRes.ok) {
        setSaveStatus('saved');
        setSaveError(null);
        await refreshHistory();
        return true;
      }

      setSaveStatus('error');
      setSaveError(writeRes.error ?? 'Failed to save workout to local history.');
      return false;
    },
    [refreshHistory],
  );

  const finishWorkout = useCallback(async (): Promise<WorkoutSummary | null> => {
    if (isFinishingRef.current) {
      return completedSummary;
    }
    isFinishingRef.current = true;
    try {
      const res = managerRef.current!.finishWorkout();
      if (!res.ok || !res.summary) {
        setLastActionError(res.reason ?? 'Unable to finish workout.');
        return null;
      }

      onResetTrackerForSet();
      setLastActionError(null);
      setSession(res.session);
      if (res.event) setLastWorkoutEvent(res.event);
      setLiveDurations(managerRef.current!.getLiveDurations());
      setCompletedSummary(res.summary);

      await persistCompletedSummary(res.summary);
      return res.summary;
    } finally {
      isFinishingRef.current = false;
    }
  }, [completedSummary, onResetTrackerForSet, persistCompletedSummary]);

  const retrySaveSummary = useCallback(async (): Promise<boolean> => {
    if (!completedSummary) {
      return false;
    }
    return persistCompletedSummary(completedSummary);
  }, [completedSummary, persistCompletedSummary]);

  const discardWorkout = useCallback(async (): Promise<boolean> => {
    const res = managerRef.current!.discardWorkout();
    if (!res.ok) {
      setLastActionError(res.reason ?? 'Unable to discard workout.');
      return false;
    }
    managerRef.current!.clearClosedWorkout();
    onResetTrackerForSet();
    await repositoryRef.current!.clearUnfinishedWorkout();
    setLastActionError(null);
    setSession(null);
    setCompletedSummary(null);
    setLiveDurations(managerRef.current!.getLiveDurations());
    return true;
  }, [onResetTrackerForSet]);

  const dismissSummary = useCallback(() => {
    managerRef.current!.clearClosedWorkout();
    setCompletedSummary(null);
    setSession(null);
    setSaveStatus('idle');
    setSaveError(null);
  }, []);

  const resumeRecoveredWorkout = useCallback((): boolean => {
    if (!pendingRecovery) return false;
    const res = managerRef.current!.restoreFromSnapshot(pendingRecovery);
    if (!res.ok || !res.session) {
      setRecoveryError(res.reason ?? 'Could not restore unfinished workout.');
      return false;
    }

    const activeExercise = res.session.exercises[res.session.activeExerciseIndex];
    if (activeExercise) {
      // Always initialize a fresh tracker on recovery so no stale stage history exists
      onSyncTrackerToExercise(
        activeExercise.exerciseId,
        activeExercise.selectedSide,
        true,
      );
    }

    setPendingRecovery(null);
    setRecoveryError(null);
    setSession(res.session);
    setLiveDurations(managerRef.current!.getLiveDurations());
    persistSnapshotIfUnfinished(res.session);
    return true;
  }, [onSyncTrackerToExercise, pendingRecovery, persistSnapshotIfUnfinished]);

  const discardRecoveredWorkout = useCallback(async (): Promise<void> => {
    await repositoryRef.current!.clearUnfinishedWorkout();
    setPendingRecovery(null);
    setRecoveryError(null);
  }, []);

  const deleteHistoryEntry = useCallback(
    async (workoutId: string): Promise<boolean> => {
      const res = await repositoryRef.current!.deleteWorkout(workoutId);
      if (res.ok) {
        await refreshHistory();
        return true;
      }
      setHistoryError(res.error ?? 'Failed to delete workout.');
      return false;
    },
    [refreshHistory],
  );

  return {
    session,
    lastWorkoutEvent,
    isHydrated,
    isWorkoutActive,
    isActiveSet: session?.status === WorkoutSessionStatus.ACTIVE_SET,
    liveDurations,
    pendingRecovery,
    recoveryError,
    history,
    isLoadingHistory,
    historyError,
    completedSummary,
    saveStatus,
    saveError,
    storageInfo: repositoryRef.current!.getStorageInfo(),
    lastActionError,
    startNewWorkout,
    startSet,
    completeSet,
    completeSetManually,
    cancelActiveSet,
    skipRest,
    addRestTime,
    pauseWorkout,
    resumeWorkout,
    selectWorkoutExercise,
    moveToNextExercise,
    skipCurrentExercise,
    updateActiveExerciseSide,
    finishWorkout,
    retrySaveSummary,
    discardWorkout,
    dismissSummary,
    resumeRecoveredWorkout,
    discardRecoveredWorkout,
    deleteHistoryEntry,
    refreshHistory,
  };
}
