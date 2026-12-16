/**
 * Deterministic Automated Test Suite for STEP 6.1.5:
 * Workout Session Management, Sets, Rest Timers, and Local Workout History.
 *
 * Covers:
 * 1. Workout lifecycle state machine (IDLE → READY → ACTIVE_SET → RESTING → PAUSED → COMPLETED/CANCELLED).
 * 2. Multi-exercise workouts, duplicate exercises without ID collision, and safe removal rules.
 * 3. AI repetition ingestion & deduplication (duplicate renders, stale output, wrong exercise,
 *    wrong trackerGeneration, counter reset, camera switch / tracking loss, pause/rest rejection,
 *    target reached without auto-completion, below/at/above target completion).
 * 4. Anatomical side enforcement (prevent mid-set side change; allow between sets).
 * 5. Deadline-based RestTimer (start, tick, pause/resume, skip, addTime, delayed tick,
 *    backward clock-jump protection, app background/foreground, at-most-once completion).
 * 6. Workout duration breakdown (total excluding pauses, active, rest, paused; no double-counting).
 * 7. Local WorkoutRepository (save/load, idempotent save, reverse-chronological sort, delete,
 *    corrupt JSON, unsupported schema version, storage read/write failures, serialized async writes,
 *    corrupt recovery snapshot never destroying valid history).
 * 8. Unfinished workout crash recovery (interrupted ACTIVE_SET restored as PAUSED, no double-counting
 *    on resume with fresh trackerGeneration, expired RESTING reconciled to READY).
 * 9. Squat telemetry isolation during workout exercise switches & live ExerciseTrackerManager integration.
 */

import { ExerciseTrackerManager } from '../src/exercises/exerciseManager.ts';
import {
  AnatomicalSide,
  ExerciseId,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
  type ExerciseFrameOutput,
} from '../src/types/exercise.ts';
import {
  RestTimerStatus,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSessionStatus,
  WorkoutSetStatus,
} from '../src/types/workout.ts';
import { RestTimer } from '../src/workouts/restTimer.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import {
  InMemoryKeyValueStorage,
  createDefaultWorkoutStorage,
  registerPersistentWorkoutStorage,
  type KeyValueStorage,
} from '../src/workouts/workoutStorage.ts';
import {
  createAsyncStorageWorkoutAdapter,
  type AsyncStorageLike,
} from '../src/workouts/asyncStorageAdapter.ts';
import {
  UNFINISHED_WORKOUT_STORAGE_KEY,
  WORKOUT_HISTORY_STORAGE_KEY,
  WorkoutRepository,
} from '../src/workouts/workoutRepository.ts';
import {
  formatDurationMs,
  formatSecondsClock,
} from '../src/workouts/workoutFormatting.ts';
import { prepareTelemetryForExerciseSwitch } from '../src/utils/exerciseDashboardPresentation.ts';
import { TorsoObservationRecorder } from '../src/utils/torsoValidation.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual === expected) {
    passed += 1;
  } else {
    failed += 1;
    console.error(
      `FAIL: ${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`,
    );
  }
}

function createFakeClock(initialMs = 1_700_000_000_000) {
  let now = initialMs;
  return {
    now: () => now,
    advance: (deltaMs: number) => {
      now += deltaMs;
    },
    set: (nextMs: number) => {
      now = nextMs;
    },
  };
}

function makeFakeOutput(params: {
  exerciseId: string;
  reps: number;
  repJustCompleted?: boolean;
  isReliable?: boolean;
  lifecycleStatus?: TrackerLifecycleStatus;
}): ExerciseFrameOutput<any, any> {
  return {
    exerciseId: params.exerciseId as any,
    lifecycleStatus: params.lifecycleStatus ?? TrackerLifecycleStatus.ACTIVE,
    stage: {
      stage: 'STANDING',
      previousStage: null,
      stageChanged: false,
      source: 'both',
    },
    repetition: {
      reps: params.reps,
      isInProgress: false,
      isReady: true,
      repJustCompleted: params.repJustCompleted ?? false,
    },
    reliability: {
      level:
        params.isReliable === false
          ? TrackingReliabilityLevel.UNRELIABLE
          : TrackingReliabilityLevel.RELIABLE,
      isReliableForStaging: params.isReliable !== false,
      isTrackingLost: params.isReliable === false,
      cameraView: 'SIDE',
      isSupportedView: true,
      activeSide: 'both',
      reasons: [],
    },
    measurements: {},
    measurementAvailability: {},
    feedback: [],
    diagnostics: {
      exerciseId: params.exerciseId as any,
      timestampSec: 1.0,
      hasPoseLandmarks: true,
      hasValidFrameDimensions: true,
      reliableJointKeys: [],
      unreliableJointKeys: [],
      activeSource: 'both',
      cameraView: 'SIDE',
      notes: [],
    },
  };
}

