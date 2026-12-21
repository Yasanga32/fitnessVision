/**
 * Conservative Progressive Overload & Form-Aware Analysis Engine
 * (STEP 7.4, Sections 5 & 6).
 *
 * Rules:
 * - Requires at least 2 completed sessions for an exercise before suggesting
 *   any progression (never progresses off a single workout).
 * - Suggests AT MOST ONE training variable change per exercise at a time.
 * - Weight progression is ONLY suggested when >=2 sessions have reliable
 *   user-entered dumbbell weight (`userEnteredWeightKg > 0`).
 * - Distinguishes low tracking confidence (`overallMeasurementAvailabilityRatio < 0.70`)
 *   from repeated reliable incomplete movement cycles.
 * - Blocks progression whenever pain is reported or recovery recommends rest.
 * - Every suggestion requires explicit user acceptance and NEVER mutates
 *   completed workout records.
 */

import { ExerciseTrackingMode, type ExerciseTypeId } from '../types/exercise.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  FormSignalKind,
  PerceivedDifficulty,
  ProgressionAction,
  ProgressionVariable,
  RecoveryReadinessLevel,
  type FormAwareSignal,
  type ProgressionSuggestion,
  type RecoveryAssessment,
  type UserTrainingFeedback,
} from './recommendationTypes.ts';

const MIN_SESSIONS_FOR_PROGRESSION = 2;
const RELIABLE_AVAILABILITY_THRESHOLD = 0.7;

interface ExerciseSessionObservation {
  workoutId: string;
  exerciseId: ExerciseTypeId;
  displayName: string;
  trackingMode: ExerciseTrackingMode;
  targetReps: number;
  actualRepsPerSetAvg: number;
  targetHoldSec: number;
  actualHoldSecPerSetAvg: number;
  targetSets: number;
  completedSets: number;
  availabilityRatio: number | null;
  incompleteCycles: number;
  feedback: UserTrainingFeedback | null;
}

