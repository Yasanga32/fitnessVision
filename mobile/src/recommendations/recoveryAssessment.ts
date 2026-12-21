/**
 * Conservative Recovery-Aware Training Readiness Heuristic (STEP 7.4, Section 7).
 *
 * Non-medical estimate based ONLY on local completed workout frequency, recent
 * timing, and optional user-reported fatigue, soreness, difficulty, or pain.
 * Explicitly distinguishes unknown data from favorable recovery status.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  PerceivedDifficulty,
  RecoveryReadinessLevel,
  type RecoveryAssessment,
  type UserTrainingFeedback,
} from './recommendationTypes.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const RECOVERY_DISCLAIMER =
  'Estimate based only on your recent local workout log and optional self-reported feedback — not a medical or physiological readiness assessment.';

export function assessRecoveryReadiness(
  history: readonly WorkoutHistoryEntry[],
  feedbackHistory: readonly UserTrainingFeedback[],
  nowMs: number,
): RecoveryAssessment {
  const unknownFactors: string[] = [];
  const guidance: string[] = [];

  const completedHistory = history.filter(
    (entry) => entry.summary.status === 'COMPLETED',
  );
  const last7Days = completedHistory.filter(
    (entry) => nowMs - entry.summary.finishedAtMs <= 7 * DAY_MS && entry.summary.finishedAtMs <= nowMs,
  );
  const last48Hours = completedHistory.filter(
    (entry) => nowMs - entry.summary.finishedAtMs <= 48 * HOUR_MS && entry.summary.finishedAtMs <= nowMs,
  );

  let hoursSinceLastWorkout: number | null = null;
  if (completedHistory.length > 0) {
    const mostRecentMs = Math.max(
      ...completedHistory.map((e) => e.summary.finishedAtMs),
    );
    hoursSinceLastWorkout = Math.max(0, (nowMs - mostRecentMs) / HOUR_MS);
  } else {
    unknownFactors.push('No prior completed workouts recorded yet');
  }

  // Recent user feedback within the last 72 hours
  const recentFeedback = feedbackHistory
    .filter((f) => nowMs - f.recordedAtMs <= 72 * HOUR_MS && f.recordedAtMs <= nowMs)
    .sort((a, b) => b.recordedAtMs - a.recordedAtMs);

  const latestFeedback = recentFeedback[0] ?? null;
  if (!latestFeedback) {
    unknownFactors.push('No recent self-reported fatigue or soreness feedback');
  } else {
    if (latestFeedback.fatigueLevel1To5 == null) {
      unknownFactors.push('Self-reported fatigue not provided');
    }
    if (latestFeedback.sorenessLevel1To5 == null) {
      unknownFactors.push('Self-reported soreness not provided');
    }
  }

  const painReported = recentFeedback.some((f) => f.painReported === true);

  // 1. Pain always takes highest precedence — never recommend pushing through pain
  if (painReported) {
    guidance.push(
      'You recently reported pain. Do not push through pain; prioritize rest and consult a qualified healthcare professional if pain persists.',
    );
    return {
      level: RecoveryReadinessLevel.REST_RECOMMENDED,
      isMedicalAssessment: false,
      disclaimer: RECOVERY_DISCLAIMER,
      recentWorkoutsLast7Days: last7Days.length,
      recentWorkoutsLast48Hours: last48Hours.length,
      hoursSinceLastWorkout,
      painReported: true,
      unknownFactors,
      guidance,
    };
  }

  // 2. Unknown data (brand new user with no recent workouts and no feedback)
  if (last7Days.length === 0 && !latestFeedback) {
    guidance.push(
      'No recent training history or recovery feedback yet. Start conservatively at a comfortable pace.',
    );
    return {
      level: RecoveryReadinessLevel.UNKNOWN,
      isMedicalAssessment: false,
      disclaimer: RECOVERY_DISCLAIMER,
      recentWorkoutsLast7Days: 0,
      recentWorkoutsLast48Hours: 0,
      hoursSinceLastWorkout,
      painReported: false,
      unknownFactors,
      guidance,
    };
  }

  const highFatigue = (latestFeedback?.fatigueLevel1To5 ?? 0) >= 4;
  const highSoreness = (latestFeedback?.sorenessLevel1To5 ?? 0) >= 4;
  const tooDifficult =
    latestFeedback?.perceivedDifficulty === PerceivedDifficulty.TOO_DIFFICULT;

  // 3. Rest recommended for very high recent density or severe fatigue + soreness
  if (
    last7Days.length >= 6 ||
    (last48Hours.length >= 2 && (highFatigue || highSoreness)) ||
    (highFatigue && highSoreness)
  ) {
    guidance.push(
      'Recent training frequency or reported fatigue/soreness is high. Consider taking a rest day before your next session.',
    );
    return {
      level: RecoveryReadinessLevel.REST_RECOMMENDED,
      isMedicalAssessment: false,
      disclaimer: RECOVERY_DISCLAIMER,
      recentWorkoutsLast7Days: last7Days.length,
      recentWorkoutsLast48Hours: last48Hours.length,
      hoursSinceLastWorkout,
      painReported: false,
      unknownFactors,
      guidance,
    };
  }

  // 4. Reduce intensity for elevated fatigue/soreness/difficulty or back-to-back sessions
  if (
    highFatigue ||
    highSoreness ||
    tooDifficult ||
    last48Hours.length >= 2 ||
    (hoursSinceLastWorkout !== null && hoursSinceLastWorkout < 14)
  ) {
    guidance.push(
      'Consider a lighter session, shorter duration, or extra rest intervals today.',
    );
    return {
      level: RecoveryReadinessLevel.REDUCE_INTENSITY,
      isMedicalAssessment: false,
      disclaimer: RECOVERY_DISCLAIMER,
      recentWorkoutsLast7Days: last7Days.length,
      recentWorkoutsLast48Hours: last48Hours.length,
      hoursSinceLastWorkout,
      painReported: false,
      unknownFactors,
      guidance,
    };
  }

  // 5. Moderate vs Ready
  if (last7Days.length >= 4 || (latestFeedback?.fatigueLevel1To5 ?? 0) === 3) {
    guidance.push('Training load is steady; maintain a controlled pace today.');
    return {
      level: RecoveryReadinessLevel.MODERATE,
      isMedicalAssessment: false,
      disclaimer: RECOVERY_DISCLAIMER,
      recentWorkoutsLast7Days: last7Days.length,
      recentWorkoutsLast48Hours: last48Hours.length,
      hoursSinceLastWorkout,
      painReported: false,
      unknownFactors,
      guidance,
    };
  }

  guidance.push('Recent local workout density appears balanced for a standard session.');
  return {
    level: RecoveryReadinessLevel.READY,
    isMedicalAssessment: false,
    disclaimer: RECOVERY_DISCLAIMER,
    recentWorkoutsLast7Days: last7Days.length,
    recentWorkoutsLast48Hours: last48Hours.length,
    hoursSinceLastWorkout,
    painReported: false,
    unknownFactors,
    guidance,
  };
}