// ---------------------------------------------------------------------------
// 1. RestTimer Tests
// ---------------------------------------------------------------------------

function testRestTimer(): void {
  console.log('\n--- 1. RestTimer Tests ---');
  const clock = createFakeClock(10_000);
  let completions = 0;
  const timer = new RestTimer({
    clock: clock.now,
    onComplete: () => {
      completions += 1;
    },
  });

  // Start 60s rest
  const started = timer.start(60);
  assertEqual(started.state.status, RestTimerStatus.RUNNING, 'Timer starts RUNNING');
  assertEqual(started.state.remainingSec, 60, 'Initial remaining is 60s');
  assertEqual(started.completedJustNow, false, 'Not completed on start');

  // Advance 25s
  clock.advance(25_000);
  const t1 = timer.tick();
  assertEqual(t1.state.remainingSec, 35, 'Remaining after 25s is 35s');
  assertEqual(t1.completedJustNow, false, 'Not completed at 35s left');

  // Backward device clock jump (-10s) must NOT inflate remaining time
  clock.advance(-10_000);
  const tJump = timer.tick();
  assertEqual(tJump.state.remainingSec, 35, 'Backward clock jump preserves 35s remaining');

  // Pause and advance 20s while paused -> remaining stays 35s
  const paused = timer.pause();
  assertEqual(paused.status, RestTimerStatus.PAUSED, 'Timer enters PAUSED');
  assertEqual(paused.remainingSec, 35, 'Remaining frozen at 35s');
  clock.advance(20_000);
  assertEqual(timer.getState().remainingSec, 35, 'Remaining unchanged while paused');

  // Add +15s while paused -> 50s
  const added = timer.addTime(15);
  assertEqual(added.remainingSec, 50, 'addTime(+15s) while paused updates to 50s');
  assertEqual(added.totalAddedSec, 15, 'totalAddedSec tracks 15s');

  // Resume and simulate delayed JS callback / app backgrounding past deadline
  timer.resume();
  assertEqual(timer.getState().status, RestTimerStatus.RUNNING, 'Timer resumed');
  clock.advance(70_000);
  const done1 = timer.tick();
  assertEqual(done1.state.status, RestTimerStatus.COMPLETED, 'Delayed tick completes timer');
  assertEqual(done1.state.remainingSec, 0, 'Remaining is 0 on completion');
  assertEqual(done1.completedJustNow, true, 'completedJustNow true once');
  assertEqual(completions, 1, 'onComplete fired once');

  // Repeated ticks must NOT fire completion again
  const done2 = timer.tick();
  assertEqual(done2.completedJustNow, false, 'Repeated tick does not re-complete');
  assertEqual(completions, 1, 'onComplete still fired at most once');

  // Skip test
  timer.start(30);
  clock.advance(5_000);
  const skipped = timer.skip();
  assertEqual(skipped.status, RestTimerStatus.SKIPPED, 'Skip transitions to SKIPPED');
  assertEqual(skipped.remainingSec, 0, 'Skipped remaining is 0');
  assertEqual(completions, 1, 'Skip does not fire onComplete');

  // Formatting helpers
  assertEqual(formatDurationMs(0), '0:00', 'formatDurationMs(0)');
  assertEqual(formatDurationMs(125_000), '2:05', 'formatDurationMs(125s)');
  assertEqual(formatDurationMs(3_661_000), '1:01:01', 'formatDurationMs(1h1m1s)');
  assertEqual(formatSecondsClock(45), '0:45', 'formatSecondsClock(45s)');
}

// ---------------------------------------------------------------------------
// 2. Workout Session Lifecycle & Multi-Exercise Tests
// ---------------------------------------------------------------------------