export function analyzeFormAndProgressions(params: {
  history: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
  recovery: RecoveryAssessment;
  acceptedProgressionIds: readonly string[];
}): {
  formSignals: FormAwareSignal[];
  progressions: ProgressionSuggestion[];
} {
  const { history, feedbackHistory, recovery, acceptedProgressionIds } = params;
  const acceptedSet = new Set(acceptedProgressionIds);
  const feedbackByWorkout = new Map<string, UserTrainingFeedback>();
  for (const fb of feedbackHistory) {
    if (!feedbackByWorkout.has(fb.workoutId)) {
      feedbackByWorkout.set(fb.workoutId, fb);
    }
  }

  // Group recent completed observations by exerciseId (newest first, up to 5 sessions)
  const byExercise = new Map<ExerciseTypeId, ExerciseSessionObservation[]>();
  const completedHistory = history.filter((e) => e.summary.status === 'COMPLETED');

  for (const entry of completedHistory) {
    const fb = feedbackByWorkout.get(entry.id) ?? null;
    for (const ex of entry.summary.exercises) {
      if (ex.skipped || ex.completedSetsCount === 0) continue;
      const list = byExercise.get(ex.exerciseId) ?? [];
      if (list.length >= 5) continue;

      const mode = ex.trackingMode ?? ExerciseTrackingMode.REPETITIONS;
      const completedSets = ex.sets.filter((s) => s.status === 'COMPLETED');
      const avgReps =
        completedSets.length > 0
          ? completedSets.reduce((sum, s) => sum + s.actualReps, 0) /
            completedSets.length
          : 0;
      const avgHold =
        completedSets.length > 0
          ? completedSets.reduce(
              (sum, s) => sum + (s.actualHoldDurationSec ?? 0),
              0,
            ) / completedSets.length
          : 0;

      list.push({
        workoutId: entry.id,
        exerciseId: ex.exerciseId,
        displayName: ex.displayName,
        trackingMode: mode,
        targetReps: ex.targetRepsPerSet,
        actualRepsPerSetAvg: avgReps,
        targetHoldSec: ex.targetHoldDurationSec ?? 30,
        actualHoldSecPerSetAvg: avgHold,
        targetSets: ex.targetSets,
        completedSets: ex.completedSetsCount,
        availabilityRatio:
          ex.performanceSummary?.overallMeasurementAvailabilityRatio ?? null,
        incompleteCycles: ex.performanceSummary?.incompleteCyclesCount ?? 0,
        feedback: fb,
      });
      byExercise.set(ex.exerciseId, list);
    }
  }

  const formSignals: FormAwareSignal[] = [];
  const progressions: ProgressionSuggestion[] = [];

  const sortedIds = Array.from(byExercise.keys()).sort();

  for (const exerciseId of sortedIds) {
    const obs = byExercise.get(exerciseId)!;
    const latest = obs[0];

    const withAvailability = obs.filter((o) => o.availabilityRatio !== null);
    const avgAvailability =
      withAvailability.length > 0
        ? withAvailability.reduce((s, o) => s + (o.availabilityRatio ?? 0), 0) /
          withAvailability.length
        : null;
    const totalIncomplete = obs.reduce((s, o) => s + o.incompleteCycles, 0);

    // --- 1. Form-aware signal (distinguish tracking confidence vs reliable incomplete cycles) ---
    let formKind: FormSignalKind = FormSignalKind.INSUFFICIENT_DATA;
    let formSuggestion =
      'Complete additional tracked sessions to gather observational movement consistency data.';

    if (avgAvailability !== null && avgAvailability < RELIABLE_AVAILABILITY_THRESHOLD) {
      formKind = FormSignalKind.LOW_TRACKING_CONFIDENCE;
      formSuggestion =
        'Camera tracking visibility was frequently interrupted. Improve lighting or camera framing before interpreting movement metrics — low tracking confidence is not treated as poor form.';
    } else if (
      avgAvailability !== null &&
      avgAvailability >= RELIABLE_AVAILABILITY_THRESHOLD &&
      totalIncomplete >= 3
    ) {
      formKind = FormSignalKind.REPEATED_INCOMPLETE_CYCLES;
      formSuggestion =
        'Multiple reliably tracked incomplete movement cycles were observed. Consider slowing your tempo or reducing target volume to focus on full controlled range.';
    } else if (avgAvailability !== null && obs.length >= MIN_SESSIONS_FOR_PROGRESSION) {
      formKind = FormSignalKind.RELIABLE_CONSISTENT;
      formSuggestion =
        'Tracking visibility and movement cycle completion were consistent across recent sessions.';
    }

    formSignals.push({
      exerciseId,
      kind: formKind,
      sampleSessionsCount: obs.length,
      averageAvailabilityRatio:
        avgAvailability !== null ? Number(avgAvailability.toFixed(2)) : null,
      totalIncompleteCycles: totalIncomplete,
      suggestion: formSuggestion,
      easierAlternativeProgramId:
        formKind === FormSignalKind.REPEATED_INCOMPLETE_CYCLES
          ? 'full_body_bodyweight'
          : null,
    });

    // --- 2. Progressive overload (requires >= 2 sessions) ---
    if (obs.length < MIN_SESSIONS_FOR_PROGRESSION) {
      continue;
    }

    // Never suggest progression when pain is reported or rest is recommended
    if (
      recovery.painReported ||
      recovery.level === RecoveryReadinessLevel.REST_RECOMMENDED
    ) {
      continue;
    }

    // Never suggest progression when tracking confidence is low
    if (formKind === FormSignalKind.LOW_TRACKING_CONFIDENCE) {
      continue;
    }

    const recent2 = obs.slice(0, MIN_SESSIONS_FOR_PROGRESSION);
    const anyTooDifficult = recent2.some(
      (o) => o.feedback?.perceivedDifficulty === PerceivedDifficulty.TOO_DIFFICULT,
    );

    // Conservative reduction if repeated reliable incomplete cycles or "too difficult"
    if (anyTooDifficult || formKind === FormSignalKind.REPEATED_INCOMPLETE_CYCLES) {
      if (latest.trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
        const reducedHold = Math.max(15, latest.targetHoldSec - 5);
        const id = `prog_${exerciseId}_reduce_hold_${reducedHold}`;
        progressions.push({
          id,
          exerciseId,
          displayName: latest.displayName,
          action: ProgressionAction.REDUCE,
          variable: ProgressionVariable.HOLD_SEC,
          currentValue: latest.targetHoldSec,
          suggestedValue: reducedHold,
          unit: 'sec',
          rationale: anyTooDifficult
            ? 'Recent session was marked too difficult; reducing hold target conservatively.'
            : 'Repeated reliably tracked incomplete cycles; reducing hold target to support control.',
          evidenceSessionsCount: obs.length,
          requiresUserAcceptance: true,
          accepted: acceptedSet.has(id),
        });
      } else {
        const reducedReps = Math.max(5, latest.targetReps - 2);
        const id = `prog_${exerciseId}_reduce_reps_${reducedReps}`;
        progressions.push({
          id,
          exerciseId,
          displayName: latest.displayName,
          action: ProgressionAction.REDUCE,
          variable: ProgressionVariable.REPS,
          currentValue: latest.targetReps,
          suggestedValue: reducedReps,
          unit: 'reps',
          rationale: anyTooDifficult
            ? 'Recent session was marked too difficult; reducing rep target conservatively.'
            : 'Repeated reliably tracked incomplete cycles; reducing rep target to focus on steady execution.',
          evidenceSessionsCount: obs.length,
          requiresUserAcceptance: true,
          accepted: acceptedSet.has(id),
        });
      }
      continue;
    }

    // Hold steady when recovery suggests reducing intensity
    if (recovery.level === RecoveryReadinessLevel.REDUCE_INTENSITY) {
      continue;
    }

    // Check consistent target completion across the last 2 sessions
    const consistentTargetMet = recent2.every((o) => {
      if (o.completedSets < o.targetSets) return false;
      if (o.trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
        return o.actualHoldSecPerSetAvg >= o.targetHoldSec * 0.95;
      }
      return o.actualRepsPerSetAvg >= o.targetReps;
    });

    if (!consistentTargetMet) {
      continue;
    }

    // Single-variable progression: weight ONLY if user entered weight across >= 2 sessions
    const weightsEntered = recent2
      .map((o) => o.feedback?.userEnteredWeightKg ?? null)
      .filter((w): w is number => typeof w === 'number' && w > 0);
    const allTooEasy = recent2.every(
      (o) => o.feedback?.perceivedDifficulty === PerceivedDifficulty.TOO_EASY,
    );

    if (weightsEntered.length >= MIN_SESSIONS_FOR_PROGRESSION && allTooEasy) {
      const currentKg = weightsEntered[0];
      const nextKg = Number((currentKg + 2.5).toFixed(1));
      const id = `prog_${exerciseId}_inc_weight_${nextKg}`;
      progressions.push({
        id,
        exerciseId,
        displayName: latest.displayName,
        action: ProgressionAction.INCREASE,
        variable: ProgressionVariable.WEIGHT_KG,
        currentValue: currentKg,
        suggestedValue: nextKg,
        unit: 'kg',
        rationale: `Targets met across ${recent2.length} sessions with "too easy" feedback and recorded dumbbell weight.`,
        evidenceSessionsCount: obs.length,
        requiresUserAcceptance: true,
        accepted: acceptedSet.has(id),
      });
    } else if (latest.trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
      const nextHold = Math.min(90, latest.targetHoldSec + 5);
      if (nextHold > latest.targetHoldSec) {
        const id = `prog_${exerciseId}_inc_hold_${nextHold}`;
        progressions.push({
          id,
          exerciseId,
          displayName: latest.displayName,
          action: ProgressionAction.INCREASE,
          variable: ProgressionVariable.HOLD_SEC,
          currentValue: latest.targetHoldSec,
          suggestedValue: nextHold,
          unit: 'sec',
          rationale: `Hold target achieved consistently across ${recent2.length} completed sessions.`,
          evidenceSessionsCount: obs.length,
          requiresUserAcceptance: true,
          accepted: acceptedSet.has(id),
        });
      }
    } else if (latest.targetReps < 15) {
      const step = allTooEasy ? 2 : 1;
      const nextReps = Math.min(15, latest.targetReps + step);
      const id = `prog_${exerciseId}_inc_reps_${nextReps}`;
      progressions.push({
        id,
        exerciseId,
        displayName: latest.displayName,
        action: ProgressionAction.INCREASE,
        variable: ProgressionVariable.REPS,
        currentValue: latest.targetReps,
        suggestedValue: nextReps,
        unit: 'reps',
        rationale: `Repetition target met across ${recent2.length} consecutive sessions; suggesting a conservative +${step} rep increase.`,
        evidenceSessionsCount: obs.length,
        requiresUserAcceptance: true,
        accepted: acceptedSet.has(id),
      });
    } else if (latest.targetSets < 4) {
      const nextSets = latest.targetSets + 1;
      const id = `prog_${exerciseId}_inc_sets_${nextSets}`;
      progressions.push({
        id,
        exerciseId,
        displayName: latest.displayName,
        action: ProgressionAction.INCREASE,
        variable: ProgressionVariable.SETS,
        currentValue: latest.targetSets,
        suggestedValue: nextSets,
        unit: 'sets',
        rationale: `Consistent 15+ rep completion across ${recent2.length} sessions; suggesting +1 set while keeping reps unchanged.`,
        evidenceSessionsCount: obs.length,
        requiresUserAcceptance: true,
        accepted: acceptedSet.has(id),
      });
    }
  }

  return { formSignals, progressions };
}
