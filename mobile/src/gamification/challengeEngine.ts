/**
 * Personalized Weekly Challenges Engine (STEP 7.7, Section 7).
 *
 * - Respects available equipment, current training plan, and recovery/safety
 *   restrictions (NEVER rewards training through pain or exceeding workload).
 * - Uses deterministic weekly challenge IDs (`ch_<weekStartIso>_<slug>`) for
 *   idempotent XP rewards.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  RecommendationResult,
  UserTrainingFeedback,
} from '../recommendations/recommendationTypes.ts';
import type { TrainingConsistencySummary } from '../analytics/analyticsTypes.ts';
import { getWeekStartIso } from '../recommendations/trainingPlanGenerator.ts';
import { XP_REWARDS } from './xpEngine.ts';
import {
  WeeklyChallengeStatus,
  type WeeklyChallenge,
} from './gamificationTypes.ts';

export function buildWeeklyChallenges(params: {
  recommendation: RecommendationResult;
  consistency: TrainingConsistencySummary;
  completedWorkouts: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
  nowMs: number;
}): WeeklyChallenge[] {
  const {
    recommendation,
    consistency,
    completedWorkouts,
    feedbackHistory,
  } = params;

  const plan = recommendation.weeklyPlan;
  const weekStartIso = plan.weekStartIso;
  const painPaused = recommendation.recovery.painReported;

  const thisWeekWorkouts = completedWorkouts.filter(
    (w) =>
      w?.summary?.status === 'COMPLETED' &&
      getWeekStartIso(w.summary.finishedAtMs) === weekStartIso,
  );
  const thisWeekFeedback = feedbackHistory.filter(
    (f) => getWeekStartIso(f.recordedAtMs) === weekStartIso,
  );

  const challenges: WeeklyChallenge[] = [];

  // 1. Primary: Complete selected weekly training goal
  const goalTarget = Math.max(1, plan.daysPerWeek);
  const goalCurrent = Math.min(goalTarget, consistency.currentWeekWorkouts);
  const goalDone = goalCurrent >= goalTarget;
  challenges.push({
    id: `ch_${weekStartIso}_weekly_goal`,
    weekStartIso,
    title: `Complete ${goalTarget} Planned Workout(s)`,
    description:
      'Meet your chosen weekly training schedule while respecting planned rest days.',
    targetCount: goalTarget,
    currentCount: goalCurrent,
    progressPercent: Math.round((goalCurrent / goalTarget) * 100),
    status: painPaused
      ? WeeklyChallengeStatus.PAUSED_SAFETY
      : goalDone
        ? WeeklyChallengeStatus.COMPLETED
        : WeeklyChallengeStatus.ACTIVE,
    xpReward: XP_REWARDS.WEEKLY_CHALLENGE,
    safetyNote: painPaused
      ? 'Challenge paused because pain was recently reported. Prioritize rest.'
      : null,
  });

  // 2. Compatible guided workout challenge
  const topProgram = recommendation.rankedWorkouts[0]?.program ?? null;
  if (topProgram) {
    const didGuided = thisWeekWorkouts.some(
      (w) => w.summary.programId !== null && w.summary.programId !== undefined,
    );
    challenges.push({
      id: `ch_${weekStartIso}_guided_workout`,
      weekStartIso,
      title: 'Complete a Guided Workout',
      description: `Finish any compatible guided template such as ${topProgram.name}.`,
      targetCount: 1,
      currentCount: didGuided ? 1 : 0,
      progressPercent: didGuided ? 100 : 0,
      status: painPaused
        ? WeeklyChallengeStatus.PAUSED_SAFETY
        : didGuided
          ? WeeklyChallengeStatus.COMPLETED
          : WeeklyChallengeStatus.ACTIVE,
      xpReward: XP_REWARDS.WEEKLY_CHALLENGE,
      safetyNote: painPaused ? 'Paused while pain is reported.' : null,
    });
  }

  // 3. Healthy reflection habit: optional post-workout feedback
  const didFeedback = thisWeekFeedback.length > 0;
  challenges.push({
    id: `ch_${weekStartIso}_feedback_checkin`,
    weekStartIso,
    title: 'Post-Workout Check-In',
    description:
      'Log optional difficulty or recovery feedback once this week to calibrate future plans.',
    targetCount: 1,
    currentCount: didFeedback ? 1 : 0,
    progressPercent: didFeedback ? 100 : 0,
    status: didFeedback
      ? WeeklyChallengeStatus.COMPLETED
      : WeeklyChallengeStatus.ACTIVE,
    xpReward: XP_REWARDS.WEEKLY_CHALLENGE,
    safetyNote: null,
  });

  return challenges;
}