function testWorkoutLifecycleAndMultiExercise(): void {
  console.log('\n--- 2. Workout Lifecycle & Multi-Exercise Tests ---');
  const clock = createFakeClock(1_000_000);
  const mgr = new WorkoutSessionManager({ clock: clock.now });

  // Duplicate exercises allowed with unique instanceIds
  const created = mgr.createWorkout({
    name: 'Full Body Test',
    exercises: [
      { exerciseId: ExerciseId.SQUAT, targetSets: 2, targetRepsPerSet: 5, restDurationSec: 30 },
      {
        exerciseId: ExerciseId.BICEP_CURL,
        targetSets: 2,
        targetRepsPerSet: 8,
        restDurationSec: 45,
        selectedSide: AnatomicalSide.LEFT,
      },
      {
        exerciseId: ExerciseId.BICEP_CURL,
        targetSets: 2,
        targetRepsPerSet: 8,
        restDurationSec: 45,
        selectedSide: AnatomicalSide.RIGHT,
      },
      {
        exerciseId: ExerciseId.PUSH_UP,
        targetSets: 1,
        targetRepsPerSet: 6,
        restDurationSec: 0,
        selectedSide: AnatomicalSide.RIGHT,
      },
    ],
  });

  assert(created.ok && created.session !== null, 'Workout created successfully');
  assertEqual(created.session!.status, WorkoutSessionStatus.IDLE, 'Initial status is IDLE');
  assertEqual(created.session!.exercises.length, 4, 'Four exercise instances registered');
  assert(
    created.session!.exercises[1].instanceId !== created.session!.exercises[2].instanceId,
    'Duplicate bicep_curl instances have distinct instanceIds',
  );

  // Removing an unstarted exercise succeeds
  const pushUpInstanceId = created.session!.exercises[3].instanceId;
  const removed = mgr.removeExercise(pushUpInstanceId);
  assert(removed.ok, 'Unstarted exercise can be removed');
  assertEqual(removed.session!.exercises.length, 3, 'Exercise count decremented to 3');

  // Cannot start set before starting workout
  const badStartSet = mgr.startSet(1);
  assert(!badStartSet.ok, 'Cannot startSet from IDLE');

  // Start workout -> READY
  const started = mgr.startWorkout();
  assert(started.ok, 'startWorkout transitions IDLE -> READY');
  assertEqual(started.session!.status, WorkoutSessionStatus.READY, 'Status is READY');

  // Cannot create a second workout while one is active
  const dupCreate = mgr.createWorkout({ name: 'Another' });
  assert(!dupCreate.ok, 'Cannot create another workout while one is unfinished');

  // Start Set 1 of Squat with trackerGeneration = 10
  const set1 = mgr.startSet(10);
  assert(set1.ok, 'Set 1 started');
  assertEqual(set1.session!.status, WorkoutSessionStatus.ACTIVE_SET, 'Status is ACTIVE_SET');
  assertEqual(set1.session!.activeSet?.setNumber, 1, 'Set number is 1');

  // Cannot switch exercises during ACTIVE_SET
  const blockedSwitch = mgr.moveToNextExercise();
  assert(!blockedSwitch.ok, 'Cannot switch exercises during ACTIVE_SET');

  // Complete Set 1 below target (3/5 reps)
  clock.advance(10_000);
  mgr.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 3 }), 10);
  const completed1 = mgr.completeSet();
  assert(completed1.ok, 'Set 1 completed below target');
  assertEqual(completed1.session!.status, WorkoutSessionStatus.RESTING, 'Entered RESTING');
  assertEqual(completed1.session!.completedSets.length, 1, '1 completed set recorded');
  assertEqual(completed1.session!.completedSets[0].actualReps, 3, 'Recorded 3 reps');

  // Cannot remove Squat now that it has a completed set
  const squatInstanceId = completed1.session!.exercises[0].instanceId;
  assert(!mgr.removeExercise(squatInstanceId).ok, 'Cannot remove exercise with completed sets');

  // Rest completes after 30s -> transitions to READY (does NOT auto-start next set)
  clock.advance(30_000);
  const restDone = mgr.tickRest();
  assertEqual(restDone.session!.status, WorkoutSessionStatus.READY, 'Rest completion -> READY');
  assertEqual(restDone.session!.activeSet, null, 'Next set NOT auto-started');

  // Move to Bicep Curl (LEFT)
  const moved = mgr.moveToNextExercise();
  assert(moved.ok, 'Moved to Bicep Curl (LEFT)');
  assertEqual(mgr.getActiveExercise()?.exerciseId, ExerciseId.BICEP_CURL, 'Active is bicep_curl');
  assertEqual(mgr.getActiveExercise()?.selectedSide, AnatomicalSide.LEFT, 'Side is LEFT');

  // Start Bicep Curl set, verify side change is BLOCKED during ACTIVE_SET
  mgr.startSet(20);
  const curlInstanceId = mgr.getActiveExercise()!.instanceId;
  const blockedSide = mgr.updateExerciseConfig(curlInstanceId, {
    selectedSide: AnatomicalSide.RIGHT,
  });
  assert(!blockedSide.ok, 'Side change blocked during ACTIVE_SET');

  // Complete set above target (10/8 reps) without auto-completing at 8
  const r8 = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.BICEP_CURL, reps: 8, repJustCompleted: true }),
    20,
  );
  assertEqual(r8.targetReached, true, 'Target reached signaled at 8/8');
  assertEqual(mgr.getSession()?.status, WorkoutSessionStatus.ACTIVE_SET, 'Set NOT auto-completed at target');

  mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.BICEP_CURL, reps: 10, repJustCompleted: true }),
    20,
  );
  mgr.completeSet({ startRest: false });
  assertEqual(mgr.getSession()?.completedSets.length, 2, '2 completed sets total');
  assertEqual(mgr.getSession()?.totalReps, 13, 'Total reps = 3 + 10 = 13');

  // Side change ALLOWED between sets (in READY)
  const allowedSide = mgr.updateExerciseConfig(curlInstanceId, {
    selectedSide: AnatomicalSide.RIGHT,
  });
  assert(allowedSide.ok, 'Side change allowed between sets');

  // Finish workout -> idempotent summary
  const finished1 = mgr.finishWorkout();
  assert(finished1.ok && finished1.summary !== undefined, 'Workout finished with summary');
  assertEqual(finished1.summary!.totalCompletedSets, 2, 'Summary has 2 completed sets');
  assertEqual(finished1.summary!.totalReps, 13, 'Summary has 13 total reps');

  const finished2 = mgr.finishWorkout();
  assert(finished2.ok, 'Second finishWorkout call is idempotent');
  assertEqual(
    finished2.summary!.workoutId,
    finished1.summary!.workoutId,
    'Idempotent finish returns same summary ID',
  );
}

