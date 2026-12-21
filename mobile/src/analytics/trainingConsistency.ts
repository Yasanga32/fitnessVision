/**
 * Training Consistency Analytics (STEP 7.5, Section 7).
 *
 * Reuses `computeWorkoutStreaks` and `aggregateWorkoutHistoryByPeriod` from
 * `workoutHistoryAnalytics.ts`. Clearly separates consecutive calendar-day
 * streaks from weekly goal-adherence streaks (never penalizing planned rest days).
 * Reusable by STEP 7.7 gamification without implementing XP or levels yet.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  aggregateWorkoutHistoryByPeriod,
  computeWorkoutStreaks,
  toLocalCalendarDayKey,
} from '../analysis/workoutHistoryAnalytics.ts';
import type { TrainingConsistencySummary } from './analyticsTypes.ts';

function getLocalMondayKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  const dow = copy.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  copy.setDate(copy.getDate() + diff);
  return toLocalCalendarDayKey(copy.getTime());
}

function parseWeekKeyToEpochDay(weekKey: string): number {
  const [y, m, d] = weekKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function computeTrainingConsistency(params: {
  completedWorkouts: readonly WorkoutHistoryEntry[];
  targetDaysPerWeek: number;
  /**
   * Optional historical weekly goal snapshots (`weekStartIso` -> `daysPerWeek`).
   * When provided, past weeks are evaluated ONLY against their recorded snapshot
   * and past weeks lacking a snapshot are treated as unverified rather than
   * retroactively judged by the user's current `targetDaysPerWeek`.
   */
  historicalWeeklyGoals?: Readonly<Record<string, number>>;
  nowMs: number;
}): TrainingConsistencySummary {
  const { completedWorkouts, historicalWeeklyGoals, nowMs } = params;
  const targetDaysPerWeek = Math.max(1, Math.min(6, Math.floor(params.targetDaysPerWeek || 3)));

  const valid = completedWorkouts.filter((w) => w.summary.status === 'COMPLETED');
  const dailyStreaks = computeWorkoutStreaks(valid, nowMs);
  const weeklyBuckets = aggregateWorkoutHistoryByPeriod(valid, 'WEEK');

  const currentWeekKey = getLocalMondayKey(nowMs);
  const currentWeekBucket = weeklyBuckets.find(
    (b) => b.periodKey === currentWeekKey,
  );
  const currentWeekWorkouts = currentWeekBucket?.workoutCount ?? 0;
  const currentWeekTarget =
    historicalWeeklyGoals && historicalWeeklyGoals[currentWeekKey] !== undefined
      ? historicalWeeklyGoals[currentWeekKey]
      : targetDaysPerWeek;
  const currentWeekGoalMet = currentWeekWorkouts >= currentWeekTarget;

  let unverifiedHistoricalWeeksCount = 0;
  const isWeekGoalMet = (weekKey: string, workoutCount: number): boolean => {
    if (weekKey === currentWeekKey) {
      return workoutCount >= currentWeekTarget;
    }
    if (historicalWeeklyGoals !== undefined) {
      const recordedGoal = historicalWeeklyGoals[weekKey];
      if (recordedGoal === undefined) {
        unverifiedHistoricalWeeksCount += 1;
        return false; // Never retroactively apply current goal to unverified past weeks
      }
      return workoutCount >= recordedGoal;
    }
    return workoutCount >= targetDaysPerWeek;
  };

  const metWeekKeys: string[] = [];
  for (const b of weeklyBuckets) {
    if (isWeekGoalMet(b.periodKey, b.workoutCount)) {
      metWeekKeys.push(b.periodKey);
    }
  }
  const weeksMeetingGoalCount = metWeekKeys.length;

  // Weekly goal-adherence streak (consecutive weeks meeting their applicable goal)
  let weeklyGoalStreakWeeks = 0;
  if (metWeekKeys.length > 0) {
    const meetingWeeks = metWeekKeys
      .map((k) => parseWeekKeyToEpochDay(k))
      .sort((a, b) => a - b);

    const currentWeekEpoch = parseWeekKeyToEpochDay(currentWeekKey);
    const lastMetEpoch = meetingWeeks[meetingWeeks.length - 1];
    // Active if current week or immediately preceding week met its goal
    if (
      currentWeekEpoch - lastMetEpoch === 0 ||
      currentWeekEpoch - lastMetEpoch === 7
    ) {
      weeklyGoalStreakWeeks = 1;
      for (let i = meetingWeeks.length - 2; i >= 0; i -= 1) {
        if (meetingWeeks[i + 1] - meetingWeeks[i] === 7) {
          weeklyGoalStreakWeeks += 1;
        } else {
          break;
        }
      }
    }
  }

  const workoutsPerWeekAverage =
    weeklyBuckets.length > 0
      ? Number((valid.length / weeklyBuckets.length).toFixed(1))
      : 0;

  return {
    activeTrainingDays: dailyStreaks.activeDaysCount,
    workoutsPerWeekAverage,
    weeklyBuckets,
    dailyStreaks,
    targetDaysPerWeek: currentWeekTarget,
    currentWeekWorkouts,
    currentWeekGoalMet,
    weeksMeetingGoalCount,
    totalTrackedWeeks: weeklyBuckets.length,
    unverifiedHistoricalWeeksCount,
    weeklyGoalStreakWeeks,
  };
}
