/**
 * Core Progress Dashboard, Tracking Quality & Performance Insights Engine
 * (STEP 7.5, Sections 3, 9 & 10).
 *
 * Pure, deterministic functions operating strictly on local completed workouts.
 * Never fabricates calories, body composition, or medical metrics.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import { toLocalCalendarDayKey } from '../analysis/workoutHistoryAnalytics.ts';
import {
  AnalyticsDateRangePreset,
  InsightCategory,
  type AnalyticsDateRange,
  type FrequentExerciseStat,
  type PerformanceInsight,
  type PersonalRecord,
  type ProgressSummary,
  type TrackingQualitySummary,
  type TrainingConsistencySummary,
} from './analyticsTypes.ts';
import type { UserTrainingFeedback } from '../recommendations/recommendationTypes.ts';
import type { ExerciseTypeId } from '../types/exercise.ts';

const DAY_MS = 86_400_000;
const LOW_CONFIDENCE_THRESHOLD = 0.7;

export const TRACKING_QUALITY_DISCLAIMER =
  'Measurement availability reflects how consistently 2D camera landmarks were visible — it is NOT a biomechanical form-accuracy or injury-risk score.';

export function resolveAnalyticsDateRange(
  preset: AnalyticsDateRangePreset,
  nowMs: number,
  custom?: { startMs: number; endMs: number },
): AnalyticsDateRange {
  if (preset === AnalyticsDateRangePreset.LAST_7_DAYS) {
    return {
      preset,
      startMs: nowMs - 7 * DAY_MS,
      endMs: nowMs,
      label: 'Last 7 Days',
    };
  }
  if (preset === AnalyticsDateRangePreset.LAST_30_DAYS) {
    return {
      preset,
      startMs: nowMs - 30 * DAY_MS,
      endMs: nowMs,
      label: 'Last 30 Days',
    };
  }
  if (preset === AnalyticsDateRangePreset.LAST_90_DAYS) {
    return {
      preset,
      startMs: nowMs - 90 * DAY_MS,
      endMs: nowMs,
      label: 'Last 90 Days',
    };
  }
  if (preset === AnalyticsDateRangePreset.CUSTOM && custom) {
    const startMs = Math.min(custom.startMs, custom.endMs);
    const endMs = Math.max(custom.startMs, custom.endMs);
    return {
      preset,
      startMs,
      endMs,
      label: `${toLocalCalendarDayKey(startMs)} – ${toLocalCalendarDayKey(endMs)}`,
    };
  }
  return {
    preset: AnalyticsDateRangePreset.ALL_TIME,
    startMs: null,
    endMs: nowMs,
    label: 'All Time',
  };
}

/**
 * Filters valid COMPLETED workouts within the requested date range.
 * Excludes cancelled/corrupt entries and guards against negative/NaN timestamps.
 */
export function filterCompletedWorkoutsInRange(
  entries: readonly WorkoutHistoryEntry[],
  range: AnalyticsDateRange,
): WorkoutHistoryEntry[] {
  return entries.filter((entry) => {
    const s = entry?.summary;
    if (!s || s.status !== 'COMPLETED') return false;
    if (typeof s.finishedAtMs !== 'number' || !Number.isFinite(s.finishedAtMs)) {
      return false;
    }
    if (range.startMs !== null && s.finishedAtMs < range.startMs) return false;
    if (s.finishedAtMs > range.endMs) return false;
    return true;
  });
}