// ---------------------------------------------------------------------------
// 3. AI Repetition Deduplication, Reset, Pause, Tracking Loss & Camera Switch
// ---------------------------------------------------------------------------

function testRepDeduplicationAndEdgeCases(): void {
  console.log('\n--- 3. AI Rep Deduplication & Edge Cases ---');
  const clock = createFakeClock(2_000_000);
  const mgr = new WorkoutSessionManager({ clock: clock.now });
  mgr.createWorkout({
    name: 'Dedup Test',
    exercises: [{ exerciseId: ExerciseId.SQUAT, targetSets: 2, targetRepsPerSet: 5, restDurationSec: 30 }],
  });
  mgr.startWorkout();

  // Reject outputs while READY (not ACTIVE_SET)
  const idleIngest = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 2, repJustCompleted: true }),
    1,
  );
  assert(!idleIngest.accepted, 'Rejected rep event in READY');

  // Start Set 1 bound to trackerGeneration = 5
  mgr.startSet(5);

  // Repeated React render delivering the same repJustCompleted=true frame with reps=1
  const firstDelivery = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 1, repJustCompleted: true }),
    5,
  );
  const duplicateDelivery = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 1, repJustCompleted: true }),
    5,
  );
  assertEqual(firstDelivery.deltaReps, 1, 'First delivery counts +1 rep');
  assertEqual(duplicateDelivery.deltaReps, 0, 'Duplicate render counts 0 reps');
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 1, 'Set actualReps remains 1');

  // Stale output rejected
  const staleRes = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 2, repJustCompleted: true }),
    5,
    { isStale: true },
  );
  assert(!staleRes.accepted, 'Stale output rejected');
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 1, 'Stale output did not increment reps');

  // Wrong exercise output rejected
  const wrongEx = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.PUSH_UP, reps: 2, repJustCompleted: true }),
    5,
  );
  assert(!wrongEx.accepted, 'Wrong exercise output rejected');

  // Wrong trackerGeneration rejected
  const wrongGen = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 2, repJustCompleted: true }),
    4,
  );
  assert(!wrongGen.accepted, 'Stale trackerGeneration rejected');

  // Tracking loss mid-set preserves recorded reps and increments interruption count
  mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 1, isReliable: false }),
    5,
  );
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 1, 'Tracking loss preserves recorded reps');
  assertEqual(mgr.getSession()?.activeSet?.trackingInterruptions, 1, 'Interruption recorded');

  // Recovery after tracking loss -> rep 2 counted
  mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 2, isReliable: true }),
    5,
  );
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 2, 'Recovery counts rep 2');

  // External tracker counter reset (reps drops from 2 -> 0) must NOT subtract or create reps
  const resetDrop = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 0 }),
    5,
  );
  assertEqual(resetDrop.deltaReps, 0, 'Tracker counter reset produces 0 delta');
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 2, 'Recorded set reps preserved at 2');

  // Next rep after tracker counter reset (0 -> 1) adds +1 -> total 3
  const afterReset = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 1 }),
    5,
  );
  assertEqual(afterReset.deltaReps, 1, 'Rep after re-baseline counts +1');
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 3, 'Set actualReps is now 3');

  // App backgrounding during ACTIVE_SET pauses workout and rejects hidden frames
  clock.advance(5_000);
  const bg = mgr.handleAppBackground();
  assertEqual(bg.session?.status, WorkoutSessionStatus.PAUSED, 'App background pauses ACTIVE_SET');
  const hiddenFrame = mgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 2 }),
    5,
  );
  assert(!hiddenFrame.accepted, 'Hidden frame rejected while PAUSED');

  // Resume with fresh trackerGeneration = 6 (fresh tracker starts at 0)
  clock.advance(10_000);
  const badResume = mgr.resumeWorkout();
  assert(!badResume.ok, 'Resuming ACTIVE_SET requires fresh trackerGeneration');
  const resumed = mgr.resumeWorkout(6);
  assert(resumed.ok, 'Resumed ACTIVE_SET with fresh trackerGeneration');
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 3, 'Pre-pause reps preserved on resume');

  // First new rep on fresh tracker (reps=1) increments 3 -> 4 (no double-counting!)
  mgr.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 1 }), 6);
  assertEqual(mgr.getSession()?.activeSet?.actualReps, 4, 'Resumed rep increments 3 -> 4');

  // Cancel active set: preserved in cancelledSets, excluded from completed totalReps
  const cancelled = mgr.cancelActiveSet();
  assert(cancelled.ok, 'Active set cancelled');
  assertEqual(cancelled.session!.cancelledSets.length, 1, '1 cancelled set recorded');
  assertEqual(cancelled.session!.cancelledSets[0].actualReps, 4, 'Cancelled set preserves its 4 reps');
  assertEqual(cancelled.session!.totalReps, 0, 'Completed totalReps excludes cancelled set');

  // Duration verification: 5s active before pause, 10s paused -> totalElapsed excludes 10s pause
  const durations = mgr.getLiveDurations();
  assertEqual(durations.activeSetDurationMs, 5_000, 'Active set duration is 5s');
  assertEqual(durations.pausedDurationMs, 10_000, 'Paused duration is 10s');
  assertEqual(durations.totalElapsedMs, 5_000, 'Total elapsed excludes 10s pause');
}

