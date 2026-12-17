/**
 * Framework-independent Workout Session Manager (STEP 6.1.5).
 *
 * Manages the full workout lifecycle (IDLE → READY → ACTIVE_SET → RESTING →
 * PAUSED → COMPLETED / CANCELLED), multi-exercise and multi-set progression,
 * strictly deduplicated AI repetition ingestion, deadline-based rest timing,
 * timestamp-based duration tracking, and unfinished-workout recovery.
 *
 * Completely independent of React, VisionCamera, and movement-stage state
 * machines so it can be deterministically tested in Node 22.
 */

import { defaultExerciseRegistry } from '../exercises/registry.ts';
import type { ExerciseRegistry } from '../exercises/registry.ts';
import { RepetitionPerformanceAnalyzer } from '../analysis/repetitionPerformanceAnalyzer.ts';
import type { ExercisePerformanceSummary } from '../types/performance.ts';
import {
  ExerciseTrackingMode,
  type AnatomicalSide,
  type ExerciseFrameOutput,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import {
  DEFAULT_WORKOUT_EXERCISE_TARGETS,
  RestTimerStatus,
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSessionStatus,
  WorkoutSetStatus,
} from '../types/workout.ts';
import type {
  ResumableWorkoutStatus,
  WorkoutDurationBreakdown,
  WorkoutExercise,
  WorkoutExerciseConfiguration,
  WorkoutExerciseSummary,
  WorkoutSession,
  WorkoutSessionEvent,
  WorkoutSet,
  WorkoutSummary,
} from '../types/workout.ts';
import { RestTimer, createIdleRestTimerState } from './restTimer.ts';
import type { RestTimerClock } from './restTimer.ts';

export type WorkoutIdGenerator = (prefix: string) => string;

export interface WorkoutSessionManagerOptions {
  clock?: RestTimerClock;
  idGenerator?: WorkoutIdGenerator;
  registry?: ExerciseRegistry;
}

export interface CreateWorkoutOptions {
  name?: string;
  programId?: string | null;
  programName?: string | null;
  exercises?: WorkoutExerciseConfiguration[];
}

export interface WorkoutActionResult {
  ok: boolean;
  reason?: string;
  session: WorkoutSession | null;
  event?: WorkoutSessionEvent;
  summary?: WorkoutSummary;
}

export interface IngestTrackerOutputOptions {
  isStale?: boolean;
  /** When explicitly false, blocks ingestion (e.g., during setup, countdown, or recovery). */
  isReadinessConfirmed?: boolean;
  /** Raw un-debounced camera readiness state; if supplied and not READY, blocks ingestion. */
  readinessRawState?: string;
}

export interface IngestTrackerResult {
  accepted: boolean;
  reason?: string;
  deltaReps: number;
  deltaHoldSec?: number;
  targetReached: boolean;
  session: WorkoutSession | null;
  event?: WorkoutSessionEvent;
}

function defaultIdGeneratorFactory(clock: RestTimerClock): WorkoutIdGenerator {
  let seq = 0;
  return (prefix: string) => {
    seq += 1;
    return `${prefix}_${clock()}_${seq}`;
  };
}

function clampPositiveInt(value: number | undefined, fallback: number, min = 1): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return rounded < min ? min : rounded;
}

function clampNonNegativeInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return rounded < 0 ? 0 : rounded;
}

function cloneSet(set: WorkoutSet): WorkoutSet {
  return { ...set };
}

function cloneExercise(exercise: WorkoutExercise): WorkoutExercise {
  return {
    ...exercise,
    completedSets: exercise.completedSets.map(cloneSet),
  };
}

export function cloneWorkoutSession(session: WorkoutSession): WorkoutSession {
  return {
    ...session,
    activeSet: session.activeSet ? cloneSet(session.activeSet) : null,
    exercises: session.exercises.map(cloneExercise),
    completedSets: session.completedSets.map(cloneSet),
    cancelledSets: session.cancelledSets.map(cloneSet),
    durations: { ...session.durations },
    restTimer: { ...session.restTimer },
  };
}

export class WorkoutSessionManager {
  private readonly clock: RestTimerClock;
  private readonly generateId: WorkoutIdGenerator;
  private readonly registry: ExerciseRegistry;
  private readonly restTimer: RestTimer;

  private session: WorkoutSession | null = null;
  private cachedSummary: WorkoutSummary | null = null;

  // Repetition / hold-duration deduplication binding for the active set
  private expectedTrackerGeneration: number | null = null;
  private lastObservedTrackerReps = 0;
  private lastObservedHoldDurationSec = 0;
  private lastTrackingReliable = true;
  // Live per-exercise-instance performance analyzers (STEP 6.3.6)
  private readonly exerciseAnalyzers = new Map<
    string,
    RepetitionPerformanceAnalyzer
  >();

  constructor(options: WorkoutSessionManagerOptions = {}) {
    this.clock = options.clock ?? (() => Date.now());
    this.generateId = options.idGenerator ?? defaultIdGeneratorFactory(this.clock);
    this.registry = options.registry ?? defaultExerciseRegistry;
    this.restTimer = new RestTimer({ clock: this.clock });
  }

  public getSession(): WorkoutSession | null {
    return this.session ? cloneWorkoutSession(this.session) : null;
  }

  public getActiveExercise(): WorkoutExercise | null {
    if (!this.session || this.session.exercises.length === 0) {
      return null;
    }
    const exercise = this.session.exercises[this.session.activeExerciseIndex];
    return exercise ? cloneExercise(exercise) : null;
  }

  public getExpectedTrackerGeneration(): number | null {
    return this.expectedTrackerGeneration;
  }

  public getCachedSummary(): WorkoutSummary | null {
    return this.cachedSummary ? { ...this.cachedSummary } : null;
  }

  /**
   * Computes live timestamp-based durations at `nowMs` without mutating state
   * or double-counting across foreground transitions.
   */
  public getLiveDurations(nowMs: number = this.clock()): WorkoutDurationBreakdown {
    if (!this.session) {
      return {
        totalElapsedMs: 0,
        activeSetDurationMs: 0,
        restDurationMs: 0,
        pausedDurationMs: 0,
      };
    }

    const s = this.session;
    const isTerminal =
      s.status === WorkoutSessionStatus.COMPLETED ||
      s.status === WorkoutSessionStatus.CANCELLED;
    const refNow = isTerminal && s.finishedAtMs !== null ? s.finishedAtMs : nowMs;

    let activeSetDurationMs = s.durations.activeSetDurationMs;
    if (
      s.status === WorkoutSessionStatus.ACTIVE_SET &&
      s.activeSetSegmentStartedAtMs !== null
    ) {
      activeSetDurationMs += Math.max(0, refNow - s.activeSetSegmentStartedAtMs);
    }

    let restDurationMs = s.durations.restDurationMs;
    if (
      s.status === WorkoutSessionStatus.RESTING &&
      s.activeRestSegmentStartedAtMs !== null
    ) {
      restDurationMs += Math.max(0, refNow - s.activeRestSegmentStartedAtMs);
    }

    let pausedDurationMs = s.durations.pausedDurationMs;
    if (s.status === WorkoutSessionStatus.PAUSED && s.pausedAtMs !== null) {
      pausedDurationMs += Math.max(0, refNow - s.pausedAtMs);
    }

    let totalElapsedMs = s.durations.totalElapsedMs;
    if (s.startedAtMs !== null && !isTerminal) {
      const wallElapsedMs = Math.max(0, refNow - s.startedAtMs);
      totalElapsedMs = Math.max(0, wallElapsedMs - pausedDurationMs);
    }

    return {
      totalElapsedMs,
      activeSetDurationMs,
      restDurationMs,
      pausedDurationMs,
    };
  }

