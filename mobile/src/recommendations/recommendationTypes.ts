/**
 * Strongly Typed Personalized Recommendation Engine Contracts (STEP 7.4).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * Privacy & Safety Boundaries:
 * - Operates 100% offline using local profile, completed workout history, and
 *   optional user training feedback.
 * - Never persists raw camera frames, video, or pose landmark streams.
 * - Recovery and progression heuristics are non-medical estimates only.
 */

import type { ExerciseTypeId } from '../types/exercise.ts';
import type { TrainingDay, UserProfile } from '../types/profile.ts';
import type { WorkoutProgram } from '../types/program.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';

export const RECOMMENDATION_SCHEMA_VERSION = 1 as const;
export const RECOMMENDATION_STORAGE_KEY = 'fitnessVision.recommendations.v1' as const;

export const RecommendationConfidence = {
  HIGH: 'HIGH',
  MODERATE: 'MODERATE',
  LOW: 'LOW',
  FALLBACK: 'FALLBACK',
} as const;

export type RecommendationConfidence =
  (typeof RecommendationConfidence)[keyof typeof RecommendationConfidence];

export const RecoveryReadinessLevel = {
  READY: 'READY',
  MODERATE: 'MODERATE',
  REDUCE_INTENSITY: 'REDUCE_INTENSITY',
  REST_RECOMMENDED: 'REST_RECOMMENDED',
  UNKNOWN: 'UNKNOWN',
} as const;

export type RecoveryReadinessLevel =
  (typeof RecoveryReadinessLevel)[keyof typeof RecoveryReadinessLevel];

export const PerceivedDifficulty = {
  TOO_EASY: 'TOO_EASY',
  ABOUT_RIGHT: 'ABOUT_RIGHT',
  TOO_DIFFICULT: 'TOO_DIFFICULT',
} as const;

export type PerceivedDifficulty =
  (typeof PerceivedDifficulty)[keyof typeof PerceivedDifficulty];

export const ProgressionVariable = {
  REPS: 'REPS',
  SETS: 'SETS',
  REST_SEC: 'REST_SEC',
  HOLD_SEC: 'HOLD_SEC',
  WEIGHT_KG: 'WEIGHT_KG',
  DIFFICULTY: 'DIFFICULTY',
} as const;

export type ProgressionVariable =
  (typeof ProgressionVariable)[keyof typeof ProgressionVariable];

export const ProgressionAction = {
  INCREASE: 'INCREASE',
  MAINTAIN: 'MAINTAIN',
  REDUCE: 'REDUCE',
} as const;

export type ProgressionAction =
  (typeof ProgressionAction)[keyof typeof ProgressionAction];

export const FormSignalKind = {
  LOW_TRACKING_CONFIDENCE: 'LOW_TRACKING_CONFIDENCE',
  REPEATED_INCOMPLETE_CYCLES: 'REPEATED_INCOMPLETE_CYCLES',
  RELIABLE_CONSISTENT: 'RELIABLE_CONSISTENT',
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',
} as const;

export type FormSignalKind =
  (typeof FormSignalKind)[keyof typeof FormSignalKind];

export const PlanDayStatus = {
  SCHEDULED: 'SCHEDULED',
  COMPLETED: 'COMPLETED',
  MISSED: 'MISSED',
  REST: 'REST',
} as const;

export type PlanDayStatus = (typeof PlanDayStatus)[keyof typeof PlanDayStatus];

export interface RecommendationReason {
  code: string;
  label: string;
  detail: string;
  weightContribution: number;
}

export interface ScoreBreakdown {
  goalScore: number;
  experienceScore: number;
  durationScore: number;
  varietyScore: number;
  recoveryFeedbackScore: number;
  totalScore: number;
}

export interface RecommendedWorkout {
  program: WorkoutProgram;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  confidence: RecommendationConfidence;
  suggestedIntensity: 'LIGHT' | 'MODERATE' | 'STANDARD';
  reasons: RecommendationReason[];
  usedFallback: boolean;
}

export interface RecoveryAssessment {
  level: RecoveryReadinessLevel;
  isMedicalAssessment: false;
  disclaimer: string;
  recentWorkoutsLast7Days: number;
  recentWorkoutsLast48Hours: number;
  hoursSinceLastWorkout: number | null;
  painReported: boolean;
  unknownFactors: string[];
  guidance: string[];
}