export function computeProgressSummary(params: {
  filteredWorkouts: readonly WorkoutHistoryEntry[];
  dateRange: AnalyticsDateRange;
  feedbackHistory: readonly UserTrainingFeedback[];
  hasPlanHistory: boolean;
}): ProgressSummary {
  const { filteredWorkouts, dateRange, feedbackHistory, hasPlanHistory } = params;

  let totalDurationMs = 0;
  let totalCompletedSets = 0;
  let totalRepetitions = 0;
  let totalManualRepetitions = 0;
  let totalTimedHoldSec = 0;
  let totalManualHoldSec = 0;
  let hasTrackingQualityData = false;

  const activeDayKeys = new Set<string>();
  const exCounts = new Map<ExerciseTypeId, FrequentExerciseStat>();

  for (const entry of filteredWorkouts) {
    const s = entry.summary;
    totalDurationMs += Math.max(0, s.totalElapsedMs || 0);
    totalCompletedSets += Math.max(0, s.totalCompletedSets || 0);
    totalRepetitions += Math.max(0, s.totalReps || 0);
    totalManualRepetitions += Math.max(0, s.totalManualReps ?? 0);
    totalTimedHoldSec += Math.max(0, s.totalHoldDurationSec ?? 0);
    totalManualHoldSec += Math.max(0, s.totalManualHoldDurationSec ?? 0);
    activeDayKeys.add(toLocalCalendarDayKey(s.finishedAtMs));

    for (const ex of s.exercises) {
      if (ex.skipped || ex.completedSetsCount <= 0) continue;
      if (ex.performanceSummary?.overallMeasurementAvailabilityRatio != null) {
        hasTrackingQualityData = true;
      }
      const existing = exCounts.get(ex.exerciseId);
      if (existing) {
        existing.sessionsCount += 1;
        existing.completedSetsCount += ex.completedSetsCount;
      } else {
        exCounts.set(ex.exerciseId, {
          exerciseId: ex.exerciseId,
          displayName: ex.displayName,
          sessionsCount: 1,
          completedSetsCount: ex.completedSetsCount,
        });
      }
    }
  }

  const completedWorkouts = filteredWorkouts.length;
  const averageWorkoutDurationMs =
    completedWorkouts > 0 ? Math.round(totalDurationMs / completedWorkouts) : 0;

  // Weekly frequency over range span (at least 1 week to prevent division explosion)
  let spanWeeks = 1;
  if (dateRange.startMs !== null) {
    spanWeeks = Math.max(1, (dateRange.endMs - dateRange.startMs) / (7 * DAY_MS));
  } else if (completedWorkouts > 1) {
    const earliest = Math.min(
      ...filteredWorkouts.map((w) => w.summary.finishedAtMs),
    );
    const latest = Math.max(
      ...filteredWorkouts.map((w) => w.summary.finishedAtMs),
    );
    spanWeeks = Math.max(1, (latest - earliest) / (7 * DAY_MS));
  }

  const weeklyTrainingFrequency =
    completedWorkouts > 0
      ? Number((completedWorkouts / spanWeeks).toFixed(1))
      : 0;

  const mostFrequentExercises = Array.from(exCounts.values())
    .sort((a, b) => {
      if (b.sessionsCount !== a.sessionsCount) {
        return b.sessionsCount - a.sessionsCount;
      }
      if (b.completedSetsCount !== a.completedSetsCount) {
        return b.completedSetsCount - a.completedSetsCount;
      }
      return a.exerciseId.localeCompare(b.exerciseId);
    })
    .slice(0, 5);

  const hasResistanceData = feedbackHistory.some(
    (f) => typeof f.userEnteredWeightKg === 'number' && f.userEnteredWeightKg > 0,
  );

  return {
    dateRange,
    completedWorkouts,
    totalTrainingDurationMs: totalDurationMs,
    averageWorkoutDurationMs,
    totalCompletedSets,
    totalRepetitions,
    totalManualRepetitions,
    totalTimedHoldSec: Math.round(totalTimedHoldSec * 10) / 10,
    totalManualHoldSec: Math.round(totalManualHoldSec * 10) / 10,
    activeTrainingDays: activeDayKeys.size,
    weeklyTrainingFrequency,
    mostFrequentExercises,
    dataAvailability: {
      hasWorkouts: completedWorkouts > 0,
      hasPlanHistory,
      hasResistanceData,
      hasTrackingQualityData,
    },
  };
}

export function computeTrackingQualitySummary(
  filteredWorkouts: readonly WorkoutHistoryEntry[],
): TrackingQualitySummary {
  let trackedExerciseSessions = 0;
  let availabilitySum = 0;
  let lowConfidenceSessionsCount = 0;
  let reliableIncompleteCyclesCount = 0;

  for (const entry of filteredWorkouts) {
    for (const ex of entry.summary.exercises) {
      if (ex.skipped || ex.completedSetsCount <= 0) continue;
      const perf = ex.performanceSummary;
      if (!perf || typeof perf.overallMeasurementAvailabilityRatio !== 'number') {
        continue;
      }
      trackedExerciseSessions += 1;
      availabilitySum += perf.overallMeasurementAvailabilityRatio;
      if (perf.overallMeasurementAvailabilityRatio < LOW_CONFIDENCE_THRESHOLD) {
        lowConfidenceSessionsCount += 1;
      } else {
        reliableIncompleteCyclesCount += perf.incompleteCyclesCount ?? 0;
      }
    }
  }

  return {
    trackedExerciseSessions,
    averageAvailabilityRatio:
      trackedExerciseSessions > 0
        ? Number((availabilitySum / trackedExerciseSessions).toFixed(2))
        : null,
    lowConfidenceSessionsCount,
    reliableIncompleteCyclesCount,
    limitationNote: TRACKING_QUALITY_DISCLAIMER,
  };
}

/**
 * Generates deterministic, human-readable performance insights using equivalent
 * time-period comparisons, zero-division guards, and no misleading percentage
 * increases from zero baselines.
 */
