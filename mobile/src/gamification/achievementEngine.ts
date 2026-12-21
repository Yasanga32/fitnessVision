/**
 * Deterministic Achievement Evaluation Engine (STEP 7.7, Section 5).
 *
 * Uses existing verified STEP 7.4 and STEP 7.5 analytics contracts.
 * Never fabricates achievements from unavailable data.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  UserTrainingFeedback,
  WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes.ts';
import type {
  PersonalRecord,
  TrainingConsistencySummary,
} from '../analytics/analyticsTypes.ts';
import { ACHIEVEMENT_REGISTRY } from './achievementRegistry.ts';
import {
  AchievementStatus,
  type UnlockedAchievement,
} from './gamificationTypes.ts';

export function evaluateAchievements(params: {
  completedWorkouts: readonly WorkoutHistoryEntry[];
  personalRecords: readonly PersonalRecord[];
  consistency: TrainingConsistencySummary;
  feedbackHistory: readonly UserTrainingFeedback[];
  activePlan: WeeklyTrainingPlan | null;
  existingUnlockTimestamps: Readonly<Record<string, number>>;
  nowMs: number;
}): UnlockedAchievement[] {
  const {
    completedWorkouts,
    personalRecords,
    consistency,
    feedbackHistory,
    activePlan,
    existingUnlockTimestamps,
    nowMs,
  } = params;

  const workoutCount = completedWorkouts.filter(
    (w) => w?.summary?.status === 'COMPLETED',
  ).length;
  const distinctPrExercises = new Set(personalRecords.map((p) => p.exerciseId))
    .size;
  const improvementsCount = personalRecords.filter(
    (p) => p.previousValue !== null && p.value > p.previousValue,
  ).length;
  const planCompletedCount =
    activePlan &&
    activePlan.scheduledCount > 0 &&
    activePlan.completedCount >= activePlan.scheduledCount
      ? 1
      : 0;
  const recoveryReflectionsCount = feedbackHistory.filter(
    (f) =>
      f.fatigueLevel1To5 != null ||
      f.sorenessLevel1To5 != null ||
      f.painReported === true,
  ).length;

  const valueById: Record<string, number> = {
    ach_first_workout: workoutCount,
    ach_workouts_5: workoutCount,
    ach_workouts_10: workoutCount,
    ach_workouts_25: workoutCount,
    ach_workouts_50: workoutCount,
    ach_workouts_100: workoutCount,
    ach_first_weekly_goal: consistency.weeksMeetingGoalCount,
    ach_weekly_streak_2: consistency.weeklyGoalStreakWeeks,
    ach_weekly_streak_4: consistency.weeklyGoalStreakWeeks,
    ach_first_pr: personalRecords.length,
    ach_prs_3_exercises: distinctPrExercises,
    ach_first_improvement: improvementsCount,
    ach_first_feedback: feedbackHistory.length,
    ach_first_completed_plan: planCompletedCount,
    ach_first_recovery_reflection: recoveryReflectionsCount,
  };

  return ACHIEVEMENT_REGISTRY.map((definition) => {
    const rawValue = Math.max(0, valueById[definition.id] ?? 0);
    const clamped = Math.min(definition.targetValue, rawValue);
    const unlocked = rawValue >= definition.targetValue;
    const progressPercent = Math.min(
      100,
      Math.round((clamped / Math.max(1, definition.targetValue)) * 100),
    );
    const status: AchievementStatus = unlocked
      ? AchievementStatus.UNLOCKED
      : rawValue > 0
        ? AchievementStatus.IN_PROGRESS
        : AchievementStatus.LOCKED;

    return {
      definition,
      status,
      currentValue: clamped,
      targetValue: definition.targetValue,
      progressPercent,
      unlockedAtMs: unlocked
        ? (existingUnlockTimestamps[definition.id] ?? nowMs)
        : null,
    };
  });
}
