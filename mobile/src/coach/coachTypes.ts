/**
 * Strongly Typed Offline Contextual Fitness Coach Contracts (STEP 7.6).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * Clearly identifies the local provider as deterministic rule-based coaching
 * (NOT a generative LLM and NOT a medical professional or certified trainer).
 */

import type { ExerciseTypeId } from '../types/exercise.ts';
import type { UserProfile } from '../types/profile.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  RecommendationResult,
  UserTrainingFeedback,
} from '../recommendations/recommendationTypes.ts';
import type { ProgressAnalyticsSnapshot } from '../analytics/analyticsTypes.ts';

export const COACH_SCHEMA_VERSION = 1 as const;
export const COACH_STORAGE_KEY = 'fitnessVision.coachConversation.v1' as const;

export const CoachIntent = {
  TRAIN_TODAY: 'TRAIN_TODAY',
  WHY_RECOMMENDED: 'WHY_RECOMMENDED',
  PROGRESS_CHECK: 'PROGRESS_CHECK',
  PERSONAL_RECORDS: 'PERSONAL_RECORDS',
  REST_TODAY: 'REST_TODAY',
  TRAINING_FREQUENCY: 'TRAINING_FREQUENCY',
  IMPROVE_EXERCISE: 'IMPROVE_EXERCISE',
  PROGRESSION_ADVICE: 'PROGRESSION_ADVICE',
  EQUIPMENT_WORKOUTS: 'EQUIPMENT_WORKOUTS',
  CONSISTENCY_CHECK: 'CONSISTENCY_CHECK',
  WEEKLY_SUMMARY: 'WEEKLY_SUMMARY',
  POST_WORKOUT_ADVICE: 'POST_WORKOUT_ADVICE',
  CAMERA_TRACKING_HELP: 'CAMERA_TRACKING_HELP',
  SHOW_TRAINING_PLAN: 'SHOW_TRAINING_PLAN',
  AMBIGUOUS: 'AMBIGUOUS',
  UNSUPPORTED: 'UNSUPPORTED',
} as const;

export type CoachIntent = (typeof CoachIntent)[keyof typeof CoachIntent];

export const CoachSafetyStatus = {
  SAFE: 'SAFE',
  PAIN_GUIDANCE: 'PAIN_GUIDANCE',
  URGENT_MEDICAL_GUIDANCE: 'URGENT_MEDICAL_GUIDANCE',
  UNSAFE_TRAINING_BLOCKED: 'UNSAFE_TRAINING_BLOCKED',
  MEDICAL_BOUNDARY: 'MEDICAL_BOUNDARY',
} as const;

export type CoachSafetyStatus =
  (typeof CoachSafetyStatus)[keyof typeof CoachSafetyStatus];

export const CoachConfidence = {
  HIGH: 'HIGH',
  MODERATE: 'MODERATE',
  LOW: 'LOW',
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',
} as const;

export type CoachConfidence =
  (typeof CoachConfidence)[keyof typeof CoachConfidence];

export const CoachActionType = {
  OPEN_RECOMMENDED_WORKOUT: 'OPEN_RECOMMENDED_WORKOUT',
  OPEN_WORKOUT_DETAILS: 'OPEN_WORKOUT_DETAILS',
  OPEN_WEEKLY_PLAN: 'OPEN_WEEKLY_PLAN',
  OPEN_PROGRESS: 'OPEN_PROGRESS',
  OPEN_EXERCISE_GUIDANCE: 'OPEN_EXERCISE_GUIDANCE',
  OPEN_PROFILE_PREFERENCES: 'OPEN_PROFILE_PREFERENCES',
  REVIEW_PROGRESSION_SUGGESTION: 'REVIEW_PROGRESSION_SUGGESTION',
  REQUEST_ALTERNATIVE_WORKOUT: 'REQUEST_ALTERNATIVE_WORKOUT',
} as const;

export type CoachActionType =
  (typeof CoachActionType)[keyof typeof CoachActionType];

