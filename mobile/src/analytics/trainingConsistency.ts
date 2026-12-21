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
  nowMs: number;
}): TrainingConsistencySummary {
  const { completedWorkouts, nowMs } = params;
  const targetDaysPerWeek = Math.max(1, Math.min(6, Math.floor(params.targetDaysPerWeek || 3)));

  const valid = completedWorkouts.filter((w) => w.summary.status === 'COMPLETED');
  const dailyStreaks = computeWorkoutStreaks(valid, nowMs);
  const weeklyBuckets = aggregateWorkoutHistoryByPeriod(valid, 'WEEK');

  const currentWeekKey = getLocalMondayKey(nowMs);
  const currentWeekBucket = weeklyBuckets.find(
    (b) => b.periodKey === currentWeekKey,
  );
  const currentWeekWorkouts = currentWeekBucket?.workoutCount ?? 0;
  const currentWeekGoalMet = currentWeekWorkouts >= targetDaysPerWeek;

  const weeksMeetingGoalCount = weeklyBuckets.filter(
    (b) => b.workoutCount >= targetDaysPerWeek,
  ).length;

  // Weekly goal-adherence streak (consecutive weeks meeting targetDaysPerWeek)
  let weeklyGoalStreakWeeks = 0;
  if (weeklyBuckets.length > 0) {
    const meetingWeeks = weeklyBuckets
      .filter((b) => b.workoutCount >= targetDaysPerWeek)
      .map((b) => parseWeekKeyToEpochDay(b.periodKey))
      .sort((a, b) => a - b);

    if (meetingWeeks.length > 0) {
      const currentWeekEpoch = parseWeekKeyToEpochDay(currentWeekKey);
      const lastMetEpoch = meetingWeeks[meetingWeeks.length - 1];
      // Active if current week or immediately preceding week met the goal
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
    targetDaysPerWeek,
    currentWeekWorkouts,
    currentWeekGoalMet,
    weeksMeetingGoalCount,
    totalTrackedWeeks: weeklyBuckets.length,
    weeklyGoalStreakWeeks,
  };
}
