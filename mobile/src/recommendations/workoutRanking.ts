/**
 * Deterministic Workout Compatibility Filtering & Ranking Engine (STEP 7.4, Section 3).
 *
 * Scoring Weights (max 100 pts):
 * - Goal alignment:               0..30 pts
 * - Experience level alignment:   0..20 pts
 * - Duration proximity:           0..20 pts
 * - Variety / recency freshness:  0..15 pts
 * - Recovery & feedback fit:      0..15 pts
 *
 * Hard constraints applied BEFORE ranking:
 * 1. Every exercise in a program MUST be implemented in `ExerciseRegistry`.
 * 2. Unavailable equipment (e.g. dumbbells when user selected `NO_EQUIPMENT`)
 *    is NEVER recommended.
 *
 * Deterministic tie-breaking:
 *   score DESC -> durationDelta ASC -> program.id ASC
 */

import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  type UserPreferences,
} from '../types/profile.ts';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type WorkoutProgram,
} from '../types/program.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import { defaultExerciseRegistry, type ExerciseRegistry } from '../exercises/registry.ts';
import { isProgramCompatibleWithEquipment } from '../profile/profilePersonalization.ts';
import {
  PerceivedDifficulty,
  RecommendationConfidence,
  RecoveryReadinessLevel,
  type RecommendationReason,
  type RecommendedWorkout,
  type RecoveryAssessment,
  type ScoreBreakdown,
  type UserTrainingFeedback,
} from './recommendationTypes.ts';

/** Explicit goal affinity table for the 6 implemented workout templates. */
const PROGRAM_GOAL_AFFINITY: Record<string, Record<FitnessGoal, number>> = {
  full_body_bodyweight: {
    GENERAL_FITNESS: 30,
    BUILD_MUSCLE: 20,
    IMPROVE_STRENGTH: 20,
    IMPROVE_ENDURANCE: 24,
  },
  upper_body_dumbbell: {
    GENERAL_FITNESS: 22,
    BUILD_MUSCLE: 30,
    IMPROVE_STRENGTH: 28,
    IMPROVE_ENDURANCE: 14,
  },
  lower_body_bodyweight: {
    GENERAL_FITNESS: 24,
    BUILD_MUSCLE: 24,
    IMPROVE_STRENGTH: 24,
    IMPROVE_ENDURANCE: 22,
  },
  core_workout: {
    GENERAL_FITNESS: 24,
    BUILD_MUSCLE: 16,
    IMPROVE_STRENGTH: 22,
    IMPROVE_ENDURANCE: 16,
  },
  dumbbell_strength: {
    GENERAL_FITNESS: 20,
    BUILD_MUSCLE: 30,
    IMPROVE_STRENGTH: 30,
    IMPROVE_ENDURANCE: 14,
  },
  bodyweight_cardio: {
    GENERAL_FITNESS: 26,
    BUILD_MUSCLE: 12,
    IMPROVE_STRENGTH: 12,
    IMPROVE_ENDURANCE: 30,
  },
};

export function isProgramSupportedByRegistry(
  program: WorkoutProgram,
  registry: ExerciseRegistry = defaultExerciseRegistry,
): boolean {
  if (!program.exercises || program.exercises.length === 0) return false;
  return program.exercises.every((item) => {
    const def = registry.get(item.exerciseId);
    return def !== undefined && def.isImplemented;
  });
}

function computeGoalScore(program: WorkoutProgram, goal: FitnessGoal): number {
  const mapped = PROGRAM_GOAL_AFFINITY[program.id];
  if (mapped) {
    return mapped[goal];
  }
  // Fallback heuristic for any custom/future template
  if (goal === FitnessGoal.IMPROVE_ENDURANCE) {
    return program.equipment === ProgramEquipment.BODYWEIGHT ? 24 : 18;
  }
  if (goal === FitnessGoal.BUILD_MUSCLE || goal === FitnessGoal.IMPROVE_STRENGTH) {
    return program.equipment === ProgramEquipment.DUMBBELLS ? 26 : 20;
  }
  return 24;
}

function computeExperienceScore(
  program: WorkoutProgram,
  level: ExperienceLevel,
): number {
  if (level === ExperienceLevel.BEGINNER) {
    return program.difficulty === ProgramDifficulty.BEGINNER ? 20 : 8;
  }
  if (level === ExperienceLevel.INTERMEDIATE) {
    return program.difficulty === ProgramDifficulty.INTERMEDIATE ? 20 : 14;
  }
  // ADVANCED prefers INTERMEDIATE among currently available templates
  return program.difficulty === ProgramDifficulty.INTERMEDIATE ? 20 : 12;
}