export interface CoachEvidence {
  source: string;
  label: string;
  value: string;
  unit?: string;
  timestampMs?: number;
}

export interface CoachAction {
  id: string;
  type: CoachActionType;
  label: string;
  programId?: string;
  exerciseId?: ExerciseTypeId;
  progressionId?: string;
}

export interface CoachResponse {
  id: string;
  intent: CoachIntent;
  providerKind: 'LOCAL_RULE_BASED' | 'CLOUD_LLM' | 'HYBRID';
  safetyStatus: CoachSafetyStatus;
  confidence: CoachConfidence;
  headline: string;
  message: string;
  observations: string[];
  evidence: CoachEvidence[];
  limitations: string[];
  actions: CoachAction[];
  suggestedFollowUps: string[];
  generatedAtMs: number;
}

export interface CoachMessage {
  id: string;
  role: 'USER' | 'COACH';
  text: string;
  createdAtMs: number;
  response?: CoachResponse;
}

export interface CoachConversation {
  id: string;
  messages: CoachMessage[];
  updatedAtMs: number;
}

export interface CoachContext {
  builtAtMs: number;
  accountScope: 'GUEST' | 'AUTHENTICATED';
  profile: UserProfile | null;
  recommendation: RecommendationResult;
  analytics: ProgressAnalyticsSnapshot;
  /** Bounded recent completed workouts (max 5). */
  recentWorkouts: WorkoutHistoryEntry[];
  /** Bounded recent user training feedback (max 5). */
  recentFeedback: UserTrainingFeedback[];
  missingDataNotes: string[];
}

export const LiveCuePriority = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
} as const;

export type LiveCuePriority =
  (typeof LiveCuePriority)[keyof typeof LiveCuePriority];

export interface LiveCoachingCue {
  id: string;
  code: string;
  text: string;
  priority: LiveCuePriority;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface DailyCoachingBrief {
  generatedAtMs: number;
  title: string;
  summary: string;
  isRestDay: boolean;
  recommendedProgramId: string | null;
  recommendedProgramName: string | null;
  suggestedIntensity: 'LIGHT' | 'MODERATE' | 'STANDARD' | 'REST';
  reasons: string[];
  recoveryNote: string;
  recentAchievement: string | null;
  nextAction: CoachAction | null;
}

export interface PostWorkoutCoachingSummary {
  workoutId: string;
  workoutName: string;
  completedExercisesCount: number;
  completedSetsCount: number;
  trackedReps: number;
  manualReps: number;
  trackedHoldSec: number;
  manualHoldSec: number;
  durationMs: number;
  isFirstWorkout: boolean;
  newPersonalRecords: string[];
  comparisonNote: string | null;
  trackingQualityNote: string;
  nextStepNote: string;
}

export interface WeeklyCoachingReport {
  generatedAtMs: number;
  weekStartIso: string;
  isPartialWeek: boolean;
  completedWorkouts: number;
  activeDays: number;
  totalDurationMs: number;
  totalReps: number;
  totalHoldSec: number;
  personalRecordsCount: number;
  adherencePercent: number | null;
  adherenceNote: string;
  trackingQualityNote: string;
  nextWeekFocus: string;
}

export interface CoachPreferences {
  liveCoachingEnabled: boolean;
}

export const DEFAULT_COACH_PREFERENCES: CoachPreferences = {
  liveCoachingEnabled: true,
};

export interface CoachStateEnvelope {
  schemaVersion: typeof COACH_SCHEMA_VERSION;
  updatedAtMs: number;
  preferences: CoachPreferences;
  conversation: CoachConversation;
}

/**
 * Clean provider contract supporting local deterministic coaching, cloud LLM
 * coaching, and hybrid coaching orchestration via dependency injection.
 */
export interface ICoachProvider {
  readonly providerName: string;
  readonly providerKind: 'LOCAL_RULE_BASED' | 'CLOUD_LLM' | 'HYBRID';
  readonly isOffline: boolean;
  respond(query: string, context: CoachContext): Promise<CoachResponse>;
}
