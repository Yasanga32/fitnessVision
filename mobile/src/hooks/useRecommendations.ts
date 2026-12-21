/**
 * React Hook for Offline Personalized Recommendations & Weekly Plans (STEP 7.4).
 *
 * - Runs pure recommendation computation outside camera-frame loops.
 * - Uses account-scoped `RecommendationRepository` (Guest vs Authenticated).
 * - Respects `isSessionProtected` so active sets and camera setup are never
 *   interrupted or mutated mid-workout.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExerciseTrackingMode } from '../types/exercise';
import type { TrainingDay, UserProfile } from '../types/profile';
import type { WorkoutProgram } from '../types/program';
import type {
  WorkoutExerciseConfiguration,
  WorkoutHistoryEntry,
} from '../types/workout';
import { INITIAL_WORKOUT_PROGRAMS } from '../workouts/workoutPrograms';
import {
  ProgressionAction,
  ProgressionVariable,
  type PerceivedDifficulty,
  type RecommendationPreferences,
  type RecommendationResult,
  type RecommendationStateEnvelope,
  type UserTrainingFeedback,
} from '../recommendations/recommendationTypes';
import { generateRecommendations } from '../recommendations/recommendationEngine';
import {
  getWeekStartIso,
  substituteWeeklyPlanDay,
} from '../recommendations/trainingPlanGenerator';
import {
  createDefaultRecommendationEnvelope,
  RecommendationRepository,
} from '../recommendations/recommendationRepository';

export interface UseRecommendationsParams {
  profile: UserProfile | null;
  history: readonly WorkoutHistoryEntry[];
  accountId?: string | null;
  isSessionProtected: boolean;
  programs?: readonly WorkoutProgram[];
  repository?: RecommendationRepository;
}

export interface UseRecommendationsResult {
  result: RecommendationResult;
  preferences: RecommendationPreferences;
  weeklyGoalSnapshots: Readonly<Record<string, number>>;
  feedbackHistory: readonly UserTrainingFeedback[];
  isHydrated: boolean;
  recordFeedback: (feedback: {
    workoutId: string;
    programId: string | null;
    perceivedDifficulty: PerceivedDifficulty;
    rpe1To10?: number | null;
    fatigueLevel1To5?: number | null;
    sorenessLevel1To5?: number | null;
    painReported?: boolean;
    userEnteredWeightKg?: number | null;
  }) => Promise<boolean>;
  dismissProgram: (programId: string) => Promise<boolean>;
  clearDismissals: () => Promise<boolean>;
  acceptProgression: (progressionId: string) => Promise<boolean>;
  updatePreferences: (
    patch: Partial<RecommendationPreferences>,
  ) => Promise<boolean>;
  regenerateWeeklyPlan: () => Promise<boolean>;
  substitutePlanDay: (day: TrainingDay, programId: string) => Promise<boolean>;
  resetRecommendationPlan: () => Promise<boolean>;
  applyAcceptedProgressions: (
    exercises: WorkoutExerciseConfiguration[],
  ) => WorkoutExerciseConfiguration[];
}

export function useRecommendations(
  params: UseRecommendationsParams,
): UseRecommendationsResult {
  const {
    profile,
    history,
    accountId = null,
    isSessionProtected,
    programs = INITIAL_WORKOUT_PROGRAMS,
    repository: injectedRepo,
  } = params;

  const repoRef = useRef<RecommendationRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current =
      injectedRepo ?? new RecommendationRepository(undefined, undefined, accountId);
  }

  const [envelope, setEnvelope] = useState<RecommendationStateEnvelope>(() =>
    createDefaultRecommendationEnvelope(),
  );
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [forceRegenCounter, setForceRegenCounter] = useState<number>(0);

  // Switch account namespace cleanly when auth account changes
  useEffect(() => {
    let mounted = true;
    repoRef.current!.setAccountNamespace(accountId);
    void repoRef.current!.loadState().then((res) => {
      if (!mounted) return;
      setEnvelope(res.state);
      setIsHydrated(true);
    });
    return () => {
      mounted = false;
    };
  }, [accountId]);

  const result = useMemo<RecommendationResult>(() => {
    return generateRecommendations(
      {
        profile,
        history,
        programs,
        feedbackHistory: envelope.feedbackHistory,
        preferences: envelope.preferences,
        dismissedProgramIds: envelope.dismissedProgramIds,
        acceptedProgressionIds: envelope.acceptedProgressionIds,
        existingPlan: envelope.activePlan,
        nowMs: Date.now(),
      },
      { forceRegeneratePlan: forceRegenCounter > 0 },
    );
  }, [profile, history, programs, envelope, forceRegenCounter]);

  const persistEnvelope = useCallback(
    async (next: RecommendationStateEnvelope): Promise<boolean> => {
      const saved = await repoRef.current!.saveState(next);
      setEnvelope(saved.state);
      return saved.ok;
    },
    [],
  );

  const recordFeedback = useCallback(
    async (fb: {
      workoutId: string;
      programId: string | null;
      perceivedDifficulty: PerceivedDifficulty;
      rpe1To10?: number | null;
      fatigueLevel1To5?: number | null;
      sorenessLevel1To5?: number | null;
      painReported?: boolean;
      userEnteredWeightKg?: number | null;
    }): Promise<boolean> => {
      const now = Date.now();
      const entry: UserTrainingFeedback = {
        id: `fb_${fb.workoutId}_${now}`,
        workoutId: fb.workoutId,
        programId: fb.programId,
        recordedAtMs: now,
        perceivedDifficulty: fb.perceivedDifficulty,
        rpe1To10: fb.rpe1To10 ?? null,
        fatigueLevel1To5: fb.fatigueLevel1To5 ?? null,
        sorenessLevel1To5: fb.sorenessLevel1To5 ?? null,
        painReported: Boolean(fb.painReported),
        userEnteredWeightKg: fb.userEnteredWeightKg ?? null,
      };
      const filtered = envelope.feedbackHistory.filter(
        (existing) => existing.workoutId !== fb.workoutId,
      );
      return persistEnvelope({
        ...envelope,
        feedbackHistory: [entry, ...filtered],
      });
    },
    [envelope, persistEnvelope],
  );

  const dismissProgram = useCallback(
    async (programId: string): Promise<boolean> => {
      if (isSessionProtected) return false;
      return persistEnvelope({
        ...envelope,
        dismissedProgramIds: Array.from(
          new Set([...envelope.dismissedProgramIds, programId]),
        ),
      });
    },
    [envelope, isSessionProtected, persistEnvelope],
  );

  const clearDismissals = useCallback(async (): Promise<boolean> => {
    if (isSessionProtected) return false;
    return persistEnvelope({
      ...envelope,
      dismissedProgramIds: [],
    });
  }, [envelope, isSessionProtected, persistEnvelope]);

  const acceptProgression = useCallback(
    async (progressionId: string): Promise<boolean> => {
      if (isSessionProtected) return false;
      return persistEnvelope({
        ...envelope,
        acceptedProgressionIds: Array.from(
          new Set([...envelope.acceptedProgressionIds, progressionId]),
        ),
      });
    },
    [envelope, isSessionProtected, persistEnvelope],
  );

  const updatePreferences = useCallback(
    async (patch: Partial<RecommendationPreferences>): Promise<boolean> => {
      if (isSessionProtected) return false;
      setForceRegenCounter((c) => c + 1);
      const nextPrefs = { ...envelope.preferences, ...patch };
      const currentWeekIso = getWeekStartIso(Date.now());
      // Record ONLY the current week's goal snapshot — never overwrite past weeks
      const nextSnapshots = {
        ...(envelope.weeklyGoalSnapshots ?? {}),
        [currentWeekIso]: nextPrefs.daysPerWeek,
      };
      return persistEnvelope({
        ...envelope,
        preferences: nextPrefs,
        weeklyGoalSnapshots: nextSnapshots,
        activePlan: null,
      });
    },
    [envelope, isSessionProtected, persistEnvelope],
  );

  const regenerateWeeklyPlan = useCallback(async (): Promise<boolean> => {
    if (isSessionProtected) return false;
    setForceRegenCounter((c) => c + 1);
    return persistEnvelope({
      ...envelope,
      activePlan: null,
    });
  }, [envelope, isSessionProtected, persistEnvelope]);

  const substitutePlanDay = useCallback(
    async (day: TrainingDay, programId: string): Promise<boolean> => {
      if (isSessionProtected) return false;
      const replacement = result.rankedWorkouts.find(
        (r) => r.program.id === programId,
      );
      if (!replacement) return false;
      const updatedPlan = substituteWeeklyPlanDay(
        result.weeklyPlan,
        day,
        replacement,
      );
      return persistEnvelope({
        ...envelope,
        activePlan: updatedPlan,
      });
    },
    [envelope, isSessionProtected, persistEnvelope, result],
  );

  const resetRecommendationPlan = useCallback(async (): Promise<boolean> => {
    if (isSessionProtected) return false;
    setForceRegenCounter(0);
    const reset = await repoRef.current!.resetState();
    setEnvelope(reset.state);
    return reset.ok;
  }, [isSessionProtected]);

  /**
   * Applies user-accepted progressions to future workout exercise targets
   * before starting a new workout. Never mutates completed history records.
   */
  const applyAcceptedProgressions = useCallback(
    (
      exercises: WorkoutExerciseConfiguration[],
    ): WorkoutExerciseConfiguration[] => {
      const accepted = result.progressions.filter((p) => p.accepted);
      if (accepted.length === 0) return exercises;

      return exercises.map((ex) => {
        const match = accepted.find((p) => p.exerciseId === ex.exerciseId);
        if (!match) return ex;
        if (
          match.variable === ProgressionVariable.REPS &&
          (match.action === ProgressionAction.INCREASE ||
            match.action === ProgressionAction.REDUCE)
        ) {
          return { ...ex, targetRepsPerSet: match.suggestedValue };
        }
        if (match.variable === ProgressionVariable.SETS) {
          return { ...ex, targetSets: match.suggestedValue };
        }
        if (
          match.variable === ProgressionVariable.HOLD_SEC &&
          ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION
        ) {
          return { ...ex, targetHoldDurationSec: match.suggestedValue };
        }
        return ex;
      });
    },
    [result.progressions],
  );

  return {
    result,
    preferences: envelope.preferences,
    weeklyGoalSnapshots: envelope.weeklyGoalSnapshots ?? {},
    feedbackHistory: envelope.feedbackHistory,
    isHydrated,
    recordFeedback,
    dismissProgram,
    clearDismissals,
    acceptProgression,
    updatePreferences,
    regenerateWeeklyPlan,
    substitutePlanDay,
    resetRecommendationPlan,
    applyAcceptedProgressions,
  };
}