function computeDurationScore(
  program: WorkoutProgram,
  preferredDurationMin: number,
): number {
  const diff = Math.abs(program.estimatedDurationMin - preferredDurationMin);
  if (diff <= 3) return 20;
  if (diff <= 6) return 16;
  if (diff <= 10) return 11;
  return 6;
}

function computeVarietyScore(
  program: WorkoutProgram,
  recentHistory: readonly WorkoutHistoryEntry[],
): number {
  if (recentHistory.length === 0) return 12;
  const last1 = recentHistory[0]?.summary.programId;
  const last2 = recentHistory[1]?.summary.programId;
  if (last1 === program.id) return 3; // Avoid repeating the exact same workout back-to-back
  if (last2 === program.id) return 9;
  return 15;
}

function computeRecoveryAndFeedbackScore(
  program: WorkoutProgram,
  recovery: RecoveryAssessment,
  feedbackHistory: readonly UserTrainingFeedback[],
  intensityPreference: 'CONSERVATIVE' | 'BALANCED',
): { score: number; suggestedIntensity: 'LIGHT' | 'MODERATE' | 'STANDARD'; note: string | null } {
  let score = 10;
  let suggestedIntensity: 'LIGHT' | 'MODERATE' | 'STANDARD' =
    intensityPreference === 'CONSERVATIVE' ? 'MODERATE' : 'STANDARD';
  let note: string | null = null;

  if (
    recovery.level === RecoveryReadinessLevel.REST_RECOMMENDED ||
    recovery.level === RecoveryReadinessLevel.REDUCE_INTENSITY
  ) {
    suggestedIntensity = 'LIGHT';
    if (
      program.difficulty === ProgramDifficulty.BEGINNER ||
      program.estimatedDurationMin <= 15
    ) {
      score += 5;
      note = 'Lighter, shorter template prioritized based on recent recovery estimate.';
    } else {
      score -= 4;
    }
  } else if (recovery.level === RecoveryReadinessLevel.MODERATE) {
    suggestedIntensity = 'MODERATE';
  }

  // Conservative feedback adjustment for this specific program
  const programFeedback = feedbackHistory.filter((f) => f.programId === program.id);
  const latest = programFeedback[0];
  if (latest) {
    if (latest.perceivedDifficulty === PerceivedDifficulty.TOO_DIFFICULT) {
      score -= 4;
      suggestedIntensity = 'LIGHT';
      note = 'Adjusted conservatively after previous "too difficult" feedback.';
    } else if (latest.perceivedDifficulty === PerceivedDifficulty.ABOUT_RIGHT) {
      score += 3;
    } else if (latest.perceivedDifficulty === PerceivedDifficulty.TOO_EASY) {
      score += 1;
    }
  }

  return {
    score: Math.max(0, Math.min(15, score)),
    suggestedIntensity,
    note,
  };
}

export interface RankWorkoutsParams {
  programs: readonly WorkoutProgram[];
  preferences: UserPreferences | null;
  history: readonly WorkoutHistoryEntry[];
  recovery: RecoveryAssessment;
  feedbackHistory: readonly UserTrainingFeedback[];
  dismissedProgramIds: readonly string[];
  intensityPreference: 'CONSERVATIVE' | 'BALANCED';
  registry?: ExerciseRegistry;
}

export interface RankWorkoutsResult {
  ranked: RecommendedWorkout[];
  usedFallback: boolean;
  fallbackReason: string | null;
}

