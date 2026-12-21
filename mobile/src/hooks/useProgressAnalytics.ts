/**
 * Memoized Progress Analytics Hook & Pure Orchestrator (STEP 7.5).
 *
 * - Runs completely outside camera-frame loops.
 * - Derives all analytics directly from the active account's local history,
 *   feedback, and weekly plan (zero duplicate storage; instant recalculation
 *   after workout deletion or account switching).
 */

import { useEffect, useMemo, useState } from 'react';
import type { WorkoutHistoryEntry } from '../types/workout';
import type {
  UserTrainingFeedback,
  WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes';
import {
  AnalyticsDateRangePreset,
  type ActivityCalendarMonth,
  type ProgressAnalyticsSnapshot,
} from '../analytics/analyticsTypes';
import {
  computeProgressSummary,
  computeTrackingQualitySummary,
  filterCompletedWorkoutsInRange,
  generatePerformanceInsights,
  resolveAnalyticsDateRange,
} from '../analytics/progressAnalytics';
import { computeAllExerciseAnalytics } from '../analytics/exerciseAnalytics';
import { computePersonalRecords } from '../analytics/personalRecords';
import { computeTrainingConsistency } from '../analytics/trainingConsistency';
import { computePlanAdherence } from '../analytics/planAdherence';
import {
  buildActivityCalendarMonth,
  navigateCalendarMonth,
} from '../analytics/activityCalendar';

export function computeProgressAnalyticsSnapshot(params: {
  history: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
  activePlan: WeeklyTrainingPlan | null;
  targetDaysPerWeek: number;
  dateRangePreset: AnalyticsDateRangePreset;
  customRange?: { startMs: number; endMs: number };
  nowMs?: number;
}): ProgressAnalyticsSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const dateRange = resolveAnalyticsDateRange(
    params.dateRangePreset,
    nowMs,
    params.customRange,
  );
  const allCompletedWorkouts = params.history.filter(
    (e) => e?.summary?.status === 'COMPLETED',
  );
  const filteredWorkouts = filterCompletedWorkoutsInRange(
    allCompletedWorkouts,
    dateRange,
  );

  const planAdherence = computePlanAdherence(params.activePlan);
  const summary = computeProgressSummary({
    filteredWorkouts,
    dateRange,
    feedbackHistory: params.feedbackHistory,
    hasPlanHistory: planAdherence.hasHistoricalPlan,
  });
  const exerciseTrends = computeAllExerciseAnalytics({
    filteredWorkouts,
    feedbackHistory: params.feedbackHistory,
  });
  const personalRecords = computePersonalRecords({
    completedWorkouts: allCompletedWorkouts,
    feedbackHistory: params.feedbackHistory,
  });
  const consistency = computeTrainingConsistency({
    completedWorkouts: filteredWorkouts,
    targetDaysPerWeek: params.targetDaysPerWeek,
    nowMs,
  });
  const trackingQuality = computeTrackingQualitySummary(filteredWorkouts);
  const insights = generatePerformanceInsights({
    allCompletedWorkouts,
    consistency,
    personalRecords,
    trackingQuality,
    nowMs,
  });

  return {
    computedAtMs: nowMs,
    summary,
    exerciseTrends,
    personalRecords,
    consistency,
    planAdherence,
    trackingQuality,
    insights,
    filteredWorkouts,
  };
}

export interface UseProgressAnalyticsParams {
  history: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
  activePlan: WeeklyTrainingPlan | null;
  targetDaysPerWeek: number;
  accountId?: string | null;
}

export interface UseProgressAnalyticsResult {
  snapshot: ProgressAnalyticsSnapshot;
  dateRangePreset: AnalyticsDateRangePreset;
  setDateRangePreset: (preset: AnalyticsDateRangePreset) => void;
  calendarMonth: ActivityCalendarMonth;
  stepCalendarMonth: (deltaMonths: number) => void;
  selectedDayKey: string | null;
  setSelectedDayKey: (dayKey: string | null) => void;
}

export function useProgressAnalytics(
  params: UseProgressAnalyticsParams,
): UseProgressAnalyticsResult {
  const {
    history,
    feedbackHistory,
    activePlan,
    targetDaysPerWeek,
    accountId = null,
  } = params;

  const [dateRangePreset, setDateRangePreset] =
    useState<AnalyticsDateRangePreset>(AnalyticsDateRangePreset.LAST_30_DAYS);
  const [calendarCursor, setCalendarCursor] = useState<{
    year: number;
    month: number;
  }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  // Reset transient UI selections when switching accounts or signing out
  useEffect(() => {
    setSelectedDayKey(null);
  }, [accountId]);

  const snapshot = useMemo<ProgressAnalyticsSnapshot>(
    () =>
      computeProgressAnalyticsSnapshot({
        history,
        feedbackHistory,
        activePlan,
        targetDaysPerWeek,
        dateRangePreset,
      }),
    [history, feedbackHistory, activePlan, targetDaysPerWeek, dateRangePreset],
  );

  const calendarMonth = useMemo<ActivityCalendarMonth>(
    () =>
      buildActivityCalendarMonth({
        year: calendarCursor.year,
        month: calendarCursor.month,
        completedWorkouts: history,
        activePlan,
        nowMs: Date.now(),
      }),
    [calendarCursor.year, calendarCursor.month, history, activePlan],
  );

  const stepCalendarMonth = (deltaMonths: number) => {
    setSelectedDayKey(null);
    setCalendarCursor((prev) =>
      navigateCalendarMonth(prev.year, prev.month, deltaMonths),
    );
  };

  return {
    snapshot,
    dateRangePreset,
    setDateRangePreset,
    calendarMonth,
    stepCalendarMonth,
    selectedDayKey,
    setSelectedDayKey,
  };
}
