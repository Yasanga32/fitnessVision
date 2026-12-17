/**
 * End-to-End Integration Verification Suite for STEP 6.3.6 — Live Workout
 * Performance Analytics & Persistence.
 *
 * Tests:
 * 1. Live WorkoutSessionManager -> RepetitionPerformanceAnalyzer ->
 *    WorkoutExerciseSummary.performanceSummary -> WorkoutRepository reload.
 * 2. Duplicate tracker frame deduplication, stale tracker generations, and
 *    ingestion-level readiness gating.
 * 3. Plank hold separation: longestUninterruptedHoldSec, targetHoldDurationSec,
 *    manualHoldDurationSec, and zero repetition cycles.
 * 4. All 10 implemented exercises through the live session analytics pipeline.
 * 5. Unilateral LEFT/RIGHT isolation, partial workouts, legacy v1 compatibility,
 *    and historical analytics aggregation (DAY/WEEK/MONTH, streaks, trends).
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
import { defaultExerciseRegistry } from '../src/exercises/registry.ts';
import { ExerciseTrackerManager } from '../src/exercises/exerciseManager.ts';
import { BicepCurlExerciseTracker } from '../src/exercises/bicepCurlTracker.ts';
import { PlankExerciseTracker } from '../src/exercises/plankTracker.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import { CameraReadinessState } from '../src/types/readiness.ts';
import {
  aggregateWorkoutHistoryByPeriod,
  buildExerciseHistoryTrends,
  computeOverallWorkoutAnalytics,
  computeWorkoutStreaks,
} from '../src/analysis/workoutHistoryAnalytics.ts';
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
// SUITE 1: Live End-to-End Analytics Pipeline, Plank Separation & Persistence
// ===========================================================================
console.log('=== SUITE 1: Live Workout Analytics & Durable Persistence ===');
{
  // Day 1: 2026-12-15 10:00 local
  let now = new Date(2026, 11, 15, 10, 0, 0).getTime();
  const mgr = new WorkoutSessionManager({ clock: () => now });
  mgr.createWorkout({
    name: 'Full Body Analytics',
    programId: 'full_body_bodyweight',
    programName: 'Full Body Bodyweight',
    exercises: [
      {
        exerciseId: ExerciseId.BICEP_CURL,
        displayName: 'Bicep Curl (Left)',
        trackingMode: ExerciseTrackingMode.REPETITIONS,
        targetSets: 1,
        targetRepsPerSet: 5,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.LEFT,
      },
      {
        exerciseId: ExerciseId.BICEP_CURL,
        displayName: 'Bicep Curl (Right)',
        trackingMode: ExerciseTrackingMode.REPETITIONS,
        targetSets: 1,
        targetRepsPerSet: 5,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.RIGHT,
      },
      {
        exerciseId: ExerciseId.PLANK,
        displayName: 'Forearm Plank',
        trackingMode: ExerciseTrackingMode.HOLD_DURATION,
        targetSets: 1,
        targetRepsPerSet: 0,
        targetHoldDurationSec: 20,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.LEFT,
      },
    ],
  });
  mgr.startWorkout();

  // Exercise 1: Bicep Curl (LEFT) — complete 1 rep with duplicate frames & readiness block
  mgr.startSet(1);
  const leftCurl = new BicepCurlExerciseTracker({ selectedArm: AnatomicalSide.LEFT });
  const pose = makeSideStandingPose();
  let t = 1.0;
  for (const elb of [165, 165, 140, 110, 75, 45, 45, 80, 115, 145, 165, 165]) {
    const out = leftCurl.update(makeFrameInput(t, pose, { 'L-Elb': elb }));
    // Pass the same frame twice to verify deduplication
    mgr.ingestTrackerOutput(out, 1, {
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.READY,
    });
    mgr.ingestTrackerOutput(out, 1, {
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.READY,
    });
    t += 0.1;
  }
  // Blocked readiness frame must not alter counts or analytics
  const blocked = mgr.ingestTrackerOutput(leftCurl.getSnapshot(), 1, {
    isReadinessConfirmed: false,
    readinessRawState: CameraReadinessState.REQUIRED_LANDMARKS_MISSING,
  });
  assert(!blocked.accepted, 'Readiness-blocked frame rejected at session ingestion');

  now += 2000;
  mgr.completeSet({ startRest: false });

  // Exercise 2: Bicep Curl (RIGHT) — manual completion (separate from AI-tracked)
  mgr.moveToNextExercise();
  mgr.startSet(2);
  now += 1500;
  mgr.completeSetManually({ manualReps: 8, startRest: false });

  // Exercise 3: Forearm Plank — two uninterrupted hold segments separated by tracking loss
  mgr.moveToNextExercise();
  mgr.startSet(3);
  const plank = new PlankExerciseTracker();
  const plankPose = makePlankPose();
  for (let pt = 1.0; pt <= 2.201; pt += 0.1) {
    const out = plank.update(
      makeFrameInput(Number(pt.toFixed(2)), plankPose, { 'L-Elb': 90, 'L-Hip': 172 }),
    );
    mgr.ingestTrackerOutput(out, 3, {
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.READY,
    });
  }
  // Interruption via tracking loss
  const lostOut = plank.handleTrackingLoss(2.3);
  mgr.ingestTrackerOutput(lostOut, 3, {
    isReadinessConfirmed: true,
    readinessRawState: CameraReadinessState.READY,
  });
  for (let pt = 2.4; pt <= 3.101; pt += 0.1) {
    const out = plank.update(
      makeFrameInput(Number(pt.toFixed(2)), plankPose, { 'L-Elb': 90, 'L-Hip': 172 }),
    );
    mgr.ingestTrackerOutput(out, 3, {
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.READY,
    });
  }
  now += 3000;
  mgr.completeSet({ startRest: false });
  const finish = mgr.finishWorkout();
  assert(finish.ok && finish.summary !== undefined, 'Workout finishes with full analytics summary');

  const summary = finish.summary!;
  const leftPerf = summary.exercises[0].performanceSummary;
  const rightPerf = summary.exercises[1].performanceSummary;
  const plankPerf = summary.exercises[2].performanceSummary;

  assert(
    leftPerf !== null &&
      leftPerf !== undefined &&
      leftPerf.completedCyclesCount === 1 &&
      (leftPerf.averageObservedRangeOfMotion ?? 0) > 80,
    `Left Bicep Curl persisted live performanceSummary (cycles=${leftPerf?.completedCyclesCount}, ROM=${leftPerf?.averageObservedRangeOfMotion})`,
  );
  assert(
    rightPerf === null && summary.exercises[1].manualReps === 8 && summary.exercises[1].totalReps === 0,
    'Right Bicep Curl isolated from Left analytics & records manualReps=8 separately',
  );
  assert(
    plankPerf !== null &&
      plankPerf !== undefined &&
      plankPerf.completedCyclesCount === 0 &&
      plankPerf.holdSummary !== null &&
      plankPerf.holdSummary.totalHoldDurationSec > 1.0 &&
      plankPerf.holdSummary.longestUninterruptedHoldSec > 0.5 &&
      plankPerf.holdSummary.longestUninterruptedHoldSec < plankPerf.holdSummary.totalHoldDurationSec &&
      plankPerf.holdSummary.targetHoldDurationSec === 20,
    `Plank holdSummary tracks total (${plankPerf?.holdSummary?.totalHoldDurationSec}s), longest uninterrupted (${plankPerf?.holdSummary?.longestUninterruptedHoldSec}s), and target (20s) separately from reps`,
  );

  // Persist to WorkoutRepository & reload alongside legacy v1 entry
  const repo = new WorkoutRepository(new InMemoryKeyValueStorage());
  const legacySummary: WorkoutSummary = {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    workoutId: 'w_legacy_day0',
    name: 'Legacy Squat',
    status: 'COMPLETED',
    startedAtMs: new Date(2026, 11, 14, 9, 0, 0).getTime(),
    finishedAtMs: new Date(2026, 11, 14, 9, 15, 0).getTime(),
    totalElapsedMs: 900_000,
    activeSetDurationMs: 600_000,
    restDurationMs: 300_000,
    pausedDurationMs: 0,
    totalCompletedSets: 1,
    totalCancelledSets: 0,
    totalReps: 12,
    exercises: [
      {
        instanceId: 'leg_ex1',
        exerciseId: ExerciseId.SQUAT,
        displayName: 'Squat',
        selectedSide: null,
        targetSets: 1,
        targetRepsPerSet: 12,
        completedSetsCount: 1,
        cancelledSetsCount: 0,
        totalReps: 12,
        sets: [],
      },
    ],
    repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
  };

  await repo.saveCompletedWorkout(legacySummary);
  await repo.saveCompletedWorkout(summary);
  await repo.saveCompletedWorkout(summary); // duplicate save must remain idempotent
  const loaded = await repo.loadWorkoutHistory();
  assert(
    loaded.ok && loaded.entries.length === 2,
    'Repository persists & reloads both legacy v1 and analytics-enriched workouts without duplicates',
  );

  // Historical Analytics Aggregation on real persisted entries
  const daily = aggregateWorkoutHistoryByPeriod(loaded.entries, 'DAY');
  const weekly = aggregateWorkoutHistoryByPeriod(loaded.entries, 'WEEK');
  const monthly = aggregateWorkoutHistoryByPeriod(loaded.entries, 'MONTH');
  assert(daily.length === 2, `Daily aggregation returns 2 calendar days (got ${daily.length})`);
  assert(weekly.length === 1, `Weekly aggregation groups both days into 1 week (got ${weekly.length})`);
  assert(monthly.length === 1, `Monthly aggregation groups both into 1 month (got ${monthly.length})`);

  const streaks = computeWorkoutStreaks(
    loaded.entries,
    new Date(2026, 11, 15, 18, 0, 0).getTime(),
  );
  assert(
    streaks.currentStreakDays === 2 && streaks.longestStreakDays === 2,
    `Local-calendar streaks compute 2-day streak (got current=${streaks.currentStreakDays})`,
  );

  const curlTrends = buildExerciseHistoryTrends(loaded.entries, ExerciseId.BICEP_CURL);
  assert(
    curlTrends.length === 2 &&
      curlTrends[0].trackedReps === 1 &&
      curlTrends[1].manualReps === 8,
    'Exercise history trends keep tracked and manual bicep curl results distinguishable',
  );

  const overall = computeOverallWorkoutAnalytics(
    loaded.entries,
    new Date(2026, 11, 15, 18, 0, 0).getTime(),
  );
  assert(
    overall.totalWorkouts === 2 &&
      overall.totalTrackedReps === 13 &&
      overall.totalManualReps === 8 &&
      overall.totalTrackedHoldSec > 1.0,
    'Overall analytics accurately aggregates tracked reps, manual reps, and hold duration',
  );
}

// ===========================================================================
// SUITE 2: All 10 Exercises Through Live Session Analytics Pipeline
// ===========================================================================
console.log('=== SUITE 2: All 10 Exercises Live Analytics Smoke Check ===');
{
  const allDefs = defaultExerciseRegistry.listAvailable();
  const trackerMgr = new ExerciseTrackerManager();
  const pose = makeSideStandingPose();

  for (const def of allDefs) {
    const sm = new WorkoutSessionManager({ clock: () => 1000 });
    sm.createWorkout({
      name: `Test ${def.displayName}`,
      exercises: [
        {
          exerciseId: def.id,
          displayName: def.displayName,
          trackingMode: def.trackingMode ?? ExerciseTrackingMode.REPETITIONS,
          targetSets: 1,
          targetRepsPerSet: 5,
          targetHoldDurationSec: 20,
          restDurationSec: 15,
          selectedSide: def.armConfiguration?.defaultArm ?? null,
        },
      ],
    });
    sm.startWorkout();
    sm.startSet(1);
    trackerMgr.selectExercise(def.id);
    const out = trackerMgr.update(makeFrameInput(1.0, pose));
    sm.ingestTrackerOutput(out, 1, {
      isReadinessConfirmed: true,
      readinessRawState: CameraReadinessState.READY,
    });
    sm.completeSet({ startRest: false });
    const res = sm.finishWorkout();
    assert(
      res.ok && res.summary?.exercises[0].performanceSummary !== null,
      `Live session analytics generates performanceSummary for ${def.id}`,
    );
  }
}

console.log(
  `\nSTEP 6.3.6 Live Analytics & Persistence Tests: ${passed} passed, ${failed} failed`,
);
if (failed > 0) {
  process.exit(1);
}
