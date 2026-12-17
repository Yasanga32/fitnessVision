/**
 * Pure Historical Workout Analytics Aggregation Utilities (STEP 6.3.6, Section 7).
 *
 * Consumes real persisted `WorkoutHistoryEntry[]` from `WorkoutRepository` and
 * computes:
 * - Daily, weekly (local Monday-start), and monthly workout totals.
 * - Workout frequency, tracked vs. manually recorded reps & hold durations.
 * - Local-calendar workout streaks (current & longest).
 * - Per-exercise historical observed measurement trends (only comparing
 *   matching metric keys and units).
 *
 * Strictly factual & observational: no hardcoded analytics, no fake form scores.
 */

import type { ExerciseTypeId } from '../types/exercise.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';

export type AnalyticsPeriodGranularity = 'DAY' | 'WEEK' | 'MONTH';

export interface PeriodAnalyticsBucket {
  periodKey: string;
  workoutCount: number;
  fullWorkoutsCount: number;
  partialWorkoutsCount: number;
  trackedReps: number;
  manualReps: number;
  trackedHoldSec: number;
  manualHoldSec: number;
  totalDurationMs: number;
  activeSetDurationMs: number;
}

export interface WorkoutStreakSummary {
  /** Local calendar day policy: YYYY-MM-DD in device local timezone. */
  policy: 'LOCAL_CALENDAR_DAY';
  currentStreakDays: number;
  longestStreakDays: number;
  activeDaysCount: number;
  lastWorkoutDayKey: string | null;
}

export interface ExerciseHistoryTrendPoint {
  workoutId: string;
  finishedAtMs: number;
  dayKey: string;
  selectedSide: string | null;
  completedSetsCount: number;
  trackedReps: number;
  manualReps: number;
  trackedHoldSec: number;
  manualHoldSec: number;
  averageRepDurationSec: number | null;
  averageObservedRangeOfMotion: number | null;
  rangeMetricKey: string | null;
  rangeUnit: string | null;
  longestUninterruptedHoldSec: number | null;
  measurementAvailabilityRatio: number | null;
}

export interface OverallWorkoutAnalytics {
  totalWorkouts: number;
  totalTrackedReps: number;
  totalManualReps: number;
  totalTrackedHoldSec: number;
  totalManualHoldSec: number;
  totalTrainingDurationMs: number;
  streaks: WorkoutStreakSummary;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function toLocalCalendarDayKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toLocalPeriodKey(
  timestampMs: number,
  granularity: AnalyticsPeriodGranularity,
): string {
  const d = new Date(timestampMs);
  if (granularity === 'DAY') {
    return toLocalCalendarDayKey(timestampMs);
  }
  if (granularity === 'MONTH') {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }
  // WEEK: local Monday-start week key (YYYY-MM-DD of that week's Monday)
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayOfWeek = copy.getDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  copy.setDate(copy.getDate() + diffToMonday);
  return `${copy.getFullYear()}-${pad2(copy.getMonth() + 1)}-${pad2(copy.getDate())}`;
}

function parseLocalDayKeyToEpochDay(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function aggregateWorkoutHistoryByPeriod(
  entries: readonly WorkoutHistoryEntry[],
  granularity: AnalyticsPeriodGranularity,
): PeriodAnalyticsBucket[] {
  const map = new Map<string, PeriodAnalyticsBucket>();

  for (const entry of entries) {
    const s = entry.summary;
    const key = toLocalPeriodKey(s.finishedAtMs, granularity);
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        periodKey: key,
        workoutCount: 0,
        fullWorkoutsCount: 0,
        partialWorkoutsCount: 0,
        trackedReps: 0,
        manualReps: 0,
        trackedHoldSec: 0,
        manualHoldSec: 0,
        totalDurationMs: 0,
        activeSetDurationMs: 0,
      };
      map.set(key, bucket);
    }
    bucket.workoutCount += 1;
    if (s.completionKind === 'PARTIAL' || s.status === 'CANCELLED') {
      bucket.partialWorkoutsCount += 1;
    } else {
      bucket.fullWorkoutsCount += 1;
    }
    bucket.trackedReps += s.totalReps;
    bucket.manualReps += s.totalManualReps ?? 0;
    bucket.trackedHoldSec =
      Math.round((bucket.trackedHoldSec + (s.totalHoldDurationSec ?? 0)) * 1000) /
      1000;
    bucket.manualHoldSec =
      Math.round((bucket.manualHoldSec + (s.totalManualHoldDurationSec ?? 0)) * 1000) /
      1000;
    bucket.totalDurationMs += s.totalElapsedMs;
    bucket.activeSetDurationMs += s.activeSetDurationMs;
  }

  return Array.from(map.values()).sort((a, b) =>
    a.periodKey.localeCompare(b.periodKey),
  );
}