export function rankCompatibleWorkouts(
  params: RankWorkoutsParams,
): RankWorkoutsResult {
  const {
    programs,
    preferences,
    history,
    recovery,
    feedbackHistory,
    dismissedProgramIds,
    intensityPreference,
    registry = defaultExerciseRegistry,
  } = params;

  const effectivePrefs = preferences ?? DEFAULT_USER_PREFERENCES;

  // Hard filter 1: only camera-supported exercises implemented in ExerciseRegistry
  const supported = programs.filter((p) =>
    isProgramSupportedByRegistry(p, registry),
  );

  // Hard filter 2: equipment compatibility (NEVER recommend unavailable equipment)
  const equipmentCompatible = supported.filter((p) =>
    isProgramCompatibleWithEquipment(p, effectivePrefs.availableEquipment),
  );

  if (equipmentCompatible.length === 0) {
    return {
      ranked: [],
      usedFallback: true,
      fallbackReason:
        'No compatible workout templates match your current equipment and supported exercise trackers.',
    };
  }

  const dismissedSet = new Set(dismissedProgramIds);
  const nonDismissed = equipmentCompatible.filter((p) => !dismissedSet.has(p.id));
  const usedDismissalFallback = nonDismissed.length === 0;
  const pool = usedDismissalFallback ? equipmentCompatible : nonDismissed;

  const hasHistory = history.length > 0;
  const hasProfile = preferences !== null;

  const scored: RecommendedWorkout[] = pool.map((program) => {
    const goalScore = computeGoalScore(program, effectivePrefs.fitnessGoal);
    const experienceScore = computeExperienceScore(
      program,
      effectivePrefs.experienceLevel,
    );
    const durationScore = computeDurationScore(
      program,
      effectivePrefs.preferredDurationMin,
    );
    const varietyScore = computeVarietyScore(program, history);
    const recFb = computeRecoveryAndFeedbackScore(
      program,
      recovery,
      feedbackHistory,
      intensityPreference,
    );

    const totalScore =
      goalScore +
      experienceScore +
      durationScore +
      varietyScore +
      recFb.score;

    const scoreBreakdown: ScoreBreakdown = {
      goalScore,
      experienceScore,
      durationScore,
      varietyScore,
      recoveryFeedbackScore: recFb.score,
      totalScore,
    };

    const reasons: RecommendationReason[] = [];
    if (goalScore >= 24) {
      reasons.push({
        code: 'GOAL_MATCH',
        label: 'Matches your fitness goal',
        detail: `Aligned with ${effectivePrefs.fitnessGoal.replace(/_/g, ' ').toLowerCase()}.`,
        weightContribution: goalScore,
      });
    }
    if (experienceScore >= 18) {
      reasons.push({
        code: 'EXPERIENCE_MATCH',
        label: 'Fits your experience level',
        detail: `${program.difficulty} difficulty suits ${effectivePrefs.experienceLevel.toLowerCase()} training.`,
        weightContribution: experienceScore,
      });
    }
    if (durationScore >= 16) {
      reasons.push({
        code: 'DURATION_MATCH',
        label: 'Fits your target duration',
        detail: `~${program.estimatedDurationMin} min is close to your ${effectivePrefs.preferredDurationMin}-min preference.`,
        weightContribution: durationScore,
      });
    }
    if (hasHistory && varietyScore >= 15) {
      reasons.push({
        code: 'VARIETY_ROTATION',
        label: 'Adds workout variety',
        detail: 'Rotates away from your most recently completed workout.',
        weightContribution: varietyScore,
      });
    }
    if (recFb.note) {
      reasons.push({
        code: 'RECOVERY_OR_FEEDBACK',
        label: 'Recovery-aware adjustment',
        detail: recFb.note,
        weightContribution: recFb.score,
      });
    }
    if (reasons.length === 0) {
      reasons.push({
        code: 'COMPATIBLE_FALLBACK',
        label: 'Compatible home template',
        detail: `Uses only your available equipment (${effectivePrefs.availableEquipment.replace(/_/g, ' ').toLowerCase()}).`,
        weightContribution: totalScore,
      });
    }

    const confidence: RecommendationConfidence = usedDismissalFallback
      ? RecommendationConfidence.FALLBACK
      : !hasProfile
        ? RecommendationConfidence.LOW
        : hasHistory
          ? RecommendationConfidence.HIGH
          : RecommendationConfidence.MODERATE;

    return {
      program,
      score: totalScore,
      scoreBreakdown,
      confidence,
      suggestedIntensity: recFb.suggestedIntensity,
      reasons,
      usedFallback: usedDismissalFallback || !hasProfile,
    };
  });

  // Deterministic tie-breaking: score DESC -> durationDelta ASC -> id ASC
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const durA = Math.abs(
      a.program.estimatedDurationMin - effectivePrefs.preferredDurationMin,
    );
    const durB = Math.abs(
      b.program.estimatedDurationMin - effectivePrefs.preferredDurationMin,
    );
    if (durA !== durB) return durA - durB;
    return a.program.id.localeCompare(b.program.id);
  });

  return {
    ranked: scored,
    usedFallback: usedDismissalFallback || !hasProfile,
    fallbackReason: usedDismissalFallback
      ? 'All compatible workouts were dismissed; showing compatible templates again.'
      : !hasProfile
        ? 'No saved profile preferences yet; showing beginner-friendly bodyweight defaults.'
        : null,
  };
}
