/**
 * Deterministic, Idempotent Experience Points (XP) Engine (STEP 7.7, Section 3).
 *
 * Reward Rules:
 * - First completed workout: 100 XP
 * - Regular qualifying completed workout: 50 XP (max 1 workout XP award per local day)
 * - Eligible verified personal record: 25 XP (excludes low-confidence & manual PRs)
 * - Weekly training goal completion: 100 XP per week meeting targetDaysPerWeek
 * - Weekly challenge completion: 100 XP per completed weekly challenge
 *
 * Rebuilding XP deterministically from authoritative completed history guarantees:
 * - Zero duplicate XP across restarts, renders, or repeated callbacks.
 * - Clean automatic reconciliation when a workout is deleted.
 * - Zero XP for unfinished/cancelled workouts, raw reps, or excessive daily workouts.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  PersonalRecord,
  TrainingConsistencySummary,
} from '../analytics/analyticsTypes.ts';
import { toLocalCalendarDayKey } from '../analysis/workoutHistoryAnalytics.ts';
import {
  WeeklyChallengeStatus,
  XPEventType,
  type WeeklyChallenge,
  type XPEvent,
} from './gamificationTypes.ts';

export const XP_REWARDS = {
  FIRST_WORKOUT: 100,
  COMPLETED_WORKOUT: 50,
  PERSONAL_RECORD: 25,
  WEEKLY_GOAL: 100,
  WEEKLY_CHALLENGE: 100,
  MAX_WORKOUT_XP_EVENTS_PER_DAY: 1,
} as const;

export function computeDeterministicXPEvents(params: {
  completedWorkouts: readonly WorkoutHistoryEntry[];
  personalRecords: readonly PersonalRecord[];
  consistency: TrainingConsistencySummary;
  weeklyChallenges: readonly WeeklyChallenge[];
  /** Optional historical weekly goal snapshots; when provided, unverified past weeks do not earn retroactive XP. */
  historicalWeeklyGoals?: Readonly<Record<string, number>>;
}): { events: XPEvent[]; totalXp: number } {
  const {
    completedWorkouts,
    personalRecords,
    consistency,
    weeklyChallenges,
    historicalWeeklyGoals,
  } = params;

  const eventsById = new Map<string, XPEvent>();

  // 1. Completed workouts (chronological oldest -> newest; max 1 workout XP/day)
  const validChronological = completedWorkouts
    .filter((w) => w?.summary?.status === 'COMPLETED' && w.summary.totalCompletedSets > 0)
    .sort((a, b) => {
      if (a.summary.finishedAtMs !== b.summary.finishedAtMs) {
        return a.summary.finishedAtMs - b.summary.finishedAtMs;
      }
      return a.id.localeCompare(b.id);
    });

  const awardedWorkoutDays = new Map<string, number>();

  validChronological.forEach((entry, index) => {
    const dayKey = toLocalCalendarDayKey(entry.summary.finishedAtMs);
    const dayCount = awardedWorkoutDays.get(dayKey) ?? 0;
    if (dayCount >= XP_REWARDS.MAX_WORKOUT_XP_EVENTS_PER_DAY) {
      return; // Daily reward cap prevents farming multiple workouts on the same day
    }
    awardedWorkoutDays.set(dayKey, dayCount + 1);

    const isFirst = index === 0;
    const isManualOnly =
      entry.summary.totalReps === 0 &&
      (entry.summary.totalHoldDurationSec ?? 0) === 0 &&
      ((entry.summary.totalManualReps ?? 0) > 0 ||
        (entry.summary.totalManualHoldDurationSec ?? 0) > 0);

    const id = isFirst
      ? `xp_first_workout_${entry.id}`
      : `xp_workout_${entry.id}`;
    eventsById.set(id, {
      id,
      type: isFirst ? XPEventType.FIRST_WORKOUT : XPEventType.COMPLETED_WORKOUT,
      xpAmount: isFirst
        ? XP_REWARDS.FIRST_WORKOUT
        : XP_REWARDS.COMPLETED_WORKOUT,
      label: isFirst
        ? 'First Completed Workout'
        : isManualOnly
          ? 'Completed Workout (Manual Log)'
          : 'Completed Workout',
      sourceId: entry.id,
      awardedAtMs: entry.summary.finishedAtMs,
      dayKey,
      isManualParticipation: isManualOnly,
    });
  });

  // 2. Eligible verified personal records (already filtered for >=70% availability & non-manual)
  for (const pr of personalRecords) {
    const id = `xp_pr_${pr.id}_${pr.workoutId}`;
    eventsById.set(id, {
      id,
      type: XPEventType.PERSONAL_RECORD,
      xpAmount: XP_REWARDS.PERSONAL_RECORD,
      label: `Personal Record: ${pr.displayName}`,
      sourceId: pr.workoutId,
      awardedAtMs: pr.achievedAtMs,
      dayKey: toLocalCalendarDayKey(pr.achievedAtMs),
    });
  }

  // 3. Weekly training goal completions (respecting historical weekly goal snapshots)
  for (const bucket of consistency.weeklyBuckets) {
    const applicableTarget =
      historicalWeeklyGoals !== undefined
        ? historicalWeeklyGoals[bucket.periodKey]
        : consistency.targetDaysPerWeek;
    if (
      applicableTarget !== undefined &&
      bucket.workoutCount >= applicableTarget
    ) {
      const id = `xp_weekly_goal_${bucket.periodKey}`;
      const [y, m, d] = bucket.periodKey.split('-').map(Number);
      const awardedAtMs = new Date(y, m - 1, d + 6, 12, 0, 0).getTime();
      eventsById.set(id, {
        id,
        type: XPEventType.WEEKLY_GOAL,
        xpAmount: XP_REWARDS.WEEKLY_GOAL,
        label: `Weekly Goal Completed (${bucket.periodKey})`,
        sourceId: bucket.periodKey,
        awardedAtMs,
        dayKey: bucket.periodKey,
      });
    }
  }

  // 4. Completed weekly challenges
  for (const ch of weeklyChallenges) {
    if (ch.status === WeeklyChallengeStatus.COMPLETED) {
      const id = `xp_challenge_${ch.id}`;
      const [y, m, d] = ch.weekStartIso.split('-').map(Number);
      const awardedAtMs = new Date(y, m - 1, d, 12, 0, 0).getTime();
      eventsById.set(id, {
        id,
        type: XPEventType.WEEKLY_CHALLENGE,
        xpAmount: ch.xpReward,
        label: `Weekly Challenge: ${ch.title}`,
        sourceId: ch.id,
        awardedAtMs,
        dayKey: ch.weekStartIso,
      });
    }
  }

  const events = Array.from(eventsById.values()).sort(
    (a, b) => b.awardedAtMs - a.awardedAtMs || a.id.localeCompare(b.id),
  );
  const totalXp = events.reduce((sum, ev) => sum + ev.xpAmount, 0);

  return { events, totalXp };
}