/**
 * Computes current and longest daily workout streaks using local calendar days
 * (`YYYY-MM-DD`). Multiple workouts on the same calendar day count once.
 * A current streak remains active if the latest workout was today or yesterday.
 */
export function computeWorkoutStreaks(
  entries: readonly WorkoutHistoryEntry[],
  referenceDateMs: number = Date.now(),
): WorkoutStreakSummary {
  if (entries.length === 0) {
    return {
      policy: 'LOCAL_CALENDAR_DAY',
      currentStreakDays: 0,
      longestStreakDays: 0,
      activeDaysCount: 0,
      lastWorkoutDayKey: null,
    };
  }

  const uniqueDays = Array.from(
    new Set(entries.map((e) => toLocalCalendarDayKey(e.summary.finishedAtMs))),
  ).sort();

  const epochDays = uniqueDays.map(parseLocalDayKeyToEpochDay);
  let longest = 1;
  let run = 1;
  for (let i = 1; i < epochDays.length; i += 1) {
    if (epochDays[i] === epochDays[i - 1] + 1) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }

  const todayEpoch = parseLocalDayKeyToEpochDay(
    toLocalCalendarDayKey(referenceDateMs),
  );
  const lastEpoch = epochDays[epochDays.length - 1];
  let current = 0;
  if (todayEpoch - lastEpoch <= 1 && todayEpoch - lastEpoch >= 0) {
    current = 1;
    for (let i = epochDays.length - 2; i >= 0; i -= 1) {
      if (epochDays[i] === epochDays[i + 1] - 1) {
        current += 1;
      } else {
        break;
      }
    }
  }

  return {
    policy: 'LOCAL_CALENDAR_DAY',
    currentStreakDays: current,
    longestStreakDays: longest,
    activeDaysCount: uniqueDays.length,
    lastWorkoutDayKey: uniqueDays[uniqueDays.length - 1],
  };
}

export function buildExerciseHistoryTrends(
  entries: readonly WorkoutHistoryEntry[],
  exerciseId: ExerciseTypeId,
): ExerciseHistoryTrendPoint[] {
  const points: ExerciseHistoryTrendPoint[] = [];

  for (const entry of entries) {
    const s = entry.summary;
    for (const ex of s.exercises) {
      if (ex.exerciseId !== exerciseId || ex.skipped) continue;
      const perf = ex.performanceSummary ?? null;
      points.push({
        workoutId: s.workoutId,
        finishedAtMs: s.finishedAtMs,
        dayKey: toLocalCalendarDayKey(s.finishedAtMs),
        selectedSide: ex.selectedSide,
        completedSetsCount: ex.completedSetsCount,
        trackedReps: ex.totalReps,
        manualReps: ex.manualReps ?? 0,
        trackedHoldSec: ex.totalHoldDurationSec ?? 0,
        manualHoldSec: ex.manualHoldDurationSec ?? 0,
        averageRepDurationSec: perf?.averageRepDurationSec ?? null,
        averageObservedRangeOfMotion: perf?.averageObservedRangeOfMotion ?? null,
        rangeMetricKey: perf?.rangeMetricKey ?? null,
        rangeUnit: perf?.rangeUnit ?? null,
        longestUninterruptedHoldSec:
          perf?.holdSummary?.longestUninterruptedHoldSec ?? null,
        measurementAvailabilityRatio:
          perf?.overallMeasurementAvailabilityRatio ?? null,
      });
    }
  }

  return points.sort((a, b) => a.finishedAtMs - b.finishedAtMs);
}

export function computeOverallWorkoutAnalytics(
  entries: readonly WorkoutHistoryEntry[],
  referenceDateMs: number = Date.now(),
): OverallWorkoutAnalytics {
  let totalTrackedReps = 0;
  let totalManualReps = 0;
  let totalTrackedHoldSec = 0;
  let totalManualHoldSec = 0;
  let totalTrainingDurationMs = 0;

  for (const entry of entries) {
    const s = entry.summary;
    totalTrackedReps += s.totalReps;
    totalManualReps += s.totalManualReps ?? 0;
    totalTrackedHoldSec += s.totalHoldDurationSec ?? 0;
    totalManualHoldSec += s.totalManualHoldDurationSec ?? 0;
    totalTrainingDurationMs += s.totalElapsedMs;
  }

  return {
    totalWorkouts: entries.length,
    totalTrackedReps,
    totalManualReps,
    totalTrackedHoldSec: Math.round(totalTrackedHoldSec * 1000) / 1000,
    totalManualHoldSec: Math.round(totalManualHoldSec * 1000) / 1000,
    totalTrainingDurationMs,
    streaks: computeWorkoutStreaks(entries, referenceDateMs),
  };
}