// ---------------------------------------------------------------------------
// 4. Local WorkoutRepository & Crash Recovery Tests
// ---------------------------------------------------------------------------

async function testRepositoryAndRecovery(): Promise<void> {
  console.log('\n--- 4. Local WorkoutRepository & Crash Recovery Tests ---');
  const clock = createFakeClock(3_000_000);
  const storage = new InMemoryKeyValueStorage();
  const repo = new WorkoutRepository({ storage, clock: clock.now });

  // Empty history
  const emptyLoad = await repo.loadWorkoutHistory();
  assert(emptyLoad.ok && emptyLoad.entries.length === 0, 'Empty storage loads 0 entries');

  // Create & finish two workouts at different times
  const mgr1 = new WorkoutSessionManager({ clock: clock.now });
  mgr1.createWorkout({
    name: 'Morning Squats',
    exercises: [{ exerciseId: ExerciseId.SQUAT, targetSets: 1, targetRepsPerSet: 5, restDurationSec: 0 }],
  });
  mgr1.startWorkout();
  mgr1.startSet(1);
  mgr1.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 5 }), 1);
  mgr1.completeSet({ startRest: false });
  clock.advance(5_000);
  const sum1 = mgr1.finishWorkout().summary!;

  const save1 = await repo.saveCompletedWorkout(sum1);
  assert(save1.ok && !save1.alreadyExists, 'Saved workout 1');

  // Idempotent duplicate save prevented
  const dupSave = await repo.saveCompletedWorkout(sum1);
  assert(dupSave.ok && dupSave.alreadyExists === true, 'Duplicate save prevented idempotently');

  // Second workout finished later -> should appear FIRST in reverse-chronological order
  clock.advance(60_000);
  const mgr2 = new WorkoutSessionManager({ clock: clock.now });
  mgr2.createWorkout({
    name: 'Evening Push-Ups',
    exercises: [{ exerciseId: ExerciseId.PUSH_UP, targetSets: 1, targetRepsPerSet: 8, restDurationSec: 0 }],
  });
  mgr2.startWorkout();
  mgr2.startSet(2);
  mgr2.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.PUSH_UP, reps: 8 }), 2);
  mgr2.completeSet({ startRest: false });
  const sum2 = mgr2.finishWorkout().summary!;
  await repo.saveCompletedWorkout(sum2);

  const loaded = await repo.loadWorkoutHistory();
  assertEqual(loaded.entries.length, 2, 'Two unique workouts stored');
  assertEqual(loaded.entries[0].id, sum2.workoutId, 'Newest workout sorted first');
  assertEqual(loaded.entries[1].id, sum1.workoutId, 'Older workout sorted second');

  // Delete workout 1
  const delRes = await repo.deleteWorkout(sum1.workoutId);
  assert(delRes.ok, 'Deleted workout 1');
  const afterDel = await repo.loadWorkoutHistory();
  assertEqual(afterDel.entries.length, 1, '1 workout remains after deletion');
  assertEqual(afterDel.entries[0].id, sum2.workoutId, 'Remaining workout is workout 2');

  // Unfinished workout snapshot & crash recovery
  const mgr3 = new WorkoutSessionManager({ clock: clock.now });
  mgr3.createWorkout({
    name: 'Interrupted Workout',
    exercises: [
      {
        exerciseId: ExerciseId.BICEP_CURL,
        targetSets: 2,
        targetRepsPerSet: 6,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.LEFT,
      },
    ],
  });
  mgr3.startWorkout();
  mgr3.startSet(11);
  mgr3.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.BICEP_CURL, reps: 4 }), 11);
  const snapshot = mgr3.getSession()!;
  const savedSnap = await repo.saveUnfinishedWorkout(snapshot);
  assert(savedSnap.ok, 'Saved unfinished workout snapshot');

  // Simulate app restart -> load & restore
  clock.advance(120_000);
  const loadedSnap = await repo.loadUnfinishedWorkout();
  assert(loadedSnap.ok && loadedSnap.session !== null, 'Loaded unfinished snapshot after restart');

  const recoveredMgr = new WorkoutSessionManager({ clock: clock.now });
  const restored = recoveredMgr.restoreFromSnapshot(loadedSnap.session!);
  assert(restored.ok, 'Restored unfinished workout');
  assertEqual(
    restored.session!.status,
    WorkoutSessionStatus.PAUSED,
    'Interrupted ACTIVE_SET restored as PAUSED',
  );
  assertEqual(
    restored.session!.activeSet?.actualReps,
    4,
    'Recovered unfinished set preserves 4 reps',
  );

  // Resuming recovered set with fresh tracker (reps=0 -> 1) counts 4 -> 5 without double-counting
  recoveredMgr.resumeWorkout(99);
  recoveredMgr.ingestTrackerOutput(
    makeFakeOutput({ exerciseId: ExerciseId.BICEP_CURL, reps: 1 }),
    99,
  );
  assertEqual(
    recoveredMgr.getSession()?.activeSet?.actualReps,
    5,
    'Recovered set increments 4 -> 5 without double-counting pre-restart reps',
  );

  // Corrupt recovery snapshot must NOT destroy valid workout history
  await storage.setItem(UNFINISHED_WORKOUT_STORAGE_KEY, '{not valid json');
  const corruptSnap = await repo.loadUnfinishedWorkout();
  assert(!corruptSnap.ok && corruptSnap.corruptDataDetected === true, 'Corrupt snapshot detected safely');
  const historyStillIntact = await repo.loadWorkoutHistory();
  assert(
    historyStillIntact.ok && historyStillIntact.entries.length === 1,
    'Valid workout history preserved despite corrupt recovery snapshot',
  );

  // Unsupported schema version handling
  await storage.setItem(
    WORKOUT_HISTORY_STORAGE_KEY,
    JSON.stringify({ schemaVersion: WORKOUT_SCHEMA_VERSION + 99, entries: [] }),
  );
  const badSchema = await repo.loadWorkoutHistory();
  assert(
    !badSchema.ok && badSchema.unsupportedSchemaVersion === WORKOUT_SCHEMA_VERSION + 99,
    'Unsupported schema version rejected cleanly',
  );

  // Corrupt history JSON handling
  await storage.setItem(WORKOUT_HISTORY_STORAGE_KEY, '<<<corrupt>>>');
  const corruptHist = await repo.loadWorkoutHistory();
  assert(!corruptHist.ok && corruptHist.corruptDataDetected === true, 'Corrupt history JSON handled safely');

  // Storage read/write failure handling
  const failingStorage: KeyValueStorage = {
    backendName: 'failing-mock',
    isPersistent: false,
    getItem: async () => {
      throw new Error('Disk read failure');
    },
    setItem: async () => {
      throw new Error('Disk full');
    },
    removeItem: async () => {
      throw new Error('Delete failure');
    },
  };
  const failingRepo = new WorkoutRepository({ storage: failingStorage });
  const failRead = await failingRepo.loadWorkoutHistory();
  assert(!failRead.ok && Boolean(failRead.error), 'Read failure returns structured error');
  const failWrite = await failingRepo.saveCompletedWorkout(sum2);
  assert(!failWrite.ok && Boolean(failWrite.error), 'Write failure returns structured error');

  // Out-of-order async write serialization: slower write #1 must NOT overwrite faster write #2
  let latestStored = '';
  let writeCall = 0;
  const delayedStorage: KeyValueStorage = {
    backendName: 'delayed-mock',
    isPersistent: false,
    getItem: async () => (latestStored.length > 0 ? latestStored : null),
    setItem: async (_key, value) => {
      writeCall += 1;
      const delayMs = writeCall === 1 ? 30 : 2;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      latestStored = value;
    },
    removeItem: async () => {
      latestStored = '';
    },
  };
  const seqRepo = new WorkoutRepository({ storage: delayedStorage, clock: clock.now });
  const snapA = { ...snapshot, totalReps: 1 };
  const snapB = { ...snapshot, totalReps: 9 };
  await Promise.all([
    seqRepo.saveUnfinishedWorkout(snapA),
    seqRepo.saveUnfinishedWorkout(snapB),
  ]);
  const finalSnap = await seqRepo.loadUnfinishedWorkout();
  assertEqual(
    finalSnap.session?.totalReps,
    9,
    'Serialized write queue ensures newer write (9) is not overwritten by slower older write (1)',
  );
}

