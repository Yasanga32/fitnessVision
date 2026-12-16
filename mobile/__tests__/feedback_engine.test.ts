/**
 * Deterministic Automated Test Suite for STEP 6.1.6:
 * Generic Exercise Feedback Engine & Real-Time Visual Feedback.
 */

import {
  FeedbackEngine,
  FeedbackRuleRegistry,
  createDefaultFeedbackRegistry,
} from '../src/feedback/index.ts';
import {
  AnatomicalSide,
  ExerciseId,
  FeedbackAvailabilityStatus,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
  type ExerciseFrameOutput,
  type MeasurementAvailability,
} from '../src/types/exercise.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';
import {
  FeedbackCategory,
  FeedbackPriority,
  FeedbackValidationStatus,
  ReferenceEvaluationStatus,
  TrainerReviewStatus,
  type FeedbackRule,
} from '../src/types/feedback.ts';
import { WorkoutSessionStatus } from '../src/types/workout.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import { PushUpEligibilityStatus } from '../src/utils/pushUpPosition.ts';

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

function makeOutput(params: {
  exerciseId: string;
  reps?: number;
  stage?: string;
  isReliable?: boolean;
  isTrackingLost?: boolean;
  lifecycleStatus?: TrackerLifecycleStatus;
  cameraView?: CameraView;
  isSupportedView?: boolean;
  measurements?: Record<string, any>;
  measurementAvailability?: Record<string, MeasurementAvailability>;
}): ExerciseFrameOutput<any, any> {
  const isReliable = params.isReliable !== false;
  const isTrackingLost = params.isTrackingLost ?? false;
  return {
    exerciseId: params.exerciseId as any,
    lifecycleStatus:
      params.lifecycleStatus ??
      (isTrackingLost
        ? TrackerLifecycleStatus.TRACKING_LOST
        : TrackerLifecycleStatus.ACTIVE),
    stage: {
      stage: params.stage ?? 'STANDING',
      previousStage: null,
      stageChanged: false,
      source: 'both',
    },
    repetition: {
      reps: params.reps ?? 0,
      isInProgress: false,
      isReady: true,
      repJustCompleted: false,
    },
    reliability: {
      level: isTrackingLost
        ? TrackingReliabilityLevel.LOST
        : isReliable
        ? TrackingReliabilityLevel.RELIABLE
        : TrackingReliabilityLevel.UNRELIABLE,
      isReliableForStaging: isReliable && !isTrackingLost,
      isTrackingLost,
      cameraView: params.cameraView ?? CameraView.SIDE,
      isSupportedView: params.isSupportedView ?? true,
      activeSide: 'both',
      reasons: [],
    },
    measurements: params.measurements ?? {},
    measurementAvailability: params.measurementAvailability ?? {},
    feedback: [],
    diagnostics: {
      exerciseId: params.exerciseId as any,
      timestampSec: 1.0,
      hasPoseLandmarks: !isTrackingLost,
      hasValidFrameDimensions: true,
      reliableJointKeys: [],
      unreliableJointKeys: [],
      activeSource: 'both',
      cameraView: params.cameraView ?? CameraView.SIDE,
      notes: [],
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Registry, Duplicate IDs, Enable/Disable & Unapproved Corrective Gating
// ---------------------------------------------------------------------------

function testRegistryAndCorrectiveApproval(): void {
  console.log('\n--- 1. Registry & Unapproved Corrective Rule Gating ---');
  const registry = createDefaultFeedbackRegistry();

  assert(registry.listGlobalRules().length >= 8, 'Global rules registered');
  assert(registry.listExerciseRules(ExerciseId.SQUAT).length >= 2, 'Squat rules registered');
  assert(registry.listExerciseRules(ExerciseId.BICEP_CURL).length >= 1, 'Bicep curl rules registered');
  assert(registry.listExerciseRules(ExerciseId.PUSH_UP).length >= 3, 'Push-up rules registered');

  // Duplicate rule ID throws
  let duplicateThrew = false;
  try {
    registry.register(registry.get('global.no_person')!.rule);
  } catch {
    duplicateThrew = true;
  }
  assert(duplicateThrew, 'Duplicate rule ID registration throws');

  // Operational rule enable/disable works
  assertEqual(registry.setEnabled('global.tracking_available', false), true, 'Operational rule can be disabled');
  assertEqual(registry.get('global.tracking_available')?.config.enabled, false, 'Operational rule is disabled');
  assertEqual(registry.setEnabled('global.tracking_available', true), true, 'Operational rule can be re-enabled');

  // Experimental corrective rules are disabled by default and CANNOT be enabled
  const expRule = registry.get('experimental.squat_torso_technique_example');
  assert(expRule !== undefined, 'Experimental squat example exists in registry');
  assertEqual(expRule!.config.enabled, false, 'Experimental corrective rule defaults to disabled');
  assertEqual(
    registry.setEnabled('experimental.squat_torso_technique_example', true),
    false,
    'Unapproved corrective rule cannot be enabled via setEnabled',
  );

  // Even if someone constructs a custom unapproved corrective rule with enabled=true
  // and passes allowApprovedCorrectiveRules=true to FeedbackEngine, it MUST be suppressed.
  const customReg = new FeedbackRuleRegistry();
  const unapprovedCorrective: FeedbackRule = {
    id: 'test.unapproved_corrective',
    displayName: 'Unapproved Corrective',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    exerciseId: ExerciseId.SQUAT,
    requiredMeasurements: [],
    supportedCameraViews: [CameraView.SIDE],
    applicableStages: null,
    requiresReliableTracking: true,
    validation: {
      ruleVersion: '0.1.0',
      supportedExerciseVariant: 'bodyweight_squat',
      supportedCameraConditions: [CameraView.SIDE],
      requiredMeasurements: [],
      trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
      referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
      approvalStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
      knownLimitations: ['Unvalidated'],
    },
    defaultConfig: {
      enabled: true, // Attempted enabled=true
      priority: FeedbackPriority.APPROVED_CORRECTION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 0,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate: () => ({
      semanticId: 'test.unapproved',
      title: 'Should Never Emit',
      message: 'Should Never Emit',
      availability: FeedbackAvailabilityStatus.AVAILABLE,
      isPersistentStatus: false,
      dependsOnLiveMeasurement: true,
    }),
  };
  customReg.register(unapprovedCorrective, { enabled: true });
  assertEqual(
    customReg.get('test.unapproved_corrective')?.config.enabled,
    false,
    'Registry forces unapproved corrective rule disabled even when enabled=true passed',
  );

  const engine = new FeedbackEngine({
    registry: customReg,
    allowApprovedCorrectiveRules: true,
  });
  const res = engine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 1,
    output: makeOutput({ exerciseId: ExerciseId.SQUAT }),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(res.primaryMessage, null, 'Unapproved corrective rule never emits primaryMessage');
  assertEqual(res.newEvents.length, 0, 'Unapproved corrective rule emits 0 events');
  assert(res.suppressed.length === 1, 'Unapproved corrective rule recorded in suppressed diagnostics');
}

// ---------------------------------------------------------------------------
// 2. Tracking Loss, Stale, Wrong Exercise/Generation, Reacquisition & Priority
// ---------------------------------------------------------------------------

function testTrackingGatingAndPriority(): void {
  console.log('\n--- 2. Tracking Gating, Reacquisition & Priority ---');
  const engine = new FeedbackEngine({
    registry: createDefaultFeedbackRegistry(),
  });

  // No person detected -> immediate CRITICAL_TRACKING
  const rNoPerson = engine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 1,
    output: makeOutput({ exerciseId: ExerciseId.SQUAT, isTrackingLost: true }),
    outputTrackerGeneration: 1,
    isPersonDetected: false,
    isStale: false,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(rNoPerson.primaryMessage?.semanticId, 'tracking.no_person', 'No person detected emitted immediately');
  assertEqual(rNoPerson.overallAvailability, FeedbackAvailabilityStatus.CANNOT_ASSESS, 'Overall availability CANNOT_ASSESS');

  // Stale pose -> immediate CRITICAL_TRACKING
  const rStale = engine.evaluate({
    timestampMs: 1500,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 1,
    output: makeOutput({ exerciseId: ExerciseId.SQUAT }),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: true,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(rStale.primaryMessage?.semanticId, 'tracking.stale', 'Stale pose detected immediately');

  // Tracking reacquired -> tracking.available + one-time tracking.reacquired milestone
  const rReacq = engine.evaluate({
    timestampMs: 2000,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 1,
    output: makeOutput({
      exerciseId: ExerciseId.SQUAT,
      measurements: { torsoResult: { isReliable: true, cameraView: CameraView.SIDE } },
    }),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(rReacq.primaryMessage?.semanticId, 'tracking.available', 'Tracking available shown');
  assertEqual(rReacq.milestoneMessage?.semanticId, 'tracking.reacquired', 'Tracking reacquired milestone emitted');

  // Wrong exercise output -> live measurement-dependent messages immediately invalidated
  const rWrongEx = engine.evaluate({
    timestampMs: 2100,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 1,
    output: makeOutput({ exerciseId: ExerciseId.PUSH_UP }),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(rWrongEx.primaryMessage, null, 'Wrong exercise output invalidates live tracking.available');
  assertEqual(rWrongEx.overallAvailability, FeedbackAvailabilityStatus.CANNOT_ASSESS, 'Wrong exercise -> CANNOT_ASSESS');

  // Wrong tracker generation -> CANNOT_ASSESS
  const rWrongGen = engine.evaluate({
    timestampMs: 2200,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 2,
    output: makeOutput({ exerciseId: ExerciseId.SQUAT }),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(rWrongGen.overallAvailability, FeedbackAvailabilityStatus.CANNOT_ASSESS, 'Wrong tracker generation -> CANNOT_ASSESS');
}

// ---------------------------------------------------------------------------
// 3. Temporal Stabilization: Debounce, Cooldown, Expiration & Selected Side
// ---------------------------------------------------------------------------

function testTemporalStabilizationAndExerciseRules(): void {
  console.log('\n--- 3. Temporal Stabilization & Exercise-Specific Rules ---');
  const engine = new FeedbackEngine({
    registry: createDefaultFeedbackRegistry(),
    maxDiagnosticHistory: 12,
  });

  // Bicep Curl selected-arm occlusion: entry debounce is 350ms
  const occludedOut = makeOutput({
    exerciseId: ExerciseId.BICEP_CURL,
    isReliable: false,
    isTrackingLost: false,
  });
  const t0 = engine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.BICEP_CURL,
    expectedTrackerGeneration: 5,
    output: occludedOut,
    outputTrackerGeneration: 5,
    isPersonDetected: true,
    isStale: false,
    selectedSide: AnatomicalSide.LEFT,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(t0.primaryMessage, null, 'Selected-arm unavailable debounced at 0ms');

  const t1 = engine.evaluate({
    timestampMs: 1400,
    expectedExerciseId: ExerciseId.BICEP_CURL,
    expectedTrackerGeneration: 5,
    output: occludedOut,
    outputTrackerGeneration: 5,
    isPersonDetected: true,
    isStale: false,
    selectedSide: AnatomicalSide.LEFT,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(
    t1.primaryMessage?.semanticId,
    'measurement.selected_side_unavailable',
    'Selected-arm unavailable emitted after 350ms debounce',
  );

  // Switch to Push-Up -> NOT_ELIGIBLE after 500ms debounce
  const pushUpNotEligible = makeOutput({
    exerciseId: ExerciseId.PUSH_UP,
    isReliable: true,
    measurements: {
      selectedSide: AnatomicalSide.RIGHT,
      leftElbow: { isReliable: false },
      rightElbow: { isReliable: true },
      positionEligibility: { status: PushUpEligibilityStatus.NOT_ELIGIBLE },
      hipDisplacementRatio: null,
      stageResult: { stage: 'UNKNOWN' },
      counterResult: { reps: 0 },
    },
  });
  engine.evaluate({
    timestampMs: 2000,
    expectedExerciseId: ExerciseId.PUSH_UP,
    expectedTrackerGeneration: 6,
    output: pushUpNotEligible,
    outputTrackerGeneration: 6,
    isPersonDetected: true,
    isStale: false,
    selectedSide: AnatomicalSide.RIGHT,
    workoutSession: null,
    workoutStatus: null,
  });
  const puRes = engine.evaluate({
    timestampMs: 2600,
    expectedExerciseId: ExerciseId.PUSH_UP,
    expectedTrackerGeneration: 6,
    output: pushUpNotEligible,
    outputTrackerGeneration: 6,
    isPersonDetected: true,
    isStale: false,
    selectedSide: AnatomicalSide.RIGHT,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(
    puRes.primaryMessage?.semanticId,
    'push_up.position_not_recognized',
    'Push-Up NOT_ELIGIBLE emits position_not_recognized guidance',
  );

  // Unsupported camera view guidance (600ms debounce)
  const frontViewOut = makeOutput({
    exerciseId: ExerciseId.BICEP_CURL,
    isReliable: true,
    cameraView: CameraView.FRONT,
    isSupportedView: false,
  });
  engine.evaluate({
    timestampMs: 3000,
    expectedExerciseId: ExerciseId.BICEP_CURL,
    expectedTrackerGeneration: 7,
    output: frontViewOut,
    outputTrackerGeneration: 7,
    isPersonDetected: true,
    isStale: false,
    selectedSide: AnatomicalSide.LEFT,
    workoutSession: null,
    workoutStatus: null,
  });
  const camRes = engine.evaluate({
    timestampMs: 3700,
    expectedExerciseId: ExerciseId.BICEP_CURL,
    expectedTrackerGeneration: 7,
    output: frontViewOut,
    outputTrackerGeneration: 7,
    isPersonDetected: true,
    isStale: false,
    selectedSide: AnatomicalSide.LEFT,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(
    camRes.primaryMessage?.semanticId,
    'camera.unsupported_view',
    'Unsupported camera view guidance emitted after 600ms debounce',
  );

  // Bounded diagnostic history check (maxDiagnosticHistory = 12)
  assert(
    camRes.diagnosticHistory.length <= 12,
    'Diagnostic history stays bounded at <= maxDiagnosticHistory',
  );
}

// ---------------------------------------------------------------------------
// 4. Workout-Event Deduplication, Coexistence, Expiry & Read-Only Guarantee
// ---------------------------------------------------------------------------

function testWorkoutEventsAndReadOnlyGuarantee(): void {
  console.log('\n--- 4. Workout Events, Deduplication & Read-Only Guarantee ---');
  let now = 10_000;
  const workoutMgr = new WorkoutSessionManager({ clock: () => now });
  workoutMgr.createWorkout({
    name: 'Feedback Workout',
    exercises: [
      { exerciseId: ExerciseId.SQUAT, targetSets: 2, targetRepsPerSet: 3, restDurationSec: 20 },
    ],
  });
  const started = workoutMgr.startWorkout();
  const setStarted = workoutMgr.startSet(10);

  const engine = new FeedbackEngine({
    registry: createDefaultFeedbackRegistry(),
  });

  const reliableSquat = (reps: number) =>
    makeOutput({
      exerciseId: ExerciseId.SQUAT,
      reps,
      measurements: { torsoResult: { isReliable: true, cameraView: CameraView.SIDE } },
    });

  // Set started event coexists with persistent tracking.available
  const rSetStart = engine.evaluate({
    timestampMs: now,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 10,
    output: reliableSquat(0),
    outputTrackerGeneration: 10,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: setStarted.session,
    workoutStatus: setStarted.session!.status,
    workoutEvents: setStarted.event ? [setStarted.event] : [],
  });
  assertEqual(rSetStart.primaryMessage?.semanticId, 'tracking.available', 'Persistent tracking status visible');
  assertEqual(rSetStart.milestoneMessage?.semanticId, 'workout.set_started', 'Set started milestone coexists');

  // Reach target reps (3/3)
  now += 2000;
  const repRes = workoutMgr.ingestTrackerOutput(reliableSquat(3), 10);
  const rTarget1 = engine.evaluate({
    timestampMs: now,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 10,
    output: reliableSquat(3),
    outputTrackerGeneration: 10,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: repRes.session,
    workoutStatus: repRes.session!.status,
    workoutEvents: repRes.event ? [repRes.event] : [],
  });
  assertEqual(
    rTarget1.milestoneMessage?.semanticId,
    'workout.target_reached',
    'Target reached milestone emitted once',
  );
  assertEqual(
    rTarget1.newEvents.filter((e) => e.semanticId === 'workout.target_reached').length,
    1,
    'Target reached appears once in newEvents',
  );

  // Repeated React re-renders with same state must NOT re-emit target_reached
  now += 200;
  const rTargetDup = engine.evaluate({
    timestampMs: now,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 10,
    output: reliableSquat(3),
    outputTrackerGeneration: 10,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: repRes.session,
    workoutStatus: repRes.session!.status,
  });
  assertEqual(
    rTargetDup.newEvents.filter((e) => e.semanticId === 'workout.target_reached').length,
    0,
    'Repeated render does not re-emit target_reached',
  );

  // Verify expiry of timed milestone (maxDisplayDurationMs = 3500ms)
  now += 4000;
  const rExpired = engine.evaluate({
    timestampMs: now,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 10,
    output: reliableSquat(3),
    outputTrackerGeneration: 10,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: repRes.session,
    workoutStatus: repRes.session!.status,
  });
  assertEqual(rExpired.milestoneMessage, null, 'Expired target_reached milestone clears cleanly');

  // Verify feedback engine NEVER modified workout state or rep counts
  assertEqual(workoutMgr.getSession()?.status, WorkoutSessionStatus.ACTIVE_SET, 'Workout still ACTIVE_SET');
  assertEqual(workoutMgr.getSession()?.activeSet?.actualReps, 3, 'Workout rep count untouched by feedback engine');

  // Camera switch / app background reset invalidates live measurement messages
  engine.resetLiveFeedback('camera_switched', now + 100);
  const afterCamReset = engine.evaluate({
    timestampMs: now + 150,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 10,
    output: null,
    outputTrackerGeneration: 10,
    isPersonDetected: false,
    isStale: false,
    selectedSide: null,
    workoutSession: workoutMgr.getSession(),
    workoutStatus: workoutMgr.getSession()!.status,
  });
  assertEqual(afterCamReset.primaryMessage?.semanticId, 'tracking.no_person', 'Post-camera-switch evaluates cleanly');

  // Pause & resume workout events
  const paused = workoutMgr.pauseWorkout('user');
  const rPaused = engine.evaluate({
    timestampMs: now + 300,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 10,
    output: reliableSquat(3),
    outputTrackerGeneration: 10,
    isPersonDetected: true,
    isStale: false,
    selectedSide: null,
    workoutSession: paused.session,
    workoutStatus: paused.session!.status,
    workoutEvents: paused.event ? [paused.event] : [],
  });
  assertEqual(rPaused.milestoneMessage?.semanticId, 'workout.paused', 'Workout paused milestone emitted');

  assert(started.ok, 'Workout started cleanly');
}

function main(): void {
  console.log('====================================================');
  console.log('STEP 6.1.6 — Generic Exercise Feedback Engine Tests');
  console.log('====================================================');

  testRegistryAndCorrectiveApproval();
  testTrackingGatingAndPriority();
  testTemporalStabilizationAndExerciseRules();
  testWorkoutEventsAndReadOnlyGuarantee();

  console.log('\n====================================================');
  console.log(`Feedback Engine Tests Summary: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

main();
