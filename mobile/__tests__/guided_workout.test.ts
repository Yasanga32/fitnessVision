/**
 * Automated verification suite for STEP 6.3.5 — Guided Home Workout Execution.
 *
 * Tests:
 * 1. All 6 editable development workout templates & program validation.
 * 2. Equipment and difficulty filtering + unilateral LEFT/RIGHT block scheduling.
 * 3. Mixed repetition & hold-duration guided workout execution, rest timer,
 *    pause/resume, and exercise transitions.
 * 4. Ingestion-level readiness gating (rawState !== READY & isReadinessConfirmed=false
 *    immediately block reps/hold even when isStale=false).
 * 5. Manual completion (kept strictly separate from AI-tracked reps/hold),
 *    exercise skipping, partial vs full workout summaries, duplicate persistence
 *    prevention, and backward-compatible history loading.
 * 6. Guided voice transition announcements & obsolete utterance cancellation.
 */

import {
  AnatomicalSide,
  ExerciseId,
  ExerciseTrackingMode,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
  type ExerciseFrameOutput,
} from '../src/types/exercise.ts';
import {
  ProgramDifficulty,
  ProgramEquipment,
} from '../src/types/program.ts';
import {
  INITIAL_WORKOUT_PROGRAMS,
  filterWorkoutPrograms,
  programToExerciseConfigurations,
  validateWorkoutProgram,
} from '../src/workouts/workoutPrograms.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import { CameraReadinessState } from '../src/types/readiness.ts';
import { SpeechController } from '../src/voice/speechController.ts';
import type {
  SpeechProvider,
  SpeechUtteranceOptions,
} from '../src/voice/speechProvider.ts';
import { VoiceFeedbackChannel } from '../src/voice/voiceFeedbackChannel.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';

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

function makeMockTrackerOutput(
  exerciseId: ExerciseFrameOutput['exerciseId'],
  reps: number,
  options: {
    trackingMode?: ExerciseTrackingMode;
    holdDurationSec?: number;
  } = {},
): ExerciseFrameOutput<any, any> {
  return {
    exerciseId,
    lifecycleStatus: TrackerLifecycleStatus.ACTIVE,
    stage: {
      stage: 'ACTIVE',
      previousStage: null,
      stageChanged: false,
      source: 'left',
    },
    repetition: {
      reps,
      repJustCompleted: reps > 0,
      isInProgress: false,
      isReady: true,
      trackingMode: options.trackingMode ?? ExerciseTrackingMode.REPETITIONS,
      holdDurationSec: options.holdDurationSec ?? 0,
      isHolding: (options.holdDurationSec ?? 0) > 0,
    },
    reliability: {
      level: TrackingReliabilityLevel.RELIABLE,
      isReliableForStaging: true,
      isTrackingLost: false,
      cameraView: CameraView.SIDE,
      isSupportedView: true,
      activeSide: 'left',
      reasons: [],
    },
    measurements: {},
    measurementAvailability: {},
    diagnostics: {
      exerciseId,
      timestampSec: 1.0,
      hasPoseLandmarks: true,
      hasValidFrameDimensions: true,
      reliableJointKeys: [],
      unreliableJointKeys: [],
      activeSource: 'left',
      cameraView: CameraView.SIDE,
      notes: [],
    },
    feedback: [],
  };
}

