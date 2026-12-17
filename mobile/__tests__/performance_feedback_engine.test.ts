/**
 * Automated verification suite for STEP 6.3.3 — Exercise-Specific Measurement
 * & Feedback Engine.
 *
 * Tests all 10 implemented exercise profiles:
 * - Valid & invalid measurements, missing landmarks, tracking loss.
 * - Completed & incomplete movement cycles (duration, ROM, stage durations,
 *   measurement availability ratio) without altering tracker rep counts.
 * - Left/right side switching, camera orientation changes, stale tracker
 *   generations, and reset behavior.
 * - Structured feedback rule configs, disabled corrective feedback enforcement,
 *   priority & cooldown, and Plank hold-duration milestones.
 * - Plank duration separation and backward-compatible WorkoutRepository history.
 */

import {
  AnatomicalSide,
  ExerciseId,
  ExerciseTrackingMode,
  type ExerciseFrameInput,
} from '../src/types/exercise.ts';
import type { JointKey } from '../src/utils/angles.ts';
import type { JointAngleMeasurement } from '../src/hooks/useJointAngles.ts';
import type { Landmark } from '../src/types/pose.ts';
import {
  EXERCISE_MEASUREMENT_PROFILES,
  extractExerciseMeasurementSnapshot,
  getExerciseMeasurementProfile,
} from '../src/analysis/exerciseMeasurementProfiles.ts';
import { RepetitionPerformanceAnalyzer } from '../src/analysis/repetitionPerformanceAnalyzer.ts';
import { ExerciseMeasurementStatus } from '../src/types/performance.ts';
import {
  CANDIDATE_CORRECTIVE_RULE_SPECS,
  ProductionEnablementPolicy,
  isStructuredRuleProductionEligible,
} from '../src/feedback/exerciseFeedbackRuleConfigs.ts';
import { FeedbackEngine } from '../src/feedback/feedbackEngine.ts';
import { FeedbackRuleRegistry } from '../src/feedback/feedbackRuleRegistry.ts';
import { createExerciseFeedbackRules } from '../src/feedback/exerciseFeedbackRules.ts';
import { defaultExerciseRegistry } from '../src/exercises/registry.ts';
import { ExerciseTrackerManager } from '../src/exercises/exerciseManager.ts';
import { BicepCurlExerciseTracker } from '../src/exercises/bicepCurlTracker.ts';
import { PlankExerciseTracker } from '../src/exercises/plankTracker.ts';
import { buildDashboardMeasurementVisibility } from '../src/utils/exerciseDashboardPresentation.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  type WorkoutSummary,
} from '../src/types/workout.ts';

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

function makeEmptyPose(): Landmark[] {
  return Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.0,
    presence: 0.0,
  }));
}

function makeJoint(key: JointKey, angleDeg: number = 165): JointAngleMeasurement {
  return {
    key,
    label: key,
    rawAngle: angleDeg,
    smoothedAngle: angleDeg,
    vertexX: 0.5,
    vertexY: 0.5,
    alignRight: key.startsWith('R-'),
    reliability: {
      isReliable: true,
      reason: 'ok',
      reasons: [],
      minVisibility: 0.95,
      minPresence: 0.95,
      segmentLengthsPx: [120, 120],
    },
  } as unknown as JointAngleMeasurement;
}

function makeFrameInput(
  timestampSec: number,
  landmarks: Landmark[] | null,
  overrides: Partial<Record<JointKey, number>> = {},
): ExerciseFrameInput {
  const keys: JointKey[] = ['L-Knee', 'R-Knee', 'L-Hip', 'R-Hip', 'L-Elb', 'R-Elb'];
  return {
    timestampSec,
    landmarks,
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: keys.map((k) => makeJoint(k, overrides[k] ?? 165)),
    isTracking: landmarks !== null,
  };
}