// ---------------------------------------------------------------------------
// 5. Tracker Generation & Squat Telemetry Isolation Tests
// ---------------------------------------------------------------------------

function testTrackerGenerationAndTelemetryIsolation(): void {
  console.log('\n--- 5. Tracker Generation & Squat Telemetry Isolation ---');
  const trackerMgr = new ExerciseTrackerManager({ initialExerciseId: ExerciseId.SQUAT });
  const g0 = trackerMgr.getTrackerGeneration();
  trackerMgr.resetReps();
  const g1 = trackerMgr.getTrackerGeneration();
  assert(g1 > g0, 'resetReps increments trackerGeneration');

  trackerMgr.selectExercise(ExerciseId.BICEP_CURL);
  const g2 = trackerMgr.getTrackerGeneration();
  assert(g2 > g1, 'selectExercise to new exercise increments trackerGeneration');

  const nextSide =
    trackerMgr.getActiveSide() === AnatomicalSide.LEFT
      ? AnatomicalSide.RIGHT
      : AnatomicalSide.LEFT;
  trackerMgr.setActiveSide(nextSide);
  const g3 = trackerMgr.getTrackerGeneration();
  assert(g3 > g2, 'setActiveSide change increments trackerGeneration');

  // Squat telemetry recorder stops cleanly when workout switches from squat to bicep_curl
  const recorder = new TorsoObservationRecorder();
  recorder.startRecording('workout_telemetry_test', 'SIDE');
  const outcome = prepareTelemetryForExerciseSwitch(
    recorder,
    true,
    ExerciseId.SQUAT,
    ExerciseId.BICEP_CURL,
  );
  assertEqual(outcome.didStopRecording, true, 'Switching away from squat stops active telemetry recording');
  assertEqual(recorder.isRecording(), false, 'Recorder is no longer recording');
}