export function generatePerformanceInsights(params: {
  allCompletedWorkouts: readonly WorkoutHistoryEntry[];
  consistency: TrainingConsistencySummary;
  personalRecords: readonly PersonalRecord[];
  trackingQuality: TrackingQualitySummary;
  nowMs: number;
}): PerformanceInsight[] {
  const {
    allCompletedWorkouts,
    consistency,
    personalRecords,
    trackingQuality,
    nowMs,
  } = params;

  const insights: PerformanceInsight[] = [];

  if (allCompletedWorkouts.length < 2) {
    insights.push({
      id: 'insight_insufficient_history',
      category: InsightCategory.INSUFFICIENT_DATA,
      title: 'Building Your Baseline',
      detail:
        'Complete at least 2 workouts to unlock week-over-week trend comparisons and progression insights.',
      direction: 'NEUTRAL',
      comparablePeriodLabel: 'Baseline',
      isSufficientData: false,
    });
    return insights;
  }

  // 1. Equivalent 7-day period comparison (last 7 days vs previous 7 days)
  const thisWeekCount = allCompletedWorkouts.filter(
    (w) =>
      w.summary.finishedAtMs > nowMs - 7 * DAY_MS &&
      w.summary.finishedAtMs <= nowMs,
  ).length;
  const prevWeekCount = allCompletedWorkouts.filter(
    (w) =>
      w.summary.finishedAtMs > nowMs - 14 * DAY_MS &&
      w.summary.finishedAtMs <= nowMs - 7 * DAY_MS,
  ).length;

  if (thisWeekCount > prevWeekCount) {
    const diff = thisWeekCount - prevWeekCount;
    // Avoid misleading percentage increase from a 0 baseline
    const detail =
      prevWeekCount === 0
        ? `Completed ${thisWeekCount} workout(s) in the last 7 days (compared with 0 in the prior 7 days).`
        : `Completed ${thisWeekCount} workout(s) in the last 7 days — ${diff} more than the prior 7-day period (${prevWeekCount}).`;
    insights.push({
      id: 'insight_weekly_freq_up',
      category: InsightCategory.VOLUME_FREQUENCY,
      title: 'Higher Recent Training Frequency',
      detail,
      direction: 'POSITIVE',
      comparablePeriodLabel: 'Last 7 days vs prior 7 days',
      isSufficientData: true,
    });
  } else if (prevWeekCount > 0 && thisWeekCount < prevWeekCount) {
    insights.push({
      id: 'insight_weekly_freq_down',
      category: InsightCategory.VOLUME_FREQUENCY,
      title: 'Lighter Week So Far',
      detail: `Completed ${thisWeekCount} workout(s) in the last 7 days compared with ${prevWeekCount} in the prior 7 days.`,
      direction: 'NEUTRAL',
      comparablePeriodLabel: 'Last 7 days vs prior 7 days',
      isSufficientData: true,
    });
  }

  // 2. Weekly goal completion
  if (consistency.currentWeekGoalMet) {
    insights.push({
      id: 'insight_weekly_goal_met',
      category: InsightCategory.WEEKLY_GOAL,
      title: 'Weekly Training Goal Reached',
      detail: `You completed ${consistency.currentWeekWorkouts} of ${consistency.targetDaysPerWeek} planned workout day(s) this week.`,
      direction: 'POSITIVE',
      comparablePeriodLabel: 'Current week',
      isSufficientData: true,
    });
  }

  // 3. Recent Personal Record (within last 7 days)
  const recentPr = personalRecords.find(
    (pr) => nowMs - pr.achievedAtMs <= 7 * DAY_MS,
  );
  if (recentPr) {
    insights.push({
      id: `insight_pr_${recentPr.id}`,
      category: InsightCategory.PERSONAL_RECORD,
      title: `New Personal Record: ${recentPr.displayName}`,
      detail:
        recentPr.previousValue !== null
          ? `Recorded ${recentPr.value} ${recentPr.unit} (up from ${recentPr.previousValue} ${recentPr.unit}).`
          : `Recorded ${recentPr.value} ${recentPr.unit} in a completed session.`,
      direction: 'POSITIVE',
      comparablePeriodLabel: 'Last 7 days',
      isSufficientData: true,
    });
  }

  // 4. Tracking availability note (never labeled as form accuracy)
  if (
    trackingQuality.trackedExerciseSessions > 0 &&
    trackingQuality.lowConfidenceSessionsCount > 0
  ) {
    insights.push({
      id: 'insight_tracking_visibility',
      category: InsightCategory.TRACKING_QUALITY,
      title: 'Camera Visibility Opportunity',
      detail: `${trackingQuality.lowConfidenceSessionsCount} of ${trackingQuality.trackedExerciseSessions} tracked exercise session(s) had lower landmark visibility (<70%). Adjust lighting or framing for steadier tracking.`,
      direction: 'ATTENTION',
      comparablePeriodLabel: 'Selected range',
      isSufficientData: true,
    });
  }

  return insights;
}