export interface FormAwareSignal {
  exerciseId: ExerciseTypeId;
  kind: FormSignalKind;
  sampleSessionsCount: number;
  averageAvailabilityRatio: number | null;
  totalIncompleteCycles: number;
  suggestion: string;
  easierAlternativeProgramId?: string | null;
}

export interface ProgressionSuggestion {
  id: string;
  exerciseId: ExerciseTypeId;
  displayName: string;
  action: ProgressionAction;
  variable: ProgressionVariable;
  currentValue: number;
  suggestedValue: number;
  unit: string;
  rationale: string;
  evidenceSessionsCount: number;
  requiresUserAcceptance: true;
  accepted: boolean;
}

export interface UserTrainingFeedback {
  id: string;
  workoutId: string;
  programId: string | null;
  recordedAtMs: number;
  perceivedDifficulty: PerceivedDifficulty;
  /** Optional 1-10 perceived exertion (RPE). */
  rpe1To10?: number | null;
  /** Optional 1-5 self-reported fatigue (5 = very fatigued). */
  fatigueLevel1To5?: number | null;
  /** Optional 1-5 self-reported soreness (5 = very sore). */
  sorenessLevel1To5?: number | null;
  /** Optional pain flag; blocks progression and surfaces safety guidance. */
  painReported?: boolean;
  /** Optional user-entered dumbbell resistance in kg for progression tracking. */
  userEnteredWeightKg?: number | null;
}

export interface WeeklyPlanDaySlot {
  day: TrainingDay;
  dayIndex: number; // 0 = MON .. 6 = SUN
  isRestDay: boolean;
  programId: string | null;
  programName: string | null;
  estimatedDurationMin: number;
  status: PlanDayStatus;
  completedWorkoutId: string | null;
  isManualSubstitution: boolean;
}

export interface WeeklyTrainingPlan {
  id: string;
  weekStartIso: string; // YYYY-MM-DD (Monday)
  generatedAtMs: number;
  daysPerWeek: number;
  preferredDays: TrainingDay[];
  days: WeeklyPlanDaySlot[];
  completedCount: number;
  scheduledCount: number;
  missedCount: number;
  coverageNote: string;
}

export interface RecommendationPreferences {
  daysPerWeek: number; // 1..6
  preferredTrainingDays: TrainingDay[];
  intensityPreference: 'CONSERVATIVE' | 'BALANCED';
}

export const DEFAULT_RECOMMENDATION_PREFERENCES: RecommendationPreferences = {
  daysPerWeek: 3,
  preferredTrainingDays: [],
  intensityPreference: 'BALANCED',
};

export interface RecommendationStateEnvelope {
  schemaVersion: typeof RECOMMENDATION_SCHEMA_VERSION;
  updatedAtMs: number;
  preferences: RecommendationPreferences;
  activePlan: WeeklyTrainingPlan | null;
  /**
   * Minimal versioned historical weekly goal snapshots (`weekStartIso` -> `daysPerWeek`).
   * Preserves the training goal that applied to each recorded week so later
   * preference changes never retroactively rewrite historical adherence/streaks.
   */
  weeklyGoalSnapshots?: Record<string, number>;
  feedbackHistory: UserTrainingFeedback[];
  acceptedProgressionIds: string[];
  dismissedProgramIds: string[];
}

export interface RecommendationInput {
  profile: UserProfile | null;
  history: readonly WorkoutHistoryEntry[];
  programs: readonly WorkoutProgram[];
  feedbackHistory: readonly UserTrainingFeedback[];
  preferences: RecommendationPreferences;
  dismissedProgramIds: readonly string[];
  acceptedProgressionIds: readonly string[];
  existingPlan: WeeklyTrainingPlan | null;
  nowMs: number;
}

export interface RecommendationResult {
  generatedAtMs: number;
  todayRecommendation: RecommendedWorkout | null;
  rankedWorkouts: RecommendedWorkout[];
  alternatives: RecommendedWorkout[];
  isRestDayToday: boolean;
  restDayMessage: string | null;
  weeklyPlan: WeeklyTrainingPlan;
  recovery: RecoveryAssessment;
  progressions: ProgressionSuggestion[];
  formSignals: FormAwareSignal[];
  usedFallback: boolean;
  fallbackReason: string | null;
}