  // -------------------------------------------------------------------------
  // Workout Setup & Configuration
  // -------------------------------------------------------------------------

  public createWorkout(options: CreateWorkoutOptions = {}): WorkoutActionResult {
    if (
      this.session &&
      this.session.status !== WorkoutSessionStatus.COMPLETED &&
      this.session.status !== WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: 'An unfinished workout is already active. Finish or discard it first.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    const workoutId = this.generateId('workout');
    const name =
      options.name && options.name.trim().length > 0
        ? options.name.trim()
        : 'Workout Session';

    const exercises: WorkoutExercise[] = [];
    if (options.exercises) {
      for (const cfg of options.exercises) {
        const built = this.buildWorkoutExercise(cfg);
        if (!built.ok || !built.exercise) {
          return {
            ok: false,
            reason: built.reason ?? `Unsupported exercise: ${cfg.exerciseId}`,
            session: this.getSession(),
          };
        }
        exercises.push(built.exercise);
      }
    }

    this.restTimer.reset(0);
    this.cachedSummary = null;
    this.exerciseAnalyzers.clear();
    this.clearTrackerBinding();

    this.session = {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      id: workoutId,
      name,
      programId: options.programId ?? null,
      programName: options.programName ?? null,
      status: WorkoutSessionStatus.IDLE,
      createdAtMs: now,
      startedAtMs: null,
      finishedAtMs: null,
      activeExerciseIndex: 0,
      activeSet: null,
      exercises,
      completedSets: [],
      cancelledSets: [],
      totalReps: 0,
      totalHoldDurationSec: 0,
      durations: {
        totalElapsedMs: 0,
        activeSetDurationMs: 0,
        restDurationMs: 0,
        pausedDurationMs: 0,
      },
      restTimer: this.restTimer.getState(),
      lastActiveStatusBeforePause: null,
      pausedAtMs: null,
      activeSetSegmentStartedAtMs: null,
      activeRestSegmentStartedAtMs: null,
    };

    const event: WorkoutSessionEvent = {
      type: 'WORKOUT_CREATED',
      workoutId,
      timestampMs: now,
    };

    return { ok: true, session: this.getSession(), event };
  }

  public addExercise(config: WorkoutExerciseConfiguration): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (
      this.session.status === WorkoutSessionStatus.ACTIVE_SET ||
      this.session.status === WorkoutSessionStatus.COMPLETED ||
      this.session.status === WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: `Cannot add an exercise while workout status is ${this.session.status}.`,
        session: this.getSession(),
      };
    }

    const built = this.buildWorkoutExercise(config);
    if (!built.ok || !built.exercise) {
      return {
        ok: false,
        reason: built.reason ?? 'Invalid exercise configuration.',
        session: this.getSession(),
      };
    }