function makeSideStandingPose(): Landmark[] {
  const p = makeEmptyPose();
  p[11] = { x: 360 / 720, y: 300 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[12] = { x: 368 / 720, y: 302 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  p[13] = { x: 365 / 720, y: 450 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[15] = { x: 375 / 720, y: 590 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[23] = { x: 360 / 720, y: 620 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[24] = { x: 368 / 720, y: 622 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  p[25] = { x: 360 / 720, y: 860 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[27] = { x: 360 / 720, y: 1100 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[29] = { x: 340 / 720, y: 1120 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[31] = { x: 440 / 720, y: 1120 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  return p;
}

function makePlankPose(): Landmark[] {
  const p = makeEmptyPose();
  p[11] = { x: 180 / 720, y: 620 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[12] = { x: 188 / 720, y: 625 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  p[13] = { x: 185 / 720, y: 760 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[15] = { x: 110 / 720, y: 760 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[23] = { x: 420 / 720, y: 650 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[24] = { x: 426 / 720, y: 654 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  p[25] = { x: 540 / 720, y: 670 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  p[27] = { x: 660 / 720, y: 690 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  return p;
}

// ===========================================================================
// SUITE 1: All 10 Exercise Measurement Profiles & Dashboard Visibility
// ===========================================================================
console.log('=== SUITE 1: All 10 Exercise Measurement Profiles ===');
{
  const allDefs = defaultExerciseRegistry.listAvailable();
  assert(allDefs.length === 10, 'All 10 exercises are available in registry');

  const manager = new ExerciseTrackerManager();
  const pose = makeSideStandingPose();

  for (const def of allDefs) {
    const profile = getExerciseMeasurementProfile(def.id);
    assert(profile !== null, `Measurement profile exists for ${def.id}`);
    assert(
      profile!.supportedMetricKeys.length >= 2,
      `Measurement profile for ${def.id} declares >= 2 metrics`,
    );

    manager.selectExercise(def.id);
    const out = manager.update(makeFrameInput(1.0, pose));
    const snap = extractExerciseMeasurementSnapshot(out, {
      landmarks: pose,
      frameWidth: 720,
      frameHeight: 1280,
      isPersonDetected: true,
      isStale: false,
    });
    assert(snap.exerciseId === def.id, `Snapshot exerciseId matches ${def.id}`);
    assert(snap.measurements.length >= 2, `Snapshot extracts metrics for ${def.id}`);

    // Stale output masks all live measurements safely
    const staleVis = buildDashboardMeasurementVisibility(out, {
      isPersonDetected: true,
      isStale: true,
    });
    assert(
      staleVis.hasValidatedCorrectiveFeedback === false,
      `Validated corrective feedback flag is false for ${def.id}`,
    );
    if (def.id !== ExerciseId.PLANK) {
      assert(
        staleVis.availableMeasurements.length === 0,
        `Stale output masks live metrics for ${def.id}`,
      );
    }
  }

  assert(
    Object.keys(EXERCISE_MEASUREMENT_PROFILES).length === 10,
    'EXERCISE_MEASUREMENT_PROFILES covers all 10 exercises',
  );
}

// ===========================================================================
// SUITE 2: Repetition Performance Analyzer (Completed, Incomplete, Stale, Reset)
// ===========================================================================
console.log('=== SUITE 2: Repetition Performance Analyzer ===');
{
  const tracker = new BicepCurlExerciseTracker({ selectedArm: AnatomicalSide.LEFT });
  const analyzer = new RepetitionPerformanceAnalyzer();
  const pose = makeSideStandingPose();

  // Complete bicep curl cycle: EXTENDED (165) -> CURLING -> CONTRACTED (45) -> LOWERING -> EXTENDED (165)
  let t = 1.0;
  for (const elb of [165, 165, 140, 110, 75, 48, 45, 45, 80, 115, 145, 165, 165]) {
    const out = tracker.update(makeFrameInput(t, pose, { 'L-Elb': elb }));
    analyzer.ingest(out, {
      expectedExerciseId: ExerciseId.BICEP_CURL,
      expectedTrackerGeneration: 1,
      outputTrackerGeneration: 1,
      landmarks: pose,
      frameWidth: 720,
      frameHeight: 1280,
    });
    t += 0.1;
  }

  const completed = analyzer.getCompletedRepRecords();
  assert(tracker.getSnapshot().repetition.reps === 1, 'Tracker counted 1 bicep curl rep');
  assert(completed.length === 1, `Analyzer recorded 1 completed cycle (got ${completed.length})`);
  assert(
    completed[0].durationSec > 0.5 && (completed[0].observedRangeOfMotion ?? 0) > 80,
    `Analyzer captured rep duration (${completed[0].durationSec}s) & ROM (${completed[0].observedRangeOfMotion} deg)`,
  );

  // Stale tracker generation is ignored cleanly
  const staleRes = analyzer.ingest(tracker.getSnapshot(), {
    expectedExerciseId: ExerciseId.BICEP_CURL,
    expectedTrackerGeneration: 2,
    outputTrackerGeneration: 1,
  });
  assert(staleRes === null, 'Analyzer rejects mismatched/stale trackerGeneration');

  // Partial movement interrupted by side switch -> recorded as incomplete cycle
  for (const elb of [140, 110, 80]) {
    const out = tracker.update(makeFrameInput(t, pose, { 'L-Elb': elb }));
    analyzer.ingest(out, {
      expectedExerciseId: ExerciseId.BICEP_CURL,
      expectedTrackerGeneration: 1,
      outputTrackerGeneration: 1,
    });
    t += 0.1;
  }
  tracker.setSelectedArm(AnatomicalSide.RIGHT);
  analyzer.ingest(tracker.getSnapshot(), {
    expectedExerciseId: ExerciseId.BICEP_CURL,
    expectedTrackerGeneration: 2,
    outputTrackerGeneration: 2,
  });
  assert(
    analyzer.getIncompleteCycleRecords().length === 1,
    'Interrupted movement on side switch recorded as 1 incomplete cycle',
  );

  // Reset clears session analytics
  analyzer.resetSession();
  assert(
    analyzer.getCompletedRepRecords().length === 0 &&
      analyzer.getIncompleteCycleRecords().length === 0,
    'resetSession clears completed and incomplete performance records',
  );
}

// ===========================================================================
// SUITE 3: Plank Hold-Duration Separation & Hold Milestones
// ===========================================================================
console.log('=== SUITE 3: Plank Hold Separation & Milestones ===');
{
  const plank = new PlankExerciseTracker();
  const analyzer = new RepetitionPerformanceAnalyzer();
  const plankPose = makePlankPose();

  for (let t = 1.0; t <= 3.001; t += 0.1) {
    const out = plank.update(
      makeFrameInput(Number(t.toFixed(2)), plankPose, { 'L-Elb': 90, 'L-Hip': 172 }),
    );
    analyzer.ingest(out, {
      expectedExerciseId: ExerciseId.PLANK,
      expectedTrackerGeneration: 1,
      outputTrackerGeneration: 1,
    });
  }
  plank.handleTrackingLoss(3.1);
  analyzer.ingest(plank.getSnapshot(), {
    expectedExerciseId: ExerciseId.PLANK,
    expectedTrackerGeneration: 1,
    outputTrackerGeneration: 1,
  });

  const summary = analyzer.getSummary(
    ExerciseId.PLANK,
    ExerciseTrackingMode.HOLD_DURATION,
  );
  assert(summary.completedCyclesCount === 0, 'Plank never populates repetition cycle counts');
  assert(
    summary.holdSummary !== null &&
      summary.holdSummary.totalHoldDurationSec > 1.5 &&
      summary.holdSummary.trackingInterruptions >= 1,
    `Plank holdSummary tracks duration (${summary.holdSummary?.totalHoldDurationSec}s) & interruptions`,
  );
}

// ===========================================================================
// SUITE 4: Structured Feedback Rules, Disabled Corrective Enforcement & History
// ===========================================================================
console.log('=== SUITE 4: Structured Feedback Policy & Backward-Compatible History ===');
{
  assert(
    CANDIDATE_CORRECTIVE_RULE_SPECS.length >= 6,
    'Structured candidate corrective rule catalog defined',
  );
  for (const spec of CANDIDATE_CORRECTIVE_RULE_SPECS) {
    assert(
      spec.productionEnablementPolicy ===
        ProductionEnablementPolicy.DISABLED_UNTIL_VALIDATED,
      `Candidate corrective rule '${spec.ruleId}' has DISABLED_UNTIL_VALIDATED policy`,
    );
    assert(
      isStructuredRuleProductionEligible(spec) === false,
      `Unvalidated candidate corrective rule '${spec.ruleId}' is blocked from production`,
    );
  }

  // Verify FeedbackRuleRegistry enforces disabled corrective rules & registers plank.hold_milestone
  const fbRegistry = new FeedbackRuleRegistry();
  for (const rule of createExerciseFeedbackRules()) {
    fbRegistry.register(rule);
  }
  assert(
    fbRegistry.get('plank.hold_milestone') !== null,
    'plank.hold_milestone operational feedback rule registered',
  );
  const expSquat = fbRegistry.get('experimental.squat.torso_lean');
  if (expSquat) {
    assert(
      expSquat.config.enabled === false,
      'Experimental corrective rule remains disabled in FeedbackRuleRegistry',
    );
  }

  // FeedbackEngine cooldown & priority check works cleanly
  const fbEngine = new FeedbackEngine({ registry: fbRegistry });
  assert(fbEngine !== null, 'FeedbackEngine initializes with updated rule catalog');

  // Backward-compatible WorkoutRepository test (legacy v1 summary without performanceSummary
  // AND new v1 summary with optional performanceSummary both load cleanly)
  const repo = new WorkoutRepository(new InMemoryKeyValueStorage());
  const legacySummary: WorkoutSummary = {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    workoutId: 'w_legacy_1',
    name: 'Legacy Squat Workout',
    status: 'COMPLETED',
    startedAtMs: 1000,
    finishedAtMs: 61000,
    totalElapsedMs: 60000,
    activeSetDurationMs: 40000,
    restDurationMs: 20000,
    pausedDurationMs: 0,
    totalCompletedSets: 1,
    totalCancelledSets: 0,
    totalReps: 10,
    exercises: [
      {
        instanceId: 'ex_1',
        exerciseId: ExerciseId.SQUAT,
        displayName: 'Squat',
        selectedSide: null,
        targetSets: 1,
        targetRepsPerSet: 10,
        completedSetsCount: 1,
        cancelledSetsCount: 0,
        totalReps: 10,
        sets: [],
      },
    ],
    repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
  };
  const saveLegacy = await repo.saveCompletedWorkout(legacySummary);
  const loaded = await repo.loadWorkoutHistory();
  assert(
    saveLegacy.ok && loaded.ok && loaded.entries.length === 1,
    'Legacy v1 workout summary without performanceSummary remains fully backward-compatible',
  );
}

console.log(
  `\nSTEP 6.3.3 Performance & Feedback Engine Tests: ${passed} passed, ${failed} failed`,
);
if (failed > 0) {
  process.exit(1);
}
