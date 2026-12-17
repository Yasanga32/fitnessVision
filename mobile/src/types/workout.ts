/**
 * Strongly typed workout session, set, rest timer, summary, and local history
 * contracts (STEP 6.1.5).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for compatibility with
 * Node 22 `--experimental-strip-types`, TypeScript `tsc`, and Babel/Metro.
 *
 * NOTE: AI-counted repetitions represent completed configured movement cycles
 * only — never validated correct-form repetitions, calorie estimates, or
 * safety guarantees.
 */

import type {
  AnatomicalSide,
  ExerciseTrackingMode,
  ExerciseTypeId,
} from './exercise.ts';
import type { ExercisePerformanceSummary } from './performance.ts';

export const WORKOUT_SCHEMA_VERSION = 1 as const;

export const DEFAULT_WORKOUT_EXERCISE_TARGETS = {
  targetSets: 3,
  targetRepsPerSet: 10,
  targetHoldDurationSec: 30,
  restDurationSec: 60,
} as const;

export const WORKOUT_REP_DISCLAIMER =
  'AI-tracked movement cycles / hold durations (not form-validated technique).';

// ---------------------------------------------------------------------------
// 1. Status Enums (as const)
// ---------------------------------------------------------------------------

export const WorkoutSessionStatus = {
  IDLE: 'IDLE',
  READY: 'READY',
  ACTIVE_SET: 'ACTIVE_SET',
  RESTING: 'RESTING',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;

export type WorkoutSessionStatus =
  (typeof WorkoutSessionStatus)[keyof typeof WorkoutSessionStatus];

export const WorkoutSetStatus = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;

export type WorkoutSetStatus =
  (typeof WorkoutSetStatus)[keyof typeof WorkoutSetStatus];

export const RestTimerStatus = {
  IDLE: 'IDLE',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  SKIPPED: 'SKIPPED',
} as const;

export type RestTimerStatus =
  (typeof RestTimerStatus)[keyof typeof RestTimerStatus];

// ---------------------------------------------------------------------------
// 2. Exercise Configuration, Set & Exercise Records
// ---------------------------------------------------------------------------

export interface WorkoutExerciseConfiguration {
  exerciseId: ExerciseTypeId;
  displayName?: string;
  trackingMode?: ExerciseTrackingMode;
  targetSets?: number;
  targetRepsPerSet?: number;
  targetHoldDurationSec?: number;
  restDurationSec?: number;
  selectedSide?: AnatomicalSide | null;
}

export interface WorkoutSet {
  id: string;
  setNumber: number;
  exerciseInstanceId: string;
  exerciseId: ExerciseTypeId;
  /** Defaults to REPETITIONS when absent in older persisted v1 records. */
  trackingMode?: ExerciseTrackingMode;
  targetReps: number;
  /** AI-counted movement cycles recorded during this set (0 for HOLD_DURATION exercises). */
  actualReps: number;
  /** Target hold duration in seconds (HOLD_DURATION exercises only). */
  targetHoldDurationSec?: number;
  /** Cumulative eligible hold duration in seconds (HOLD_DURATION exercises only; never stored in actualReps). */
  actualHoldDurationSec?: number;
  selectedSide: AnatomicalSide | null;
  startedAtMs: number | null;
  completedAtMs: number | null;
  activeDurationMs: number;
  status: WorkoutSetStatus;
  trackingInterruptions: number;
  /** True when the user manually recorded completion without AI tracking. */
  isManualCompletion?: boolean;
  /** Manually recorded repetitions (kept strictly separate from AI-tracked actualReps). */
  manualReps?: number;
  /** Manually recorded hold duration in seconds (separate from AI-tracked actualHoldDurationSec). */
  manualHoldDurationSec?: number;
  repCountDisclaimer: string;
}

export interface WorkoutExercise {
  /** Unique per-workout instance ID allowing the same exercise to appear multiple times. */
  instanceId: string;
  exerciseId: ExerciseTypeId;
  displayName: string;
  trackingMode?: ExerciseTrackingMode;
  targetSets: number;
  targetRepsPerSet: number;
  targetHoldDurationSec?: number;
  selectedSide: AnatomicalSide | null;
  restDurationSec: number;
  skipped?: boolean;
  completedSets: WorkoutSet[];
}

// ---------------------------------------------------------------------------
// 3. Rest Timer & Duration Breakdown
// ---------------------------------------------------------------------------

export interface RestTimerState {
  status: RestTimerStatus;
  configuredDurationSec: number;
  remainingSec: number;
  elapsedMs: number;
  startedAtMs: number | null;
  deadlineMs: number | null;
  pausedAtMs: number | null;
  totalAddedSec: number;
}

/**
 * Explicit workout duration breakdown (milliseconds):
 * - `totalElapsedMs`: Net workout elapsed duration from `startedAtMs` to
 *   `finishedAtMs` (or current time), **excluding** `pausedDurationMs` and
 *   **including** active sets, rest intervals, and ready transitions.
 * - `activeSetDurationMs`: Cumulative time spent in `ACTIVE_SET` (excludes rest & pauses).
 * - `restDurationMs`: Cumulative time spent in `RESTING` (excludes pauses).
 * - `pausedDurationMs`: Cumulative time spent in `PAUSED`.
 */
export interface WorkoutDurationBreakdown {
  totalElapsedMs: number;
  activeSetDurationMs: number;
  restDurationMs: number;
  pausedDurationMs: number;
}

// ---------------------------------------------------------------------------
// 4. Workout Session, Summary & Local History
// ---------------------------------------------------------------------------

export type ResumableWorkoutStatus = 'READY' | 'ACTIVE_SET' | 'RESTING';

export interface WorkoutSession {
  schemaVersion: number;
  id: string;
  name: string;
  programId?: string | null;
  programName?: string | null;
  status: WorkoutSessionStatus;
  createdAtMs: number;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  activeExerciseIndex: number;
  activeSet: WorkoutSet | null;
  exercises: WorkoutExercise[];
  completedSets: WorkoutSet[];
  cancelledSets: WorkoutSet[];
  totalReps: number;
  /** Total cumulative hold duration (sec) across completed/active HOLD_DURATION sets. */
  totalHoldDurationSec?: number;
  durations: WorkoutDurationBreakdown;
  restTimer: RestTimerState;
  lastActiveStatusBeforePause: ResumableWorkoutStatus | null;
  pausedAtMs: number | null;
  activeSetSegmentStartedAtMs: number | null;
  activeRestSegmentStartedAtMs: number | null;
}

export interface WorkoutExerciseSummary {
  instanceId: string;
  exerciseId: ExerciseTypeId;
  displayName: string;
  trackingMode?: ExerciseTrackingMode;
  selectedSide: AnatomicalSide | null;
  targetSets: number;
  targetRepsPerSet: number;
  targetHoldDurationSec?: number;
  completedSetsCount: number;
  cancelledSetsCount: number;
  skipped?: boolean;
  totalReps: number;
  totalHoldDurationSec?: number;
  manualReps?: number;
  manualHoldDurationSec?: number;
  /** Optional compact performance analytics summary (no raw frames/landmarks). */
  performanceSummary?: ExercisePerformanceSummary | null;
  sets: WorkoutSet[];
}

export interface WorkoutSummary {
  schemaVersion: number;
  workoutId: string;
  name: string;
  programId?: string | null;
  programName?: string | null;
  status: 'COMPLETED' | 'CANCELLED';
  completionKind?: 'FULL' | 'PARTIAL';
  exercisesCompletedCount?: number;
  exercisesSkippedCount?: number;
  startedAtMs: number;
  finishedAtMs: number;
  totalElapsedMs: number;
  activeSetDurationMs: number;
  restDurationMs: number;
  pausedDurationMs: number;
  totalCompletedSets: number;
  totalCancelledSets: number;
  totalReps: number;
  totalHoldDurationSec?: number;
  totalManualReps?: number;
  totalManualHoldDurationSec?: number;
  exercises: WorkoutExerciseSummary[];
  repCountDisclaimer: string;
}

export interface WorkoutHistoryEntry {
  schemaVersion: number;
  id: string;
  summary: WorkoutSummary;
  savedAtMs: number;
}

// ---------------------------------------------------------------------------
// 5. Workout Session Events
// ---------------------------------------------------------------------------

export type WorkoutSessionEvent =
  | { type: 'WORKOUT_CREATED'; workoutId: string; timestampMs: number }
  | { type: 'WORKOUT_STARTED'; workoutId: string; timestampMs: number }
  | {
      type: 'SET_STARTED';
      workoutId: string;
      exerciseInstanceId: string;
      setId: string;
      setNumber: number;
      timestampMs: number;
    }
  | {
      type: 'REP_RECORDED';
      workoutId: string;
      setId: string;
      delta: number;
      actualReps: number;
      targetReps: number;
      targetReached: boolean;
      timestampMs: number;
    }
  | {
      type: 'SET_COMPLETED';
      workoutId: string;
      setId: string;
      actualReps: number;
      targetReps: number;
      timestampMs: number;
    }
  | {
      type: 'SET_CANCELLED';
      workoutId: string;
      setId: string;
      recordedReps: number;
      timestampMs: number;
    }
  | {
      type: 'REST_STARTED';
      workoutId: string;
      durationSec: number;
      timestampMs: number;
    }
  | { type: 'REST_COMPLETED'; workoutId: string; timestampMs: number }
  | { type: 'REST_SKIPPED'; workoutId: string; timestampMs: number }
  | {
      type: 'WORKOUT_PAUSED';
      workoutId: string;
      reason: 'user' | 'background';
      timestampMs: number;
    }
  | { type: 'WORKOUT_RESUMED'; workoutId: string; timestampMs: number }
  | {
      type: 'EXERCISE_CHANGED';
      workoutId: string;
      exerciseInstanceId: string;
      exerciseId: ExerciseTypeId;
      timestampMs: number;
    }
  | {
      type: 'WORKOUT_FINISHED';
      workoutId: string;
      totalReps: number;
      totalCompletedSets: number;
      timestampMs: number;
    }
  | { type: 'WORKOUT_CANCELLED'; workoutId: string; timestampMs: number };