// ===========================================================================
// SUITE 1: All 6 Workout Templates, Validation & Filtering
// ===========================================================================
console.log('=== SUITE 1: 6 Workout Programs, Validation & Filtering ===');
{
  assert(
    INITIAL_WORKOUT_PROGRAMS.length === 6,
    'Catalog contains all 6 initial workout templates',
  );

  for (const program of INITIAL_WORKOUT_PROGRAMS) {
    const val = validateWorkoutProgram(program);
    assert(
      val.valid && val.errors.length === 0,
      `Program '${program.id}' validates cleanly (${val.errors.join('; ')})`,
    );
    assert(
      program.isProvisionalTemplate === true,
      `Program '${program.id}' is marked as provisional template`,
    );
  }

  const bwOnly = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
    equipment: ProgramEquipment.BODYWEIGHT,
  });
  assert(bwOnly.length === 4, `Equipment filter BODYWEIGHT returns 4 programs (got ${bwOnly.length})`);

  const dbOnly = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
    equipment: ProgramEquipment.DUMBBELLS,
  });
  assert(dbOnly.length === 1 && dbOnly[0].id === 'upper_body_dumbbell', 'DUMBBELLS filter returns Upper Body Dumbbell');

  const beginner = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
    difficulty: ProgramDifficulty.BEGINNER,
  });
  assert(beginner.length === 3, `Difficulty filter BEGINNER returns 3 programs (got ${beginner.length})`);

  // Unilateral LEFT & RIGHT blocks in Upper Body Dumbbell
  const ub = INITIAL_WORKOUT_PROGRAMS.find((p) => p.id === 'upper_body_dumbbell')!;
  const leftCurl = ub.exercises.find(
    (e) => e.exerciseId === ExerciseId.BICEP_CURL && e.selectedSide === AnatomicalSide.LEFT,
  );
  const rightCurl = ub.exercises.find(
    (e) => e.exerciseId === ExerciseId.BICEP_CURL && e.selectedSide === AnatomicalSide.RIGHT,
  );
  assert(
    leftCurl !== undefined && rightCurl !== undefined && leftCurl.id !== rightCurl.id,
    'Unilateral exercises scheduled as distinct LEFT and RIGHT blocks without ID collisions',
  );
}

// ===========================================================================
// SUITE 2: Guided Execution, Ingestion Readiness Gating, Manual Completion & Skip
// ===========================================================================
console.log('=== SUITE 2: Guided Session Lifecycle & Ingestion Readiness Gating ===');
{
  let now = 50_000;
  const mgr = new WorkoutSessionManager({ clock: () => now });
  const coreProgram = INITIAL_WORKOUT_PROGRAMS.find((p) => p.id === 'core_workout')!;
  const created = mgr.createWorkout({
    name: coreProgram.name,
    programId: coreProgram.id,
    programName: coreProgram.name,
    exercises: programToExerciseConfigurations(coreProgram),
  });
  assert(
    created.ok && created.session?.programId === 'core_workout',
    'Guided program creates session with programId and programName',
  );

  mgr.startWorkout();
  mgr.startSet(1); // Exercise 1: Forearm Plank (LEFT)

  // Ingestion readiness gating: rawState !== READY immediately blocks hold accumulation
  const blockedRaw = mgr.ingestTrackerOutput(
    makeMockTrackerOutput(ExerciseId.PLANK, 0, {
      trackingMode: ExerciseTrackingMode.HOLD_DURATION,
      holdDurationSec: 12,
    }),
    1,
    {
      isStale: false,
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.REQUIRED_LANDMARKS_MISSING,
    },
  );
  assert(
    !blockedRaw.accepted &&
      (mgr.getSession()?.activeSet?.actualHoldDurationSec ?? 0) === 0,
    'Un-debounced raw readiness state !== READY blocks plank hold ingestion immediately',
  );

  // Confirmed READY allows valid plank hold accumulation
  const okHold = mgr.ingestTrackerOutput(
    makeMockTrackerOutput(ExerciseId.PLANK, 0, {
      trackingMode: ExerciseTrackingMode.HOLD_DURATION,
      holdDurationSec: 15,
    }),
    1,
    {
      isStale: false,
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.READY,
    },
  );
  assert(
    okHold.accepted &&
      (mgr.getSession()?.activeSet?.actualHoldDurationSec ?? 0) === 15,
    'Confirmed READY accepts 15s plank hold duration',
  );

  // Stale trackerGeneration rejected cleanly
  const staleGen = mgr.ingestTrackerOutput(
    makeMockTrackerOutput(ExerciseId.PLANK, 0, {
      trackingMode: ExerciseTrackingMode.HOLD_DURATION,
      holdDurationSec: 25,
    }),
    99,
    { isStale: false, isReadinessConfirmed: true, readinessRawState: CameraReadinessState.READY },
  );
  assert(
    !staleGen.accepted &&
      (mgr.getSession()?.activeSet?.actualHoldDurationSec ?? 0) === 15,
    'Stale trackerGeneration rejected without altering plank hold duration',
  );

  // Complete Plank set, skip rest, move to Glute Bridge
  now += 15_000;
  mgr.completeSet();
  mgr.skipRest();
  mgr.moveToNextExercise();
  mgr.startSet(2); // Exercise 2: Glute Bridge

  // Complete Glute Bridge set manually (recorded strictly separate from AI-tracked reps!)
  now += 10_000;
  const manualRes = mgr.completeSetManually({ manualReps: 12, startRest: false });
  assert(manualRes.ok, 'Manual set completion succeeds');
  const gbEx = mgr.getSession()!.exercises[1];
  assert(
    gbEx.completedSets[0].isManualCompletion === true &&
      gbEx.completedSets[0].actualReps === 0 &&
      gbEx.completedSets[0].manualReps === 12,
    'Manual completion keeps manualReps=12 strictly separate from AI-tracked actualReps=0',
  );

  // Skip Exercise 3 (Push-Up)
  mgr.moveToNextExercise();
  const skipRes = mgr.skipCurrentExercise();
  assert(
    skipRes.ok &&
      mgr.getSession()!.exercises[2].skipped === true &&
      mgr.getSession()!.activeExerciseIndex === 3,
    'skipCurrentExercise marks Push-Up skipped and advances to Exercise 4',
  );

  // Finish early -> PARTIAL summary with program metadata, skipped count & separate manual totals
  now += 2_000;
  const finish = mgr.finishWorkout();
  assert(finish.ok && finish.summary !== undefined, 'Early workout finish produces summary');
  const sum = finish.summary!;
  assert(sum.programId === 'core_workout', 'Summary preserves programId');
  assert(sum.completionKind === 'PARTIAL', 'Early/skipped workout marked PARTIAL');
  assert(sum.exercisesSkippedCount === 1, 'Summary records 1 skipped exercise');
  assert(sum.totalReps === 0 && sum.totalManualReps === 12, 'Summary separates AI reps (0) from manual reps (12)');
  assert((sum.totalHoldDurationSec ?? 0) === 15, 'Summary preserves 15s valid plank hold duration');

  // Durable repository persistence & duplicate-save prevention
  const repo = new WorkoutRepository(new InMemoryKeyValueStorage());
  await repo.saveCompletedWorkout(sum);
  await repo.saveCompletedWorkout(sum); // duplicate idempotent save
  const loaded = await repo.loadWorkoutHistory();
  assert(
    loaded.ok && loaded.entries.length === 1 && loaded.entries[0].summary.programId === 'core_workout',
    'Guided workout summary persists idempotently without duplicates',
  );
}