// ---------------------------------------------------------------------------
// 6. Durable AsyncStorage Adapter, Reconciliation, Retry & Isolation Tests
// ---------------------------------------------------------------------------

async function testDurableAsyncStorageIntegration(): Promise<void> {
  console.log('\n--- 6. Durable AsyncStorage Adapter, Reconciliation & Retry Tests ---');
  const clock = createFakeClock(4_000_000);

  // Mock native AsyncStorage backed by a Map (simulates durable device disk)
  const disk = new Map<string, string>();
  disk.set('app.unrelatedPreference', JSON.stringify({ theme: 'dark' }));

  let failNextSetItem = false;
  const mockAsyncStorage: AsyncStorageLike = {
    getItem: async (key: string) => (disk.has(key) ? (disk.get(key) ?? null) : null),
    setItem: async (key: string, value: string) => {
      if (failNextSetItem) {
        failNextSetItem = false;
        throw new Error('Simulated transient AsyncStorage write failure');
      }
      disk.set(key, value);
    },
    removeItem: async (key: string) => {
      disk.delete(key);
    },
  };

  // 1. Adapter metadata & registration
  const adapter = createAsyncStorageWorkoutAdapter(mockAsyncStorage);
  assertEqual(adapter.backendName, 'async-storage', 'Adapter reports backendName async-storage');
  assertEqual(adapter.isPersistent, true, 'Adapter reports isPersistent = true');

  registerPersistentWorkoutStorage(adapter);
  const resolvedDefault = createDefaultWorkoutStorage();
  assertEqual(resolvedDefault.backendName, 'async-storage', 'Default storage resolves to registered AsyncStorage');
  assertEqual(resolvedDefault.isPersistent, true, 'Default storage reports persistent = true');

  // 2. Save completed workout in Repo A -> read back in newly constructed Repo B
  const repoA = new WorkoutRepository({ clock: clock.now });
  assertEqual(repoA.getStorageInfo().isPersistent, true, 'Repo A uses persistent AsyncStorage');

  const mgrA = new WorkoutSessionManager({ clock: clock.now });
  mgrA.createWorkout({
    name: 'Durable Squats',
    exercises: [{ exerciseId: ExerciseId.SQUAT, targetSets: 1, targetRepsPerSet: 5, restDurationSec: 0 }],
  });
  mgrA.startWorkout();
  mgrA.startSet(1);
  mgrA.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.SQUAT, reps: 5 }), 1);
  mgrA.completeSet({ startRest: false });
  const sumA = mgrA.finishWorkout().summary!;

  const saveResA = await repoA.saveCompletedWorkout(sumA);
  assert(saveResA.ok && !saveResA.alreadyExists, 'Saved completed workout via Repo A');

  const repoB = new WorkoutRepository({ clock: clock.now });
  const loadedB = await repoB.loadWorkoutHistory();
  assert(loadedB.ok && loadedB.entries.length === 1, 'Newly constructed Repo B reads persisted workout');
  assertEqual(loadedB.entries[0].id, sumA.workoutId, 'Persisted workout ID matches across repository instances');

  // 3. Save unfinished workout in Repo A -> recover via Repo B
  clock.advance(10_000);
  const mgrUnfinished = new WorkoutSessionManager({ clock: clock.now });
  mgrUnfinished.createWorkout({
    name: 'Interrupted Curls',
    exercises: [
      {
        exerciseId: ExerciseId.BICEP_CURL,
        targetSets: 2,
        targetRepsPerSet: 8,
        restDurationSec: 45,
        selectedSide: AnatomicalSide.RIGHT,
      },
    ],
  });
  mgrUnfinished.startWorkout();
  mgrUnfinished.startSet(2);
  mgrUnfinished.ingestTrackerOutput(makeFakeOutput({ exerciseId: ExerciseId.BICEP_CURL, reps: 3 }), 2);
  const unfinishedSnap = mgrUnfinished.getSession()!;
  await repoA.saveUnfinishedWorkout(unfinishedSnap);

  const recoveredB = await repoB.loadUnfinishedWorkout();
  assert(recoveredB.ok && recoveredB.session !== null, 'Repo B recovers unfinished workout');
  assertEqual(recoveredB.session!.id, unfinishedSnap.id, 'Recovered unfinished workout ID matches');
  assertEqual(recoveredB.session!.activeSet?.actualReps, 3, 'Recovered unfinished set preserves 3 reps');

  // 4. Write failure on finish preserves unfinished snapshot; retry succeeds and clears snapshot
  const sumUnfinished = mgrUnfinished.finishWorkout().summary!;
  failNextSetItem = true;
  const failedFinishSave = await repoB.saveCompletedWorkout(sumUnfinished);
  assert(!failedFinishSave.ok, 'Simulated AsyncStorage write failure returns ok=false');
  const stillUnfinished = await repoB.loadUnfinishedWorkout();
  assert(
    stillUnfinished.ok && stillUnfinished.session?.id === unfinishedSnap.id,
    'Unfinished snapshot is NOT deleted when history write fails',
  );

  // Retry succeeds -> saves workout once and clears unfinished snapshot
  const retrySave = await repoB.saveCompletedWorkout(sumUnfinished);
  assert(retrySave.ok && !retrySave.alreadyExists, 'Retry after failed write succeeds');
  const clearedAfterRetry = await repoB.loadUnfinishedWorkout();
  assert(
    clearedAfterRetry.ok && clearedAfterRetry.session === null,
    'Unfinished snapshot cleared after retry succeeds',
  );

  // 5. Interrupted workout finalization: completed workout in history + stale unfinished snapshot
  await repoB.saveUnfinishedWorkout(unfinishedSnap); // Re-inject stale unfinished snapshot
  const repoC = new WorkoutRepository({ clock: clock.now });
  const reconciled = await repoC.reconcileStartupState();
  assertEqual(
    reconciled.reconciledStaleUnfinishedId,
    unfinishedSnap.id,
    'Startup reconciliation detects stale unfinished snapshot already in completed history',
  );
  assertEqual(
    reconciled.unfinished.session,
    null,
    'Startup reconciliation returns null unfinished session after clearing stale snapshot',
  );
  assertEqual(
    reconciled.history.entries.length,
    2,
    'Startup reconciliation preserves both completed workouts',
  );
  assert(
    !disk.has(UNFINISHED_WORKOUT_STORAGE_KEY),
    'Stale unfinished snapshot key removed from AsyncStorage',
  );

  // 6. Workout deletion does NOT remove unrelated storage keys
  const delA = await repoC.deleteWorkout(sumA.workoutId);
  assert(delA.ok, 'Deleted workout A from persistent history');
  assertEqual(
    disk.get('app.unrelatedPreference'),
    JSON.stringify({ theme: 'dark' }),
    'Unrelated AsyncStorage key preserved untouched after workout deletion',
  );

  // Clean up global registered storage so other tests remain isolated
  registerPersistentWorkoutStorage(null);
  assertEqual(
    createDefaultWorkoutStorage().isPersistent,
    false,
    'Unregistering persistent storage restores accurate non-persistent fallback flag',
  );
}

async function main(): Promise<void> {
  console.log('====================================================');
  console.log('STEP 6.1.5 — Workout Session Management Test Suite');
  console.log('====================================================');

  testRestTimer();
  testWorkoutLifecycleAndMultiExercise();
  testRepDeduplicationAndEdgeCases();
  await testRepositoryAndRecovery();
  testTrackerGenerationAndTelemetryIsolation();
  await testDurableAsyncStorageIntegration();

  console.log('\n====================================================');
  console.log(`Workout Session Tests Summary: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
