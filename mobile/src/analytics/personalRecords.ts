/**
 * Deterministic Personal Records Engine (STEP 7.5, Section 5).
 *
 * - Purely derived from completed workout history + optional user-entered
 *   resistance feedback, so deleting a workout automatically recalculates PRs
 *   and repeated renders never create duplicate record events.
 * - Excludes unreliable tracking sessions (`availability < 0.70`) from PRs.
 * - Deterministic tie-breaking: highest value -> earliest achievedAtMs -> workoutId ASC.
 */

import { ExerciseTrackingMode, type ExerciseTypeId } from '../types/exercise.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type { UserTrainingFeedback } from '../recommendations/recommendationTypes.ts';
import {
  PersonalRecordType,
  type PersonalRecord,
} from './analyticsTypes.ts';

const MIN_RELIABLE_AVAILABILITY = 0.7;

interface RecordCandidate {
  exerciseId: ExerciseTypeId;
  displayName: string;
  recordType: PersonalRecordType;
  value: number;
  unit: PersonalRecord['unit'];
  workoutId: string;
  achievedAtMs: number;
}

export function computePersonalRecords(params: {
  completedWorkouts: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
}): PersonalRecord[] {
  const { completedWorkouts, feedbackHistory } = params;

  const feedbackByWorkout = new Map<string, UserTrainingFeedback>();
  for (const fb of feedbackHistory) {
    if (!feedbackByWorkout.has(fb.workoutId)) {
      feedbackByWorkout.set(fb.workoutId, fb);
    }
  }

  // Process chronologically (oldest -> newest) so `previousValue` reflects
  // the real prior record superseded by the current best.
  const chronological = [...completedWorkouts]
    .filter((w) => w.summary.status === 'COMPLETED')
    .sort((a, b) => {
      if (a.summary.finishedAtMs !== b.summary.finishedAtMs) {
        return a.summary.finishedAtMs - b.summary.finishedAtMs;
      }
      return a.id.localeCompare(b.id);
    });

  const bestByKey = new Map<string, PersonalRecord>();

  const consider = (candidate: RecordCandidate) => {
    if (!Number.isFinite(candidate.value) || candidate.value <= 0) return;
    const key = `${candidate.exerciseId}::${candidate.recordType}`;
    const existing = bestByKey.get(key);

    if (!existing) {
      bestByKey.set(key, {
        id: `pr_${candidate.exerciseId}_${candidate.recordType}`,
        exerciseId: candidate.exerciseId,
        displayName: candidate.displayName,
        recordType: candidate.recordType,
        value: candidate.value,
        unit: candidate.unit,
        workoutId: candidate.workoutId,
        achievedAtMs: candidate.achievedAtMs,
        previousValue: null,
        previousAchievedAtMs: null,
      });
      return;
    }

    // Strict improvement updates PR and records previous value;
    // exact ties keep the earliest achieved workout deterministically.
    if (candidate.value > existing.value) {
      bestByKey.set(key, {
        id: existing.id,
        exerciseId: candidate.exerciseId,
        displayName: candidate.displayName,
        recordType: candidate.recordType,
        value: candidate.value,
        unit: candidate.unit,
        workoutId: candidate.workoutId,
        achievedAtMs: candidate.achievedAtMs,
        previousValue: existing.value,
        previousAchievedAtMs: existing.achievedAtMs,
      });
    }
  };

  for (const entry of chronological) {
    const s = entry.summary;
    const fb = feedbackByWorkout.get(entry.id) ?? null;

    for (const ex of s.exercises) {
      if (ex.skipped || ex.completedSetsCount <= 0) continue;

      // Reject unreliable pose-tracking sessions from PR qualification
      const avail = ex.performanceSummary?.overallMeasurementAvailabilityRatio;
      if (typeof avail === 'number' && avail < MIN_RELIABLE_AVAILABILITY) {
        continue;
      }

      const mode = ex.trackingMode ?? ExerciseTrackingMode.REPETITIONS;
      const completedSets = ex.sets.filter(
        (set) => set.status === 'COMPLETED' && !set.isManualCompletion,
      );
      if (completedSets.length === 0) continue;

      if (mode === ExerciseTrackingMode.HOLD_DURATION) {
        let maxHoldSec = 0;
        for (const set of completedSets) {
          const hold = set.actualHoldDurationSec ?? 0;
          if (hold > maxHoldSec) maxHoldSec = hold;
        }
        consider({
          exerciseId: ex.exerciseId,
          displayName: ex.displayName,
          recordType: PersonalRecordType.LONGEST_HOLD_SEC,
          value: Math.round(maxHoldSec * 10) / 10,
          unit: 'sec',
          workoutId: entry.id,
          achievedAtMs: s.finishedAtMs,
        });
      } else {
        let maxSetReps = 0;
        let workoutReps = 0;
        for (const set of completedSets) {
          if (set.actualReps > maxSetReps) maxSetReps = set.actualReps;
          workoutReps += set.actualReps;
        }

        consider({
          exerciseId: ex.exerciseId,
          displayName: ex.displayName,
          recordType: PersonalRecordType.MAX_REPS_SET,
          value: maxSetReps,
          unit: 'reps',
          workoutId: entry.id,
          achievedAtMs: s.finishedAtMs,
        });

        consider({
          exerciseId: ex.exerciseId,
          displayName: ex.displayName,
          recordType: PersonalRecordType.MAX_REPS_WORKOUT,
          value: workoutReps,
          unit: 'reps',
          workoutId: entry.id,
          achievedAtMs: s.finishedAtMs,
        });

        if (
          fb &&
          typeof fb.userEnteredWeightKg === 'number' &&
          fb.userEnteredWeightKg > 0 &&
          workoutReps > 0
        ) {
          consider({
            exerciseId: ex.exerciseId,
            displayName: ex.displayName,
            recordType: PersonalRecordType.MAX_WEIGHT_KG,
            value: Number(fb.userEnteredWeightKg.toFixed(1)),
            unit: 'kg',
            workoutId: entry.id,
            achievedAtMs: s.finishedAtMs,
          });

          consider({
            exerciseId: ex.exerciseId,
            displayName: ex.displayName,
            recordType: PersonalRecordType.MAX_VOLUME_KG,
            value: Number((fb.userEnteredWeightKg * workoutReps).toFixed(1)),
            unit: 'kg·reps',
            workoutId: entry.id,
            achievedAtMs: s.finishedAtMs,
          });
        }
      }
    }
  }

  return Array.from(bestByKey.values()).sort((a, b) => {
    if (b.achievedAtMs !== a.achievedAtMs) {
      return b.achievedAtMs - a.achievedAtMs;
    }
    return a.id.localeCompare(b.id);
  });
}