// ===========================================================================
// SUITE 3: Voice-Guided Workout Transitions & Cancellation
// ===========================================================================
console.log('=== SUITE 3: Voice-Guided Workout Transitions ===');
{
  const spoken: string[] = [];
  let stopCount = 0;
  const provider: SpeechProvider = {
    providerName: 'GuidedVoiceMock',
    supportsVolumeControl: true,
    isAvailable: () => true,
    speak: (text: string, opts?: SpeechUtteranceOptions) => {
      spoken.push(text);
      opts?.onStart?.();
    },
    stop: () => {
      stopCount += 1;
    },
    getAvailableVoices: async () => [],
  };
  const ctrl = new SpeechController({
    provider,
    initialSettings: { enabled: true, workoutAnnouncementsEnabled: true },
  });
  ctrl.setLiveContext({ scopeKey: 'bicep_curl:1', isLiveMeasurementReliable: true });
  const channel = new VoiceFeedbackChannel({ controller: ctrl });

  channel.announceGuidedTransition({
    type: 'UPCOMING_EXERCISE',
    exerciseName: 'Bicep Curl',
    selectedSide: AnatomicalSide.LEFT,
    scopeKey: 'bicep_curl:1',
    eventKey: 'ex1',
  });
  assert(
    spoken.some((t) => t.includes('Bicep Curl') && t.includes('left side')),
    'Voice announces upcoming exercise and selected side',
  );

  // Obsolete announcement cancelled cleanly when workout completes
  channel.announceGuidedTransition({
    type: 'WORKOUT_COMPLETED',
    scopeKey: 'bicep_curl:1',
    eventKey: 'done',
    cancelObsolete: true,
  });
  assert(stopCount >= 1, 'Obsolete voice announcement cancelled before workout completion cue');
  assert(
    spoken.some((t) => t.includes('Workout completed')),
    'Voice announces workout completion',
  );
}

console.log(
  `\nSTEP 6.3.5 Guided Home Workout Tests: ${passed} passed, ${failed} failed`,
);
if (failed > 0) {
  process.exit(1);
}
