/**
 * Strongly Typed Advanced Progress Analytics Contracts (STEP 7.5).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * Strictly derived from locally persisted completed workout history, weekly
 * training plans, and optional user training feedback — zero fabricated
 * calories, body composition, or medical readiness scores.
 */

import type { ExerciseTrackingMode, ExerciseTypeId } from '../types/exercise.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  ExerciseHistoryTrendPoint,
  PeriodAnalyticsBucket,
  WorkoutStreakSummary,
} from '../analysis/workoutHistoryAnalytics.ts';

export const AnalyticsDateRangePreset = {
  LAST_7_DAYS: 'LAST_7_DAYS',
  LAST_30_DAYS: 'LAST_30_DAYS',
  LAST_90_DAYS: 'LAST_90_DAYS',
  ALL_TIME: 'ALL_TIME',
  CUSTOM: 'CUSTOM',
} as const;

export type AnalyticsDateRangePreset =
  (typeof AnalyticsDateRangePreset)[keyof typeof AnalyticsDateRangePreset];

export interface AnalyticsDateRange {
  preset: AnalyticsDateRangePreset;
  startMs: number | null;
  endMs: number;
  label: string;
}

export interface AnalyticsDataAvailability {
  hasWorkouts: boolean;
  hasPlanHistory: boolean;
  hasResistanceData: boolean;
  hasTrackingQualityData: boolean;
}

export interface FrequentExerciseStat {
  exerciseId: ExerciseTypeId;
  displayName: string;
  sessionsCount: number;
  completedSetsCount: number;
}

export interface ProgressSummary {
  dateRange: AnalyticsDateRange;
  completedWorkouts: number;
  totalTrainingDurationMs: number;
  averageWorkoutDurationMs: number;
  totalCompletedSets: number;
  totalRepetitions: number;
  totalManualRepetitions: number;
  totalTimedHoldSec: number;
  totalManualHoldSec: number;
  activeTrainingDays: number;
  weeklyTrainingFrequency: number;
  mostFrequentExercises: FrequentExerciseStat[];
  dataAvailability: AnalyticsDataAvailability;
}

export interface ExerciseResistancePoint {
  workoutId: string;
  finishedAtMs: number;
  dayKey: string;
  weightKg: number;
  reps: number;
  volumeKg: number;
}

export interface ExercisePerformanceTrend {
  exerciseId: ExerciseTypeId;
  displayName: string;
  trackingMode: ExerciseTrackingMode;
  totalCompletedSessions: number;
  totalCompletedSets: number;
  /** Strictly for REPETITIONS exercises (0 for HOLD_DURATION). */
  totalRepetitions: number;
  bestRepsPerSet: number | null;
  averageRepsPerSet: number | null;
  /** Strictly for HOLD_DURATION exercises (0 / null for REPETITIONS). */
  totalHoldDurationSec: number;
  bestHoldDurationSec: number | null;
  /** User-entered resistance progression & volume (only when valid resistance exists). */
  resistanceHistory: ExerciseResistancePoint[];
  hasIncompleteResistanceData: boolean;
  averageMeasurementAvailabilityRatio: number | null;
  lowConfidenceSessionsCount: number;
  totalIncompleteCycles: number;
  trendPoints: ExerciseHistoryTrendPoint[];
}

export const PersonalRecordType = {
  MAX_REPS_SET: 'MAX_REPS_SET',
  MAX_REPS_WORKOUT: 'MAX_REPS_WORKOUT',
  LONGEST_HOLD_SEC: 'LONGEST_HOLD_SEC',
  MAX_WEIGHT_KG: 'MAX_WEIGHT_KG',
  MAX_VOLUME_KG: 'MAX_VOLUME_KG',
} as const;

export type PersonalRecordType =
  (typeof PersonalRecordType)[keyof typeof PersonalRecordType];

export interface PersonalRecord {
  id: string;
  exerciseId: ExerciseTypeId;
  displayName: string;
  recordType: PersonalRecordType;
  value: number;
  unit: 'reps' | 'sec' | 'kg' | 'kg·reps';
  workoutId: string;
  achievedAtMs: number;
  previousValue: number | null;
  previousAchievedAtMs: number | null;
}

export interface ActivityCalendarDay {
  dayKey: string; // YYYY-MM-DD local
  year: number;
  month: number; // 0..11
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  workoutsCount: number;
  workouts: WorkoutHistoryEntry[];
  isPlannedRestDay: boolean;
  isMissedPlannedWorkout: boolean;
}

export interface ActivityCalendarMonth {
  year: number;
  month: number; // 0..11
  label: string;
  days: ActivityCalendarDay[];
}

export interface TrainingConsistencySummary {
  activeTrainingDays: number;
  workoutsPerWeekAverage: number;
  weeklyBuckets: PeriodAnalyticsBucket[];
  /** Consecutive calendar-day streak (does NOT penalize planned rest days in plan adherence). */
  dailyStreaks: WorkoutStreakSummary;
  targetDaysPerWeek: number;
  currentWeekWorkouts: number;
  currentWeekGoalMet: boolean;
  weeksMeetingGoalCount: number;
  totalTrackedWeeks: number;
  /** Number of historical weeks without a recorded goal snapshot (marked unverified). */
  unverifiedHistoricalWeeksCount?: number;
  /** Consecutive weeks meeting their applicable weekly goal (reusable for STEP 7.7 gamification). */
  weeklyGoalStreakWeeks: number;
}

export interface PlanAdherenceSummary {
  hasHistoricalPlan: boolean;
  weekStartIso: string | null;
  plannedElapsedSessions: number;
  completedPlannedSessions: number;
  substitutedCompletedSessions: number;
  missedSessions: number;
  upcomingSessions: number;
  restDays: number;
  /** Null when no historical plan exists or 0 elapsed sessions; never fabricated. */
  adherencePercent: number | null;
  substitutionPolicyNote: string;
  insufficientDataReason: string | null;
}

export interface TrackingQualitySummary {
  trackedExerciseSessions: number;
  averageAvailabilityRatio: number | null;
  lowConfidenceSessionsCount: number;
  reliableIncompleteCyclesCount: number;
  limitationNote: string;
}

export const InsightCategory = {
  VOLUME_FREQUENCY: 'VOLUME_FREQUENCY',
  EXERCISE_TREND: 'EXERCISE_TREND',
  PERSONAL_RECORD: 'PERSONAL_RECORD',
  WEEKLY_GOAL: 'WEEKLY_GOAL',
  TRACKING_QUALITY: 'TRACKING_QUALITY',
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',
} as const;

export type InsightCategory =
  (typeof InsightCategory)[keyof typeof InsightCategory];

export interface PerformanceInsight {
  id: string;
  category: InsightCategory;
  title: string;
  detail: string;
  direction: 'POSITIVE' | 'NEUTRAL' | 'ATTENTION';
  comparablePeriodLabel: string;
  isSufficientData: boolean;
}

export interface ProgressAnalyticsSnapshot {
  computedAtMs: number;
  summary: ProgressSummary;
  exerciseTrends: ExercisePerformanceTrend[];
  personalRecords: PersonalRecord[];
  consistency: TrainingConsistencySummary;
  planAdherence: PlanAdherenceSummary;
  trackingQuality: TrackingQualitySummary;
  insights: PerformanceInsight[];
  filteredWorkouts: WorkoutHistoryEntry[];
}
