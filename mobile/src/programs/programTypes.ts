/**
 * Goal-Based Multi-Week Training Program Contracts (STEP 7.10.1).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * All prescriptions are provisional development templates pending qualified
 * review. Zero weight-loss promises, spot-reduction claims, or fabricated
 * calorie estimates.
 */

import type {
  ProgramDifficulty,
  ProgramEquipment,
  WorkoutProgram,
  WorkoutProgramExerciseItem,
} from '../types/program.ts';

export const PROGRAM_ENROLLMENT_SCHEMA_VERSION = 1 as const;
export const PROGRAM_STORAGE_KEY_BASE = 'fitnessVision.trainingPrograms.v1';

export const ProgramGoalCategory = {
  WEIGHT_MANAGEMENT_SUPPORT: 'WEIGHT_MANAGEMENT_SUPPORT',
  BUILD_MUSCLE: 'BUILD_MUSCLE',
  BEGINNER_FOUNDATION: 'BEGINNER_FOUNDATION',
  CORE_STRENGTH: 'CORE_STRENGTH',
  LEGS_AND_GLUTES: 'LEGS_AND_GLUTES',
  UPPER_BODY_STRENGTH: 'UPPER_BODY_STRENGTH',
  CARDIO_AND_ENDURANCE: 'CARDIO_AND_ENDURANCE',
  DUMBBELL_STRENGTH: 'DUMBBELL_STRENGTH',
} as const;

export type ProgramGoalCategory =
  (typeof ProgramGoalCategory)[keyof typeof ProgramGoalCategory];

export interface ProgramGoalCategoryMeta {
  readonly id: ProgramGoalCategory;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
}

export type ProgramDurationDays = 14 | 28;
export type ProgramDayType = 'WORKOUT' | 'REST';
export type ProgramEnrollmentStatus = 'ACTIVE' | 'COMPLETED' | 'PAUSED';

export interface ProgramDayDefinition {
  readonly dayNumber: number; // 1..14 or 1..28
  readonly dayType: ProgramDayType;
  readonly title: string;
  readonly focusNote: string;
  /** References an existing WorkoutProgram in INITIAL_WORKOUT_PROGRAMS (null on REST days). */
  readonly workoutProgramId: string | null;
  readonly restGuidance: string | null;
}

export interface MultiWeekTrainingProgram {
  readonly id: string;
  readonly name: string;
  readonly category: ProgramGoalCategory;
  readonly durationDays: ProgramDurationDays;
  readonly difficulty: ProgramDifficulty;
  readonly equipment: ProgramEquipment;
  readonly workoutsPerWeek: number;
  readonly estimatedMinutesPerSession: number;
  readonly description: string;
  readonly isProvisionalPrescription: true;
  readonly mediaPlaceholderLabel: string;
  readonly days: readonly ProgramDayDefinition[];
}

export interface ProgramEnrollment {
  readonly schemaVersion: number;
  readonly enrollmentId: string;
  readonly programId: string;
  readonly enrolledAtMs: number;
  /** Local YYYY-MM-DD start date of Day 1. */
  readonly startDateIso: string;
  readonly status: ProgramEnrollmentStatus;
  readonly completedDayNumbers: readonly number[];
  readonly completedWorkoutIdsByDay: Readonly<Record<number, string>>;
  /** Optional rescheduled local YYYY-MM-DD date overrides keyed by dayNumber. */
  readonly rescheduledDateOverrides: Readonly<Record<number, string>>;
  readonly updatedAtMs: number;
}

export interface ProgramProgressSummary {
  readonly totalWorkoutDays: number;
  readonly completedWorkoutDays: number;
  readonly totalRestDays: number;
  readonly completionPercent: number;
  readonly nextScheduledDay: ProgramDayDefinition | null;
  readonly nextScheduledDateIso: string | null;
  readonly isCompleted: boolean;
}

export interface WeeklyCalendarDayCell {
  readonly dateIso: string;
  readonly dayShortLabel: string;
  readonly dayOfMonth: number;
  readonly isToday: boolean;
  readonly programDayNumber: number | null;
  readonly dayType: ProgramDayType | 'UNSCHEDULED';
  readonly title: string;
  readonly focusNote: string;
  readonly workoutProgram: WorkoutProgram | null;
  readonly isCompleted: boolean;
  readonly isRecoveryRestricted: boolean;
  readonly restReason: string | null;
}

export interface DailyWorkoutPreview {
  readonly programId: string;
  readonly programName: string;
  readonly dayNumber: number | null;
  readonly dateIso: string;
  readonly title: string;
  readonly workoutProgram: WorkoutProgram;
  readonly estimatedDurationMin: number;
  readonly equipment: ProgramEquipment;
  readonly exercises: readonly WorkoutProgramExerciseItem[];
  readonly cameraViewsSummary: readonly string[];
  readonly isProvisional: true;
  readonly mediaPlaceholderNote: string;
}

export interface ProgramStorageEnvelope {
  readonly schemaVersion: number;
  readonly activeEnrollment: ProgramEnrollment | null;
  readonly pastEnrollments: readonly ProgramEnrollment[];
  readonly updatedAtMs: number;
}
