/**
 * Exercise-Specific Performance Analytics (STEP 7.5, Section 4).
 *
 * Reuses `buildExerciseHistoryTrends` from STEP 6.3.6 (`workoutHistoryAnalytics.ts`).
 * Strictly separates REPETITIONS vs HOLD_DURATION exercises so seconds and reps
 * are NEVER combined into the same numerical metric.
 */

import { ExerciseTrackingMode, type ExerciseTypeId } from '../types/exercise.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  buildExerciseHistoryTrends,
  toLocalCalendarDayKey,
} from '../analysis/workoutHistoryAnalytics.ts';
import type { UserTrainingFeedback } from '../recommendations/recommendationTypes.ts';
import type {
  ExercisePerformanceTrend,
  ExerciseResistancePoint,
} from './analyticsTypes.ts';

const LOW_CONFIDENCE_THRESHOLD = 0.7;

export function computeExerciseAnalytics(params: {
  filteredWorkouts: readonly WorkoutHistoryEntry[];
  exerciseId: ExerciseTypeId;
  feedbackHistory: readonly UserTrainingFeedback[];
}): ExercisePerformanceTrend | null {
  const { filteredWorkouts, exerciseId, feedbackHistory } = params;
  const trendPoints = buildExerciseHistoryTrends(filteredWorkouts, exerciseId);
  if (trendPoints.length === 0) return null;

  const feedbackByWorkout = new Map<string, UserTrainingFeedback>();
  for (const fb of feedbackHistory) {
    if (!feedbackByWorkout.has(fb.workoutId)) {
      feedbackByWorkout.set(fb.workoutId, fb);
    }
  }

  let displayName: string = exerciseId;
  let trackingMode: ExerciseTrackingMode = ExerciseTrackingMode.REPETITIONS;
  let totalCompletedSets = 0;
  let totalRepetitions = 0;
  let bestRepsPerSet: number | null = null;
  let totalHoldDurationSec = 0;
  let bestHoldDurationSec: number | null = null;
  let availabilitySum = 0;
  let availabilityCount = 0;
  let lowConfidenceSessionsCount = 0;
  let totalIncompleteCycles = 0;

  const resistanceHistory: ExerciseResistancePoint[] = [];
  let sessionsWithoutResistance = 0;

  for (const entry of filteredWorkouts) {
    const fb = feedbackByWorkout.get(entry.id) ?? null;
    for (const ex of entry.summary.exercises) {
      if (ex.exerciseId !== exerciseId || ex.skipped || ex.completedSetsCount <= 0) {
        continue;
      }
      displayName = ex.displayName;
      trackingMode = ex.trackingMode ?? ExerciseTrackingMode.REPETITIONS;
      totalCompletedSets += ex.completedSetsCount;

      const completedSets = ex.sets.filter((s) => s.status === 'COMPLETED');
      if (trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
        for (const s of completedSets) {
          const holdSec = s.actualHoldDurationSec ?? 0;
          totalHoldDurationSec += holdSec;
          if (bestHoldDurationSec === null || holdSec > bestHoldDurationSec) {
            bestHoldDurationSec = holdSec;
          }
        }
      } else {
        let sessionReps = 0;
        for (const s of completedSets) {
          const reps = s.actualReps;
          sessionReps += reps;
          totalRepetitions += reps;
          if (bestRepsPerSet === null || reps > bestRepsPerSet) {
            bestRepsPerSet = reps;
          }
        }

        if (
          fb &&
          typeof fb.userEnteredWeightKg === 'number' &&
          fb.userEnteredWeightKg > 0 &&
          sessionReps > 0
        ) {
          resistanceHistory.push({
            workoutId: entry.id,
            finishedAtMs: entry.summary.finishedAtMs,
            dayKey: toLocalCalendarDayKey(entry.summary.finishedAtMs),
            weightKg: fb.userEnteredWeightKg,
            reps: sessionReps,
            volumeKg: Number((fb.userEnteredWeightKg * sessionReps).toFixed(1)),
          });
        } else {
          sessionsWithoutResistance += 1;
        }
      }

      const perf = ex.performanceSummary;
      if (perf && typeof perf.overallMeasurementAvailabilityRatio === 'number') {
        availabilitySum += perf.overallMeasurementAvailabilityRatio;
        availabilityCount += 1;
        if (perf.overallMeasurementAvailabilityRatio < LOW_CONFIDENCE_THRESHOLD) {
          lowConfidenceSessionsCount += 1;
        } else {
          totalIncompleteCycles += perf.incompleteCyclesCount ?? 0;
        }
      }
    }
  }

  resistanceHistory.sort((a, b) => a.finishedAtMs - b.finishedAtMs);

  const isHold = trackingMode === ExerciseTrackingMode.HOLD_DURATION;
  const averageRepsPerSet =
    !isHold && totalCompletedSets > 0
      ? Number((totalRepetitions / totalCompletedSets).toFixed(1))
      : null;

  return {
    exerciseId,
    displayName,
    trackingMode,
    totalCompletedSessions: trendPoints.length,
    totalCompletedSets,
    totalRepetitions: isHold ? 0 : totalRepetitions,
    bestRepsPerSet: isHold ? null : bestRepsPerSet,
    averageRepsPerSet,
    totalHoldDurationSec: isHold ? Math.round(totalHoldDurationSec * 10) / 10 : 0,
    bestHoldDurationSec:
      isHold && bestHoldDurationSec !== null
        ? Math.round(bestHoldDurationSec * 10) / 10
        : null,
    resistanceHistory,
    hasIncompleteResistanceData:
      resistanceHistory.length > 0 && sessionsWithoutResistance > 0,
    averageMeasurementAvailabilityRatio:
      availabilityCount > 0
        ? Number((availabilitySum / availabilityCount).toFixed(2))
        : null,
    lowConfidenceSessionsCount,
    totalIncompleteCycles,
    trendPoints,
  };
}

export function computeAllExerciseAnalytics(params: {
  filteredWorkouts: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
}): ExercisePerformanceTrend[] {
  const seen = new Set<ExerciseTypeId>();
  for (const entry of params.filteredWorkouts) {
    for (const ex of entry.summary.exercises) {
      if (!ex.skipped && ex.completedSetsCount > 0) {
        seen.add(ex.exerciseId);
      }
    }
  }

  const results: ExercisePerformanceTrend[] = [];
  for (const exerciseId of Array.from(seen).sort()) {
    const trend = computeExerciseAnalytics({
      filteredWorkouts: params.filteredWorkouts,
      exerciseId,
      feedbackHistory: params.feedbackHistory,
    });
    if (trend) results.push(trend);
  }
  return results.sort(
    (a, b) =>
      b.totalCompletedSessions - a.totalCompletedSessions ||
      a.exerciseId.localeCompare(b.exerciseId),
  );
}