    this.session.exercises.push(built.exercise);
    return { ok: true, session: this.getSession() };
  }

  public removeExercise(instanceId: string): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (
      this.session.status === WorkoutSessionStatus.COMPLETED ||
      this.session.status === WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: 'Cannot modify a finished or cancelled workout.',
        session: this.getSession(),
      };
    }

    const idx = this.session.exercises.findIndex((ex) => ex.instanceId === instanceId);
    if (idx === -1) {
      return {
        ok: false,
        reason: `Exercise instance '${instanceId}' not found.`,
        session: this.getSession(),
      };
    }

    const target = this.session.exercises[idx];
    if (target.completedSets.length > 0) {
      return {
        ok: false,
        reason: 'Cannot remove an exercise that already has completed sets.',
        session: this.getSession(),
      };
    }
    if (
      this.session.activeSet !== null &&
      this.session.activeSet.exerciseInstanceId === instanceId
    ) {
      return {
        ok: false,
        reason: 'Cannot remove an exercise while its set is active.',
        session: this.getSession(),
      };
    }

    this.session.exercises.splice(idx, 1);
    if (this.session.exercises.length === 0) {
      this.session.activeExerciseIndex = 0;
    } else if (this.session.activeExerciseIndex >= this.session.exercises.length) {
      this.session.activeExerciseIndex = this.session.exercises.length - 1;
    } else if (idx < this.session.activeExerciseIndex) {
      this.session.activeExerciseIndex -= 1;
    }

    return { ok: true, session: this.getSession() };
  }

  public updateExerciseConfig(
    instanceId: string,
    patch: Partial<
      Pick<
        WorkoutExerciseConfiguration,
        'targetSets' | 'targetRepsPerSet' | 'restDurationSec' | 'selectedSide'
      >
    >,
  ): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (
      this.session.status === WorkoutSessionStatus.COMPLETED ||
      this.session.status === WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: 'Cannot modify a finished or cancelled workout.',
        session: this.getSession(),
      };
    }

    const exercise = this.session.exercises.find((ex) => ex.instanceId === instanceId);
    if (!exercise) {
      return {
        ok: false,
        reason: `Exercise instance '${instanceId}' not found.`,
        session: this.getSession(),
      };
    }

    // Prevent mixing anatomical sides mid-set
    if (
      patch.selectedSide !== undefined &&
      patch.selectedSide !== exercise.selectedSide &&
      this.session.status === WorkoutSessionStatus.ACTIVE_SET &&
      this.session.activeSet?.exerciseInstanceId === instanceId
    ) {
      return {
        ok: false,
        reason:
          'Complete or cancel the active set before changing anatomical side.',
        session: this.getSession(),
      };
    }

    if (patch.targetSets !== undefined) {
      exercise.targetSets = clampPositiveInt(
        patch.targetSets,
        exercise.targetSets,
        1,
      );
    }
    if (patch.targetRepsPerSet !== undefined) {
      exercise.targetRepsPerSet = clampPositiveInt(
        patch.targetRepsPerSet,
        exercise.targetRepsPerSet,
        1,
      );
    }
    if (patch.restDurationSec !== undefined) {
      exercise.restDurationSec = clampNonNegativeInt(
        patch.restDurationSec,
        exercise.restDurationSec,
      );
    }
    if (patch.selectedSide !== undefined) {
      const def = this.registry.get(exercise.exerciseId);
      const supportedSides = def?.armConfiguration?.supportedArms ?? [];
      if (supportedSides.length > 0) {
        if (
          patch.selectedSide !== null &&
          !supportedSides.includes(patch.selectedSide)
        ) {
          return {
            ok: false,
            reason: `Side '${patch.selectedSide}' is not supported for ${exercise.displayName}.`,
            session: this.getSession(),
          };
        }
        exercise.selectedSide = patch.selectedSide;
      } else {
        exercise.selectedSide = null;
      }
    }

    return { ok: true, session: this.getSession() };
  }

  // -------------------------------------------------------------------------
  // Lifecycle Transitions
  // -------------------------------------------------------------------------

  public startWorkout(): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (this.session.status !== WorkoutSessionStatus.IDLE) {
      return {
        ok: false,
        reason: `Cannot start workout from status ${this.session.status}.`,
        session: this.getSession(),
      };
    }
    if (this.session.exercises.length === 0) {
      return {
        ok: false,
        reason: 'Add at least one exercise before starting the workout.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    this.session.status = WorkoutSessionStatus.READY;
    this.session.startedAtMs = now;
    this.session.activeExerciseIndex = 0;

    const event: WorkoutSessionEvent = {
      type: 'WORKOUT_STARTED',
      workoutId: this.session.id,
      timestampMs: now,
    };
    return { ok: true, session: this.getSession(), event };
  }

  public startSet(trackerGeneration: number): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (this.session.status !== WorkoutSessionStatus.READY) {
      return {
        ok: false,
        reason: `Cannot start a set while workout status is ${this.session.status}.`,
        session: this.getSession(),
      };
    }
    if (!Number.isInteger(trackerGeneration) || trackerGeneration < 0) {
      return {
        ok: false,
        reason: 'A valid non-negative trackerGeneration is required to start a set.',
        session: this.getSession(),
      };
    }

    const activeExercise = this.session.exercises[this.session.activeExerciseIndex];
    if (!activeExercise) {
      return {
        ok: false,
        reason: 'No active exercise selected.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    const setNumber = activeExercise.completedSets.length + 1;
    const setId = this.generateId('set');

    const isHoldMode =
      activeExercise.trackingMode === ExerciseTrackingMode.HOLD_DURATION;
    const newSet: WorkoutSet = {
      id: setId,
      setNumber,
      exerciseInstanceId: activeExercise.instanceId,
      exerciseId: activeExercise.exerciseId,
      trackingMode: activeExercise.trackingMode ?? ExerciseTrackingMode.REPETITIONS,
      targetReps: isHoldMode ? 0 : activeExercise.targetRepsPerSet,
      actualReps: 0,
      targetHoldDurationSec: isHoldMode
        ? (activeExercise.targetHoldDurationSec ??
          DEFAULT_WORKOUT_EXERCISE_TARGETS.targetHoldDurationSec)
        : 0,
      actualHoldDurationSec: 0,
      selectedSide: activeExercise.selectedSide,
      startedAtMs: now,
      completedAtMs: null,
      activeDurationMs: 0,
      status: WorkoutSetStatus.ACTIVE,
      trackingInterruptions: 0,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
    };

    this.session.activeSet = newSet;
    this.session.status = WorkoutSessionStatus.ACTIVE_SET;
    this.session.activeSetSegmentStartedAtMs = now;
    this.restTimer.reset(activeExercise.restDurationSec);
    this.session.restTimer = this.restTimer.getState();

    // Bind deduplication to this exact tracker generation starting at 0
    this.expectedTrackerGeneration = trackerGeneration;
    this.lastObservedTrackerReps = 0;
    this.lastObservedHoldDurationSec = 0;
    this.lastTrackingReliable = true;

    const event: WorkoutSessionEvent = {
      type: 'SET_STARTED',
      workoutId: this.session.id,
      exerciseInstanceId: activeExercise.instanceId,
      setId,
      setNumber,
      timestampMs: now,
    };
    return { ok: true, session: this.getSession(), event };
  }

  /**
   * Ingests a frame output from ExerciseTrackerManager during an active set.
   *
   * Strictly deduplicated:
   * - Rejects when status !== ACTIVE_SET, output is stale, exerciseId mismatches,
   *   tracker is UNSUPPORTED, or trackerGeneration mismatches the bound set.
   * - Uses cumulative delta (`output.repetition.reps - lastObservedTrackerReps`)
   *   rather than `repJustCompleted` alone so duplicate React renders never
   *   double-count a repetition.
   * - Re-baselines cleanly if tracker reps decrease (e.g., manual counter reset)
   *   without creating artificial reps or erasing recorded set reps.
   * - Never auto-completes the set when targetReps is reached.
   */
  public ingestTrackerOutput(
    output: ExerciseFrameOutput<any, any> | null,
    trackerGeneration: number,
    options: IngestTrackerOutputOptions = {},
  ): IngestTrackerResult {
    if (!this.session || this.session.status !== WorkoutSessionStatus.ACTIVE_SET) {
      return {
        accepted: false,
        reason: 'Workout is not in ACTIVE_SET state.',
        deltaReps: 0,
        targetReached: false,
        session: this.getSession(),
      };
    }

    const activeSet = this.session.activeSet;
    const activeExercise = this.session.exercises[this.session.activeExerciseIndex];
    if (!activeSet || !activeExercise) {
      return {
        accepted: false,
        reason: 'No active set or active exercise.',
        deltaReps: 0,
        targetReached: false,
        session: this.getSession(),
      };
    }

    if (
      options.isStale ||
      options.isReadinessConfirmed === false ||
      (options.readinessRawState !== undefined &&
        options.readinessRawState !== 'READY')
    ) {
      return {
        accepted: false,
        reason: options.isStale
          ? 'Ignored stale tracker output.'
          : 'Ignored tracker output while camera readiness is not confirmed.',
        deltaReps: 0,
        deltaHoldSec: 0,
        targetReached: false,
        session: this.getSession(),
      };
    }

    if (!output) {
      return {
        accepted: false,
        reason: 'No tracker output provided.',
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    if (output.lifecycleStatus === 'UNSUPPORTED') {
      return {
        accepted: false,
        reason: 'Ignored UNSUPPORTED tracker output.',
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    if (output.exerciseId !== activeExercise.exerciseId) {
      return {
        accepted: false,
        reason: `Exercise mismatch: expected ${activeExercise.exerciseId}, got ${output.exerciseId}.`,
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    if (
      this.expectedTrackerGeneration === null ||
      trackerGeneration !== this.expectedTrackerGeneration
    ) {
      return {
        accepted: false,
        reason: `Tracker generation mismatch: expected ${String(this.expectedTrackerGeneration)}, got ${trackerGeneration}.`,
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    // Track reliability interruptions without dropping recorded reps
    const currentlyReliable = output.reliability.isReliableForStaging;
    if (this.lastTrackingReliable && !currentlyReliable) {
      activeSet.trackingInterruptions += 1;
    }
    this.lastTrackingReliable = currentlyReliable;

    // Live observational performance analysis (STEP 6.3.6 — strictly read-only)
    let analyzer = this.exerciseAnalyzers.get(activeExercise.instanceId);
    if (!analyzer) {
      analyzer = new RepetitionPerformanceAnalyzer();
      this.exerciseAnalyzers.set(activeExercise.instanceId, analyzer);
    }
    analyzer.ingest(output, {
      expectedExerciseId: activeExercise.exerciseId,
      expectedTrackerGeneration: trackerGeneration,
      outputTrackerGeneration: trackerGeneration,
    });

    // Handle HOLD_DURATION exercises without ever treating seconds as repetitions
    const isHoldMode =
      activeSet.trackingMode === ExerciseTrackingMode.HOLD_DURATION ||
      output.repetition.trackingMode === ExerciseTrackingMode.HOLD_DURATION;
    if (isHoldMode) {
      const rawHold = output.repetition.holdDurationSec ?? 0;
      if (!Number.isFinite(rawHold) || rawHold < 0) {
        return {
          accepted: false,
          reason: 'Ignored non-finite or negative hold duration.',
          deltaReps: 0,
          targetReached:
            (activeSet.actualHoldDurationSec ?? 0) >=
            (activeSet.targetHoldDurationSec ?? 0),
          session: this.getSession(),
        };
      }
      const deltaHold = rawHold - this.lastObservedHoldDurationSec;
      if (deltaHold < 0) {
        this.lastObservedHoldDurationSec = rawHold;
        return {
          accepted: true,
          reason: 'Re-baselined after hold timer reset.',
          deltaReps: 0,
          targetReached:
            (activeSet.actualHoldDurationSec ?? 0) >=
            (activeSet.targetHoldDurationSec ?? 0),
          session: this.getSession(),
        };
      }
      if (deltaHold > 0) {
        this.lastObservedHoldDurationSec = rawHold;
        activeSet.actualHoldDurationSec =
          Math.round(((activeSet.actualHoldDurationSec ?? 0) + deltaHold) * 1000) /
          1000;
        this.session.totalHoldDurationSec =
          Math.round(
            ((this.session.totalHoldDurationSec ?? 0) + deltaHold) * 1000,
          ) / 1000;
      }
      const targetSec = activeSet.targetHoldDurationSec ?? 0;
      return {
        accepted: true,
        deltaReps: 0,
        deltaHoldSec: deltaHold > 0 ? deltaHold : 0,
        targetReached:
          targetSec > 0 && (activeSet.actualHoldDurationSec ?? 0) >= targetSec,
        session: this.getSession(),
      };
    }

    const rawReps = output.repetition.reps;
    if (!Number.isFinite(rawReps) || rawReps < 0) {
      return {
        accepted: false,
        reason: 'Ignored non-finite or negative tracker rep count.',
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    const observedReps = Math.floor(rawReps);
    const delta = observedReps - this.lastObservedTrackerReps;

    if (delta < 0) {
      // Tracker was reset externally; re-baseline without creating artificial reps
      // or erasing already recorded set repetitions.
      this.lastObservedTrackerReps = observedReps;
      return {
        accepted: true,
        reason: 'Re-baselined after tracker counter decrease.',
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    if (delta === 0) {
      return {
        accepted: true,
        deltaReps: 0,
        targetReached: activeSet.actualReps >= activeSet.targetReps,
        session: this.getSession(),
      };
    }

    // Positive delta: record new completed movement cycle(s)
    this.lastObservedTrackerReps = observedReps;
    activeSet.actualReps += delta;
    this.session.totalReps += delta;

    const targetReached = activeSet.actualReps >= activeSet.targetReps;
    const now = this.clock();
    const event: WorkoutSessionEvent = {
      type: 'REP_RECORDED',
      workoutId: this.session.id,
      setId: activeSet.id,
      delta,
      actualReps: activeSet.actualReps,
      targetReps: activeSet.targetReps,
      targetReached,
      timestampMs: now,
    };

    return {
      accepted: true,
      deltaReps: delta,
      targetReached,
      session: this.getSession(),
      event,
    };
  }

  public completeSet(options?: { startRest?: boolean }): WorkoutActionResult {
    if (!this.session || this.session.status !== WorkoutSessionStatus.ACTIVE_SET) {
      return {
        ok: false,
        reason: 'No active set to complete.',
        session: this.getSession(),
      };
    }

    const activeSet = this.session.activeSet;
    const activeExercise = this.session.exercises[this.session.activeExerciseIndex];
    if (!activeSet || !activeExercise) {
      return {
        ok: false,
        reason: 'Active set state is inconsistent.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    this.closeActiveSetSegment(now);

    const completedSet: WorkoutSet = {
      ...activeSet,
      status: WorkoutSetStatus.COMPLETED,
      completedAtMs: now,
    };

    activeExercise.completedSets.push(completedSet);
    this.session.completedSets.push(completedSet);
    this.session.activeSet = null;
    this.clearTrackerBinding();

    const shouldStartRest =
      options?.startRest !== false && activeExercise.restDurationSec > 0;

    if (shouldStartRest) {
      const restResult = this.restTimer.start(activeExercise.restDurationSec);
      this.session.restTimer = restResult.state;
      if (restResult.completedJustNow) {
        this.session.status = WorkoutSessionStatus.READY;
        this.session.activeRestSegmentStartedAtMs = null;
      } else {
        this.session.status = WorkoutSessionStatus.RESTING;
        this.session.activeRestSegmentStartedAtMs = now;
      }
    } else {
      this.restTimer.reset(activeExercise.restDurationSec);
      this.session.restTimer = this.restTimer.getState();
      this.session.status = WorkoutSessionStatus.READY;
    }

    const event: WorkoutSessionEvent = {
      type: 'SET_COMPLETED',
      workoutId: this.session.id,
      setId: completedSet.id,
      actualReps: completedSet.actualReps,
      targetReps: completedSet.targetReps,
      timestampMs: now,
    };

    return { ok: true, session: this.getSession(), event };
  }

  public cancelActiveSet(): WorkoutActionResult {
    if (!this.session || this.session.status !== WorkoutSessionStatus.ACTIVE_SET) {
      return {
        ok: false,
        reason: 'No active set to cancel.',
        session: this.getSession(),
      };
    }

    const activeSet = this.session.activeSet;
    if (!activeSet) {
      return {
        ok: false,
        reason: 'No active set to cancel.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    this.closeActiveSetSegment(now);

    // Exclude cancelled set reps from completed-set totalReps while preserving
    // the recorded reps on the cancelledSet audit record.
    this.session.totalReps = Math.max(0, this.session.totalReps - activeSet.actualReps);

    const cancelledSet: WorkoutSet = {
      ...activeSet,
      status: WorkoutSetStatus.CANCELLED,
      completedAtMs: now,
    };

    this.session.cancelledSets.push(cancelledSet);
    this.session.activeSet = null;
    this.session.status = WorkoutSessionStatus.READY;
    this.clearTrackerBinding();

    const event: WorkoutSessionEvent = {
      type: 'SET_CANCELLED',
      workoutId: this.session.id,
      setId: cancelledSet.id,
      recordedReps: cancelledSet.actualReps,
      timestampMs: now,
    };

    return { ok: true, session: this.getSession(), event };
  }

  // -------------------------------------------------------------------------
  // Rest Controls
  // -------------------------------------------------------------------------

  public startRest(durationSec?: number): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (this.session.status !== WorkoutSessionStatus.READY) {
      return {
        ok: false,
        reason: `Cannot start rest from status ${this.session.status}.`,
        session: this.getSession(),
      };
    }

    const activeExercise = this.session.exercises[this.session.activeExerciseIndex];
    const resolvedDuration = clampNonNegativeInt(
      durationSec,
      activeExercise?.restDurationSec ?? DEFAULT_WORKOUT_EXERCISE_TARGETS.restDurationSec,
    );

    const now = this.clock();
    const result = this.restTimer.start(resolvedDuration);
    this.session.restTimer = result.state;

    if (result.completedJustNow) {
      this.session.status = WorkoutSessionStatus.READY;
      this.session.activeRestSegmentStartedAtMs = null;
      return {
        ok: true,
        session: this.getSession(),
        event: {
          type: 'REST_COMPLETED',
          workoutId: this.session.id,
          timestampMs: now,
        },
      };
    }

    this.session.status = WorkoutSessionStatus.RESTING;
    this.session.activeRestSegmentStartedAtMs = now;
    return {
      ok: true,
      session: this.getSession(),
      event: {
        type: 'REST_STARTED',
        workoutId: this.session.id,
        durationSec: resolvedDuration,
        timestampMs: now,
      },
    };
  }

  public skipRest(): WorkoutActionResult {
    if (!this.session || this.session.status !== WorkoutSessionStatus.RESTING) {
      return {
        ok: false,
        reason: 'Workout is not currently resting.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    this.closeRestSegment(now);
    this.session.restTimer = this.restTimer.skip();
    this.session.status = WorkoutSessionStatus.READY;

    return {
      ok: true,
      session: this.getSession(),
      event: {
        type: 'REST_SKIPPED',
        workoutId: this.session.id,
        timestampMs: now,
      },
    };
  }

  public addRestTime(deltaSec: number): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    const canAdd =
      this.session.status === WorkoutSessionStatus.RESTING ||
      (this.session.status === WorkoutSessionStatus.PAUSED &&
        this.session.lastActiveStatusBeforePause === WorkoutSessionStatus.RESTING);
    if (!canAdd) {
      return {
        ok: false,
        reason: 'Rest time can only be added during rest.',
        session: this.getSession(),
      };
    }

    this.session.restTimer = this.restTimer.addTime(deltaSec);
    return { ok: true, session: this.getSession() };
  }

  public tickRest(): WorkoutActionResult {
    if (!this.session || this.session.status !== WorkoutSessionStatus.RESTING) {
      return { ok: true, session: this.getSession() };
    }

    const result = this.restTimer.tick();
    this.session.restTimer = result.state;

    if (result.completedJustNow) {
      const now = this.clock();
      this.closeRestSegment(now);
      this.session.status = WorkoutSessionStatus.READY;
      return {
        ok: true,
        session: this.getSession(),
        event: {
          type: 'REST_COMPLETED',
          workoutId: this.session.id,
          timestampMs: now,
        },
      };
    }

    return { ok: true, session: this.getSession() };
  }

  // -------------------------------------------------------------------------
  // Pause / Resume & App Lifecycle
  // -------------------------------------------------------------------------

  public pauseWorkout(reason: 'user' | 'background' = 'user'): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (
      this.session.status !== WorkoutSessionStatus.READY &&
      this.session.status !== WorkoutSessionStatus.ACTIVE_SET &&
      this.session.status !== WorkoutSessionStatus.RESTING
    ) {
      return {
        ok: false,
        reason: `Cannot pause workout from status ${this.session.status}.`,
        session: this.getSession(),
      };
    }

    const now = this.clock();
    const priorStatus: ResumableWorkoutStatus = this.session.status;

    if (priorStatus === WorkoutSessionStatus.ACTIVE_SET) {
      this.closeActiveSetSegment(now);
      if (reason === 'background' && this.session.activeSet) {
        this.session.activeSet.trackingInterruptions += 1;
      }
      // Require explicit resume with a fresh tracker generation before accepting new reps
      this.clearTrackerBinding();
    } else if (priorStatus === WorkoutSessionStatus.RESTING) {
      this.closeRestSegment(now);
      this.session.restTimer = this.restTimer.pause();
    }

    this.session.lastActiveStatusBeforePause = priorStatus;
    this.session.pausedAtMs = now;
    this.session.status = WorkoutSessionStatus.PAUSED;

    return {
      ok: true,
      session: this.getSession(),
      event: {
        type: 'WORKOUT_PAUSED',
        workoutId: this.session.id,
        reason,
        timestampMs: now,
      },
    };
  }

  /**
   * Handles app backgrounding according to the documented policy:
   * - During ACTIVE_SET: pauses the workout (`reason: 'background'`), clears
   *   tracker binding so hidden camera frames cannot advance the set, and
   *   preserves all recorded repetitions.
   * - During RESTING: rest timer continues running against its absolute deadline.
   */
  public handleAppBackground(): WorkoutActionResult {
    if (!this.session) {
      return { ok: true, session: null };
    }
    if (this.session.status === WorkoutSessionStatus.ACTIVE_SET) {
      return this.pauseWorkout('background');
    }
    return { ok: true, session: this.getSession() };
  }

  /**
   * Handles app foregrounding: reconciles any active rest deadline without
   * double-counting elapsed time. Interrupted active sets remain PAUSED
   * until the user explicitly calls `resumeWorkout(freshTrackerGeneration)`.
   */
  public handleAppForeground(): WorkoutActionResult {
    if (!this.session) {
      return { ok: true, session: null };
    }
    if (this.session.status === WorkoutSessionStatus.RESTING) {
      return this.tickRest();
    }
    return { ok: true, session: this.getSession() };
  }

  public resumeWorkout(newTrackerGeneration?: number): WorkoutActionResult {
    if (!this.session || this.session.status !== WorkoutSessionStatus.PAUSED) {
      return {
        ok: false,
        reason: 'Workout is not paused.',
        session: this.getSession(),
      };
    }

    const targetStatus =
      this.session.lastActiveStatusBeforePause ?? WorkoutSessionStatus.READY;

    if (targetStatus === WorkoutSessionStatus.ACTIVE_SET) {
      if (
        newTrackerGeneration === undefined ||
        !Number.isInteger(newTrackerGeneration) ||
        newTrackerGeneration < 0
      ) {
        return {
          ok: false,
          reason:
            'Resuming an active set requires a fresh non-negative trackerGeneration.',
          session: this.getSession(),
        };
      }
    }

    const now = this.clock();
    this.closePausedSegment(now);
    this.session.lastActiveStatusBeforePause = null;

    if (targetStatus === WorkoutSessionStatus.ACTIVE_SET) {
      this.session.status = WorkoutSessionStatus.ACTIVE_SET;
      this.session.activeSetSegmentStartedAtMs = now;
      // Bind to the freshly reset tracker starting at 0 so pre-pause / pre-restart
      // repetitions or hold duration are never double-counted.
      this.expectedTrackerGeneration = newTrackerGeneration!;
      this.lastObservedTrackerReps = 0;
      this.lastObservedHoldDurationSec = 0;
      this.lastTrackingReliable = true;
    } else if (targetStatus === WorkoutSessionStatus.RESTING) {
      const resumedRest = this.restTimer.resume();
      this.session.restTimer = resumedRest;
      if (resumedRest.status === RestTimerStatus.RUNNING) {
        this.session.status = WorkoutSessionStatus.RESTING;
        this.session.activeRestSegmentStartedAtMs = now;
      } else {
        this.session.status = WorkoutSessionStatus.READY;
        this.session.activeRestSegmentStartedAtMs = null;
      }
    } else {
      this.session.status = WorkoutSessionStatus.READY;
    }

    return {
      ok: true,
      session: this.getSession(),
      event: {
        type: 'WORKOUT_RESUMED',
        workoutId: this.session.id,
        timestampMs: now,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Exercise Navigation within Workout
  // -------------------------------------------------------------------------

  public selectWorkoutExercise(indexOrInstanceId: number | string): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (
      this.session.status === WorkoutSessionStatus.ACTIVE_SET ||
      (this.session.status === WorkoutSessionStatus.PAUSED &&
        this.session.lastActiveStatusBeforePause === WorkoutSessionStatus.ACTIVE_SET)
    ) {
      return {
        ok: false,
        reason: 'Complete or cancel the active set before switching exercises.',
        session: this.getSession(),
      };
    }
    if (
      this.session.status === WorkoutSessionStatus.COMPLETED ||
      this.session.status === WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: 'Cannot switch exercises in a finished or cancelled workout.',
        session: this.getSession(),
      };
    }

    const nextIndex =
      typeof indexOrInstanceId === 'number'
        ? indexOrInstanceId
        : this.session.exercises.findIndex((ex) => ex.instanceId === indexOrInstanceId);

    if (nextIndex < 0 || nextIndex >= this.session.exercises.length) {
      return {
        ok: false,
        reason: 'Target workout exercise does not exist.',
        session: this.getSession(),
      };
    }

    if (nextIndex === this.session.activeExerciseIndex) {
      return { ok: true, session: this.getSession() };
    }

    const now = this.clock();
    if (this.session.status === WorkoutSessionStatus.RESTING) {
      this.closeRestSegment(now);
      this.session.restTimer = this.restTimer.skip();
      this.session.status = WorkoutSessionStatus.READY;
    }

    this.session.activeExerciseIndex = nextIndex;
    const nextExercise = this.session.exercises[nextIndex];

    return {
      ok: true,
      session: this.getSession(),
      event: {
        type: 'EXERCISE_CHANGED',
        workoutId: this.session.id,
        exerciseInstanceId: nextExercise.instanceId,
        exerciseId: nextExercise.exerciseId,
        timestampMs: now,
      },
    };
  }

  public moveToNextExercise(): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (this.session.activeExerciseIndex + 1 >= this.session.exercises.length) {
      return {
        ok: false,
        reason: 'Already on the last exercise in this workout.',
        session: this.getSession(),
      };
    }
    return this.selectWorkoutExercise(this.session.activeExerciseIndex + 1);
  }

  // -------------------------------------------------------------------------
  // Finish, Discard & Crash Recovery
  // -------------------------------------------------------------------------

  public finishWorkout(): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (this.session.status === WorkoutSessionStatus.CANCELLED) {
      return {
        ok: false,
        reason: 'Cannot finish a cancelled workout.',
        session: this.getSession(),
      };
    }
    // Idempotent finish: return cached summary without duplicating records
    if (
      this.session.status === WorkoutSessionStatus.COMPLETED &&
      this.cachedSummary !== null
    ) {
      return {
        ok: true,
        session: this.getSession(),
        summary: { ...this.cachedSummary },
      };
    }

    const now = this.clock();

    // Finalize any open segment
    if (this.session.status === WorkoutSessionStatus.ACTIVE_SET) {
      this.closeActiveSetSegment(now);
    } else if (this.session.status === WorkoutSessionStatus.RESTING) {
      this.closeRestSegment(now);
      this.session.restTimer = this.restTimer.skip();
    } else if (this.session.status === WorkoutSessionStatus.PAUSED) {
      this.closePausedSegment(now);
    }

    // Preserve any recorded reps on an in-progress set rather than silently discarding them
    if (this.session.activeSet) {
      const activeSet = this.session.activeSet;
      const exercise = this.session.exercises.find(
        (ex) => ex.instanceId === activeSet.exerciseInstanceId,
      );
      if (
        (activeSet.actualReps > 0 || (activeSet.actualHoldDurationSec ?? 0) > 0) &&
        exercise
      ) {
        const finalizedSet: WorkoutSet = {
          ...activeSet,
          status: WorkoutSetStatus.COMPLETED,
          completedAtMs: now,
        };
        exercise.completedSets.push(finalizedSet);
        this.session.completedSets.push(finalizedSet);
      } else {
        const cancelledSet: WorkoutSet = {
          ...activeSet,
          status: WorkoutSetStatus.CANCELLED,
          completedAtMs: now,
        };
        this.session.cancelledSets.push(cancelledSet);
      }
      this.session.activeSet = null;
    }

    this.clearTrackerBinding();
    this.session.lastActiveStatusBeforePause = null;
    this.session.startedAtMs = this.session.startedAtMs ?? now;
    this.session.finishedAtMs = now;
    this.session.status = WorkoutSessionStatus.COMPLETED;

    const wallElapsedMs = Math.max(0, now - this.session.startedAtMs);
    this.session.durations.totalElapsedMs = Math.max(
      0,
      wallElapsedMs - this.session.durations.pausedDurationMs,
    );

    const summary = this.buildSummary(this.session);
    this.cachedSummary = summary;

    const event: WorkoutSessionEvent = {
      type: 'WORKOUT_FINISHED',
      workoutId: this.session.id,
      totalReps: summary.totalReps,
      totalCompletedSets: summary.totalCompletedSets,
      timestampMs: now,
    };

    return {
      ok: true,
      session: this.getSession(),
      summary: { ...summary },
      event,
    };
  }

  public discardWorkout(): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (this.session.status === WorkoutSessionStatus.COMPLETED) {
      return {
        ok: false,
        reason: 'Cannot discard an already completed workout.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    if (this.session.status === WorkoutSessionStatus.ACTIVE_SET) {
      this.closeActiveSetSegment(now);
    } else if (this.session.status === WorkoutSessionStatus.RESTING) {
      this.closeRestSegment(now);
      this.session.restTimer = this.restTimer.skip();
    } else if (this.session.status === WorkoutSessionStatus.PAUSED) {
      this.closePausedSegment(now);
    }

    if (this.session.activeSet) {
      this.session.cancelledSets.push({
        ...this.session.activeSet,
        status: WorkoutSetStatus.CANCELLED,
        completedAtMs: now,
      });
      this.session.activeSet = null;
    }

    this.clearTrackerBinding();
    this.session.status = WorkoutSessionStatus.CANCELLED;
    this.session.finishedAtMs = now;
    this.session.lastActiveStatusBeforePause = null;

    const workoutId = this.session.id;
    const resultSession = this.getSession();

    return {
      ok: true,
      session: resultSession,
      event: {
        type: 'WORKOUT_CANCELLED',
        workoutId,
        timestampMs: now,
      },
    };
  }

  /**
   * Clears a finished or cancelled workout so the app returns cleanly to
   * free-tracking mode.
   */
  public clearClosedWorkout(): void {
    if (
      !this.session ||
      this.session.status === WorkoutSessionStatus.COMPLETED ||
      this.session.status === WorkoutSessionStatus.CANCELLED
    ) {
      this.session = null;
      this.cachedSummary = null;
      this.clearTrackerBinding();
      this.restTimer.reset(0);
    }
  }

  /**
   * Restores a persisted unfinished workout snapshot after app restart.
   * - An interrupted ACTIVE_SET is restored as PAUSED so the user must
   *   explicitly resume with a fresh exercise tracker (no double-counting).
   * - A RESTING session reconciles its rest deadline against the current clock
   *   and transitions to READY if rest already elapsed while closed.
   */
  public restoreFromSnapshot(snapshot: WorkoutSession): WorkoutActionResult {
    if (
      snapshot.status === WorkoutSessionStatus.COMPLETED ||
      snapshot.status === WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: 'Cannot recover a workout that is already completed or cancelled.',
        session: this.getSession(),
      };
    }

    const now = this.clock();
    const restored = cloneWorkoutSession(snapshot);
    this.cachedSummary = null;
    this.clearTrackerBinding();

    if (restored.status === WorkoutSessionStatus.ACTIVE_SET) {
      // Interrupted active set becomes PAUSED until user explicitly resumes
      if (restored.activeSet) {
        restored.activeSet.trackingInterruptions += 1;
      }
      restored.status = WorkoutSessionStatus.PAUSED;
      restored.lastActiveStatusBeforePause = WorkoutSessionStatus.ACTIVE_SET;
      restored.pausedAtMs = now;
      restored.activeSetSegmentStartedAtMs = null;
      this.restTimer.reset(0);
      restored.restTimer = this.restTimer.getState();
    } else if (restored.status === WorkoutSessionStatus.RESTING) {
      const timerResult = this.restTimer.restoreFromSnapshot(restored.restTimer);
      restored.restTimer = timerResult.state;
      if (
        timerResult.completedJustNow ||
        timerResult.state.status !== RestTimerStatus.RUNNING
      ) {
        if (restored.activeRestSegmentStartedAtMs !== null) {
          const plannedMs =
            (timerResult.state.configuredDurationSec + timerResult.state.totalAddedSec) *
            1000;
          restored.durations.restDurationMs += Math.min(
            Math.max(0, now - restored.activeRestSegmentStartedAtMs),
            Math.max(plannedMs, 0),
          );
          restored.activeRestSegmentStartedAtMs = null;
        }
        restored.status = WorkoutSessionStatus.READY;
      } else {
        // Still resting — anchor rest segment without double-counting
        restored.activeRestSegmentStartedAtMs =
          restored.activeRestSegmentStartedAtMs ?? now;
      }
    } else if (restored.status === WorkoutSessionStatus.PAUSED) {
      const timerResult = this.restTimer.restoreFromSnapshot(restored.restTimer);
      restored.restTimer = timerResult.state;
      restored.pausedAtMs = restored.pausedAtMs ?? now;
    } else {
      this.restTimer.reset(0);
      restored.restTimer = this.restTimer.getState();
    }

    if (
      restored.activeExerciseIndex < 0 ||
      restored.activeExerciseIndex >= restored.exercises.length
    ) {
      restored.activeExerciseIndex = 0;
    }

    this.session = restored;
    return { ok: true, session: this.getSession() };
  }

  // -------------------------------------------------------------------------
  // Internal Helpers
  // -------------------------------------------------------------------------

  private buildWorkoutExercise(config: WorkoutExerciseConfiguration): {
    ok: boolean;
    reason?: string;
    exercise?: WorkoutExercise;
  } {
    const def = this.registry.get(config.exerciseId);
    if (!def || !def.isImplemented) {
      return {
        ok: false,
        reason: `Exercise '${config.exerciseId}' is not available in the registry.`,
      };
    }

    let selectedSide: AnatomicalSide | null = null;
    const supportedSides = def.armConfiguration?.supportedArms ?? [];
    if (supportedSides.length > 0) {
      const requested =
        config.selectedSide ?? def.armConfiguration?.defaultArm ?? supportedSides[0];
      if (!supportedSides.includes(requested)) {
        return {
          ok: false,
          reason: `Side '${requested}' is not supported for ${def.displayName}.`,
        };
      }
      selectedSide = requested;
    }

    const resolvedTrackingMode =
      config.trackingMode ?? def.trackingMode ?? ExerciseTrackingMode.REPETITIONS;
    return {
      ok: true,
      exercise: {
        instanceId: this.generateId('wex'),
        exerciseId: def.id as ExerciseTypeId,
        displayName:
          config.displayName && config.displayName.trim().length > 0
            ? config.displayName.trim()
            : def.displayName,
        trackingMode: resolvedTrackingMode,
        targetSets: clampPositiveInt(
          config.targetSets,
          DEFAULT_WORKOUT_EXERCISE_TARGETS.targetSets,
          1,
        ),
        targetRepsPerSet:
          resolvedTrackingMode === ExerciseTrackingMode.HOLD_DURATION
            ? 0
            : clampPositiveInt(
                config.targetRepsPerSet,
                DEFAULT_WORKOUT_EXERCISE_TARGETS.targetRepsPerSet,
                1,
              ),
        targetHoldDurationSec:
          resolvedTrackingMode === ExerciseTrackingMode.HOLD_DURATION
            ? clampPositiveInt(
                config.targetHoldDurationSec,
                DEFAULT_WORKOUT_EXERCISE_TARGETS.targetHoldDurationSec,
                5,
              )
            : 0,
        selectedSide,
        restDurationSec: clampNonNegativeInt(
          config.restDurationSec,
          DEFAULT_WORKOUT_EXERCISE_TARGETS.restDurationSec,
        ),
        completedSets: [],
      },
    };
  }

  private closeActiveSetSegment(nowMs: number): void {
    if (!this.session || this.session.activeSetSegmentStartedAtMs === null) {
      return;
    }
    const delta = Math.max(0, nowMs - this.session.activeSetSegmentStartedAtMs);
    this.session.durations.activeSetDurationMs += delta;
    if (this.session.activeSet) {
      this.session.activeSet.activeDurationMs += delta;
    }
    this.session.activeSetSegmentStartedAtMs = null;
  }

  private closeRestSegment(nowMs: number): void {
    if (!this.session || this.session.activeRestSegmentStartedAtMs === null) {
      return;
    }
    const delta = Math.max(0, nowMs - this.session.activeRestSegmentStartedAtMs);
    this.session.durations.restDurationMs += delta;
    this.session.activeRestSegmentStartedAtMs = null;
  }

  private closePausedSegment(nowMs: number): void {
    if (!this.session || this.session.pausedAtMs === null) {
      return;
    }
    const delta = Math.max(0, nowMs - this.session.pausedAtMs);
    this.session.durations.pausedDurationMs += delta;
    this.session.pausedAtMs = null;
  }

  private clearTrackerBinding(): void {
    if (this.session) {
      const activeEx = this.session.exercises[this.session.activeExerciseIndex];
      if (activeEx) {
        this.exerciseAnalyzers.get(activeEx.instanceId)?.abortActiveCycle();
      }
    }
    this.expectedTrackerGeneration = null;
    this.lastObservedTrackerReps = 0;
    this.lastObservedHoldDurationSec = 0;
    this.lastTrackingReliable = true;
  }

  /**
   * Manually record a completed set when AI tracking is unavailable, keeping
   * manually recorded counts strictly separate from AI-tracked `actualReps`
   * and `actualHoldDurationSec`.
   */
  public completeSetManually(manualValues: {
    manualReps?: number;
    manualHoldDurationSec?: number;
    startRest?: boolean;
  } = {}): WorkoutActionResult {
    if (!this.session || !this.session.activeSet) {
      return {
        ok: false,
        reason: 'No active set to complete manually.',
        session: this.getSession(),
      };
    }
    const activeExercise = this.session.exercises[this.session.activeExerciseIndex];
    if (!activeExercise) {
      return { ok: false, reason: 'No active exercise.', session: this.getSession() };
    }
    const isHold =
      activeExercise.trackingMode === ExerciseTrackingMode.HOLD_DURATION;
    this.session.activeSet.isManualCompletion = true;
    this.session.activeSet.manualReps = isHold
      ? 0
      : clampNonNegativeInt(
          manualValues.manualReps,
          activeExercise.targetRepsPerSet,
        );
    this.session.activeSet.manualHoldDurationSec = isHold
      ? clampNonNegativeInt(
          manualValues.manualHoldDurationSec,
          activeExercise.targetHoldDurationSec ?? 30,
        )
      : 0;
    return this.completeSet({ startRest: manualValues.startRest ?? true });
  }

  /**
   * Skip the current exercise (only when not in ACTIVE_SET) and advance to the
   * next scheduled exercise if available.
   */
  public skipCurrentExercise(): WorkoutActionResult {
    if (!this.session) {
      return { ok: false, reason: 'No workout session exists.', session: null };
    }
    if (
      this.session.status === WorkoutSessionStatus.ACTIVE_SET ||
      this.session.status === WorkoutSessionStatus.COMPLETED ||
      this.session.status === WorkoutSessionStatus.CANCELLED
    ) {
      return {
        ok: false,
        reason: `Cannot skip exercise while workout status is ${this.session.status}.`,
        session: this.getSession(),
      };
    }
    const current = this.session.exercises[this.session.activeExerciseIndex];
    if (!current) {
      return { ok: false, reason: 'No active exercise to skip.', session: this.getSession() };
    }
    const now = this.clock();
    if (this.session.status === WorkoutSessionStatus.RESTING) {
      this.closeRestSegment(now);
      this.restTimer.skip();
      this.session.restTimer = this.restTimer.getState();
      this.session.status = WorkoutSessionStatus.READY;
    }
    current.skipped = true;
    if (this.session.activeExerciseIndex + 1 < this.session.exercises.length) {
      this.session.activeExerciseIndex += 1;
    }
    return { ok: true, session: this.getSession() };
  }

  private buildSummary(session: WorkoutSession): WorkoutSummary {
    const exerciseSummaries: WorkoutExerciseSummary[] = session.exercises.map((ex) => {
      const completedForExercise = ex.completedSets.map(cloneSet);
      const cancelledForExercise = session.cancelledSets
        .filter((s) => s.exerciseInstanceId === ex.instanceId)
        .map(cloneSet);
      const repsForExercise = completedForExercise.reduce(
        (sum, s) => sum + s.actualReps,
        0,
      );
      const holdSecForExercise =
        Math.round(
          completedForExercise.reduce(
            (sum, s) => sum + (s.actualHoldDurationSec ?? 0),
            0,
          ) * 1000,
        ) / 1000;
      const manualRepsForExercise = completedForExercise.reduce(
        (sum, s) => sum + (s.manualReps ?? 0),
        0,
      );
      const manualHoldForExercise =
        Math.round(
          completedForExercise.reduce(
            (sum, s) => sum + (s.manualHoldDurationSec ?? 0),
            0,
          ) * 1000,
        ) / 1000;
      const analyzer = this.exerciseAnalyzers.get(ex.instanceId);
      let performanceSummary: ExercisePerformanceSummary | null = null;
      if (analyzer) {
        const mode = ex.trackingMode ?? ExerciseTrackingMode.REPETITIONS;
        const rawSummary = analyzer.getSummary(ex.exerciseId, mode);
        if (rawSummary.holdSummary) {
          rawSummary.holdSummary.targetHoldDurationSec =
            ex.targetHoldDurationSec ?? 0;
          rawSummary.holdSummary.manualHoldDurationSec = manualHoldForExercise;
          rawSummary.holdSummary.totalHoldDurationSec = Math.max(
            rawSummary.holdSummary.totalHoldDurationSec,
            holdSecForExercise,
          );
        }
        performanceSummary = rawSummary;
      }
      return {
        instanceId: ex.instanceId,
        exerciseId: ex.exerciseId,
        displayName: ex.displayName,
        trackingMode: ex.trackingMode ?? ExerciseTrackingMode.REPETITIONS,
        selectedSide: ex.selectedSide,
        targetSets: ex.targetSets,
        targetRepsPerSet: ex.targetRepsPerSet,
        targetHoldDurationSec: ex.targetHoldDurationSec ?? 0,
        completedSetsCount: completedForExercise.length,
        cancelledSetsCount: cancelledForExercise.length,
        skipped: Boolean(ex.skipped),
        totalReps: repsForExercise,
        totalHoldDurationSec: holdSecForExercise,
        manualReps: manualRepsForExercise,
        manualHoldDurationSec: manualHoldForExercise,
        performanceSummary,
        sets: [...completedForExercise, ...cancelledForExercise],
      };
    });

    const totalReps = session.completedSets.reduce((sum, s) => sum + s.actualReps, 0);
    const totalHoldDurationSec =
      Math.round(
        session.completedSets.reduce(
          (sum, s) => sum + (s.actualHoldDurationSec ?? 0),
          0,
        ) * 1000,
      ) / 1000;
    const totalManualReps = session.completedSets.reduce(
      (sum, s) => sum + (s.manualReps ?? 0),
      0,
    );
    const totalManualHoldDurationSec =
      Math.round(
        session.completedSets.reduce(
          (sum, s) => sum + (s.manualHoldDurationSec ?? 0),
          0,
        ) * 1000,
      ) / 1000;
    const exercisesSkippedCount = exerciseSummaries.filter((e) => e.skipped).length;
    const exercisesCompletedCount = exerciseSummaries.filter(
      (e) => !e.skipped && e.completedSetsCount > 0,
    ).length;
    const isFull =
      session.status !== WorkoutSessionStatus.CANCELLED &&
      exercisesSkippedCount === 0 &&
      exerciseSummaries.length > 0 &&
      exercisesCompletedCount === exerciseSummaries.length;

    return {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      workoutId: session.id,
      name: session.name,
      programId: session.programId ?? null,
      programName: session.programName ?? null,
      status:
        session.status === WorkoutSessionStatus.CANCELLED ? 'CANCELLED' : 'COMPLETED',
      completionKind: isFull ? 'FULL' : 'PARTIAL',
      exercisesCompletedCount,
      exercisesSkippedCount,
      startedAtMs: session.startedAtMs ?? session.createdAtMs,
      finishedAtMs: session.finishedAtMs ?? this.clock(),
      totalElapsedMs: session.durations.totalElapsedMs,
      activeSetDurationMs: session.durations.activeSetDurationMs,
      restDurationMs: session.durations.restDurationMs,
      pausedDurationMs: session.durations.pausedDurationMs,
      totalCompletedSets: session.completedSets.length,
      totalCancelledSets: session.cancelledSets.length,
      totalReps,
      totalHoldDurationSec,
      totalManualReps,
      totalManualHoldDurationSec,
      exercises: exerciseSummaries,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
    };
  }
}
