/**
 * Automated verification suite for STEP 6.3.2 — Home Workout Exercise
 * Expansion: Batch 3 (Standing Dumbbell Shoulder Press & Lateral Raise).
 *
 * Covers:
 * 1. Shoulder Press: complete cycles (LOWERED -> PRESSING -> EXTENDED ->
 *    LOWERING -> LOWERED), partial presses, static overhead posture, invalid
 *    landmarks, left/right side switching, camera switching, frame gaps,
 *    tracking loss, reset behavior & smoothing state isolation.
 * 2. Lateral Raise: complete cycles (LOWERED -> RAISING -> RAISED -> LOWERING
 *    -> LOWERED), partial raises, static raised posture, bent-elbow rejection,
 *    side-view front-recommendation, invalid landmarks, left/right side
 *    switching, camera switching, frame gaps, tracking loss & reset behavior.
 * 3. Full 10-exercise registry availability, ExerciseTrackerManager switching,
 *    multi-exercise workout integration (preserving Plank HOLD_DURATION
 *    separation), durable WorkoutRepository round-trip, dashboard view-models,
 *    and operational feedback rules.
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
import {
  ShoulderPressExerciseTracker,
  isShoulderPressExerciseOutput,
} from '../src/exercises/shoulderPressTracker.ts';
import { ShoulderPressStage } from '../src/utils/shoulderPressStage.ts';
import { ShoulderPressEligibilityStatus } from '../src/utils/shoulderPressMetrics.ts';
import {
  LateralRaiseExerciseTracker,
  isLateralRaiseExerciseOutput,
} from '../src/exercises/lateralRaiseTracker.ts';
import { LateralRaiseStage } from '../src/utils/lateralRaiseStage.ts';
import { LateralRaiseEligibilityStatus } from '../src/utils/lateralRaiseMetrics.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import { buildExerciseDashboardViewModel } from '../src/utils/exerciseDashboardPresentation.ts';
import { FeedbackEngine } from '../src/feedback/feedbackEngine.ts';
import { FeedbackRuleRegistry } from '../src/feedback/feedbackRuleRegistry.ts';
import { createExerciseFeedbackRules } from '../src/feedback/exerciseFeedbackRules.ts';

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

function makeJoint(
  key: JointKey,
  angleDeg: number | null = 165,
  isReliable: boolean = true,
): JointAngleMeasurement {
  const ok = isReliable && angleDeg !== null;
  return {
    key,
    label: key,
    rawAngle: angleDeg,
    smoothedAngle: angleDeg,
    vertexX: 0.5,
    vertexY: 0.5,
    alignRight: key.startsWith('R-'),
    reliability: {
      isReliable: ok,
      reason: ok ? 'ok' : 'unreliable',
      reasons: ok ? [] : ['unreliable'],
      minVisibility: ok ? 0.95 : 0.0,
      minPresence: ok ? 0.95 : 0.0,
      segmentLengthsPx: ok ? [120, 120] : [0, 0],
    },
  } as unknown as JointAngleMeasurement;
}

function makeFrameInput(
  timestampSec: number,
  landmarks: Landmark[] | null,
  overrides: Partial<Record<JointKey, number | null>> = {},
): ExerciseFrameInput {
  const keys: JointKey[] = ['L-Knee', 'R-Knee', 'L-Hip', 'R-Hip', 'L-Elb', 'R-Elb'];
  return {
    timestampSec,
    landmarks,
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: keys.map((k) => {
      const val = k in overrides ? (overrides[k] ?? null) : 165;
      return makeJoint(k, val, val !== null);
    }),
    isTracking: landmarks !== null,
  };
}

/**
 * Front-view standing arm pose in 720x1280 frame.
 * - `upperArmDeg`: angle from downward torso (0 = straight down, 90 = horizontal, 165 = overhead).
 * - `wristHeightRatio`: `(shY - wrY) / torsoLen` (positive = wrist above shoulder).
 */
function makeUpperBodyPose(
  upperArmDeg: number,
  wristHeightRatio: number,
  options: {
    side?: AnatomicalSide;
    sideView?: boolean;
    hideWrist?: boolean;
  } = {},
): Landmark[] {
  const pose = makeEmptyPose();
  const side = options.side ?? AnatomicalSide.LEFT;
  const isLeft = side === AnatomicalSide.LEFT;
  const shIdx = isLeft ? 11 : 12;
  const oppShIdx = isLeft ? 12 : 11;
  const elIdx = isLeft ? 13 : 14;
  const wrIdx = isLeft ? 15 : 16;
  const hipIdx = isLeft ? 23 : 24;
  const oppHipIdx = isLeft ? 24 : 23;

  const shHalf = options.sideView ? 12 : 95;
  const cx = 360;
  const shY = 360;
  const torsoLen = 300;
  const hipY = shY + torsoLen;
  const dir = isLeft ? 1 : -1;
  const shX = cx + dir * shHalf;
  const oppShX = cx - dir * shHalf;

  pose[shIdx] = { x: shX / 720, y: shY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[oppShIdx] = { x: oppShX / 720, y: shY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[hipIdx] = { x: shX / 720, y: hipY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[oppHipIdx] = { x: oppShX / 720, y: hipY / 1280, z: 0, visibility: 0.95, presence: 0.95 };

  const upperLen = 140;
  const rad = (upperArmDeg * Math.PI) / 180;
  const elX = shX + dir * Math.sin(rad) * upperLen;
  const elY = shY + Math.cos(rad) * upperLen;
  pose[elIdx] = { x: elX / 720, y: elY / 1280, z: 0, visibility: 0.95, presence: 0.95 };

  if (!options.hideWrist) {
    const wrX = elX + dir * 30;
    const wrY = shY - wristHeightRatio * torsoLen;
    pose[wrIdx] = { x: wrX / 720, y: wrY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  }
  return pose;
}

// ===========================================================================
// SUITE 1: Standing Dumbbell Shoulder Press Tracker
// ===========================================================================
console.log('=== SUITE 1: Standing Dumbbell Shoulder Press ===');
{
  const tracker = new ShoulderPressExerciseTracker({ smoothingAlpha: 1.0 });

  // Missing wrist landmark -> CANNOT_ASSESS
  const missingWrist = tracker.update(
    makeFrameInput(0.5, makeUpperBodyPose(85, 0.2, { hideWrist: true }), { 'L-Elb': 95 }),
  );
  assert(
    missingWrist.measurements.positionEligibility.status ===
      ShoulderPressEligibilityStatus.CANNOT_ASSESS,
    'Missing wrist landmark yields CANNOT_ASSESS for shoulder press',
  );

  // Static overhead EXTENDED at start does NOT arm or count a rep
  let t = 1.0;
  for (const [arm, wrH, elb] of [
    [160, 0.72, 168],
    [160, 0.72, 168],
    [120, 0.40, 130],
    [85, 0.20, 95],
  ]) {
    const out = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, wrH), { 'L-Elb': elb }),
    );
    assert(out.repetition.reps === 0, `Static overhead press does not count rep (elb=${elb})`);
    t += 0.1;
  }

  // Complete cycle: LOWERED -> PRESSING -> EXTENDED -> LOWERING -> LOWERED
  let last = tracker.getSnapshot();
  const pressCycle: [number, number, number][] = [
    [85, 0.20, 95],
    [85, 0.20, 95],
    [115, 0.44, 130],
    [140, 0.60, 155],
    [160, 0.72, 168],
    [160, 0.72, 168],
    [125, 0.42, 135],
    [95, 0.25, 105],
    [85, 0.20, 95],
  ];
  for (const [arm, wrH, elb] of pressCycle) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, wrH), { 'L-Elb': elb }),
    );
    t += 0.1;
  }
  assert(last.repetition.reps === 1, `Complete shoulder press counts 1 rep (got ${last.repetition.reps})`);
  assert(last.stage.stage === ShoulderPressStage.LOWERED, 'Shoulder press returns to LOWERED');

  // Partial press (stops at elbow 135, wrist 0.46, never reaches EXTENDED) -> still 1 rep
  for (const [arm, wrH, elb] of [
    [105, 0.38, 125],
    [120, 0.46, 135],
    [100, 0.30, 110],
    [85, 0.20, 95],
  ]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, wrH), { 'L-Elb': elb }),
    );
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Partial shoulder press does not increment rep count');

  // Side switch mid-rep aborts cycle, resets smoother & preserves completed rep
  for (const [arm, wrH, elb] of [
    [120, 0.45, 132],
    [158, 0.70, 166],
  ]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, wrH), { 'L-Elb': elb }),
    );
    t += 0.1;
  }
  tracker.setSelectedSide(AnatomicalSide.RIGHT);
  assert(tracker.getSelectedSide() === AnatomicalSide.RIGHT, 'Shoulder press switched to RIGHT');
  for (const [arm, wrH, elb] of [
    [120, 0.40, 130],
    [85, 0.20, 95],
  ]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, wrH, { side: AnatomicalSide.RIGHT }), {
        'R-Elb': elb,
      }),
    );
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Side switch mid-rep preserves reps=1 & aborts disconnected segment');

  // Tracking loss & frame gap > 0.50s abort in-progress rep
  for (const [arm, wrH, elb] of [
    [120, 0.45, 132],
    [158, 0.70, 166],
  ]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, wrH, { side: AnatomicalSide.RIGHT }), {
        'R-Elb': elb,
      }),
    );
    t += 0.1;
  }
  const lost = tracker.handleTrackingLoss(t);
  assert(lost.repetition.reps === 1 && !lost.repetition.isInProgress, 'Tracking loss preserves reps=1');

  // Camera switch preserves reps; resetReps clears to 0
  tracker.resetInProgressRep();
  assert(tracker.getSnapshot().repetition.reps === 1, 'Camera switch preserves shoulder press reps');
  tracker.resetReps();
  assert(tracker.getSnapshot().repetition.reps === 0, 'resetReps clears shoulder press reps to 0');

  // Smoothing state isolation check (alpha = 0.4)
  const smoothTracker = new ShoulderPressExerciseTracker({ smoothingAlpha: 0.4 });
  smoothTracker.update(makeFrameInput(1.0, makeUpperBodyPose(160, 0.72), { 'L-Elb': 168 }));
  smoothTracker.resetInProgressRep(); // clears smoother
  const freshAfterReset = smoothTracker.update(
    makeFrameInput(1.1, makeUpperBodyPose(85, 0.20), { 'L-Elb': 95 }),
  );
  assert(
    Math.abs((freshAfterReset.measurements.wristRelativeHeightRatio ?? 0) - 0.2) < 0.02,
    'Smoothing state resets cleanly on camera switch / resetInProgressRep',
  );
}

// ===========================================================================
// SUITE 2: Standing Dumbbell Lateral Raise Tracker
// ===========================================================================
console.log('=== SUITE 2: Standing Dumbbell Lateral Raise ===');
{
  const tracker = new LateralRaiseExerciseTracker({ smoothingAlpha: 1.0 });

  // Side view -> CANNOT_ASSESS with isFrontViewRecommended=true
  const sideOut = tracker.update(
    makeFrameInput(0.5, makeUpperBodyPose(20, -0.3, { sideView: true }), { 'L-Elb': 165 }),
  );
  assert(
    sideOut.measurements.isFrontViewRecommended === true &&
      sideOut.measurements.positionEligibility.status ===
        LateralRaiseEligibilityStatus.CANNOT_ASSESS,
    'Side view flags isFrontViewRecommended=true for lateral raise',
  );

  // Deeply bent elbow (85 deg < 120 deg) -> NOT_ELIGIBLE
  const bentOut = tracker.update(
    makeFrameInput(0.6, makeUpperBodyPose(60, -0.1), { 'L-Elb': 85 }),
  );
  assert(
    bentOut.measurements.positionEligibility.status ===
      LateralRaiseEligibilityStatus.NOT_ELIGIBLE,
    'Deeply flexed elbow rejected as NOT_ELIGIBLE for lateral raise',
  );

  // Static raised arm at start does NOT count a rep
  let t = 1.0;
  for (const arm of [88, 88, 88, 55, 20]) {
    const out = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, 0.0), { 'L-Elb': 165 }),
    );
    assert(out.repetition.reps === 0, `Static raised lateral arm does not count rep (arm=${arm})`);
    t += 0.1;
  }

  // Complete cycle: LOWERED -> RAISING -> RAISED -> LOWERING -> LOWERED
  let last = tracker.getSnapshot();
  for (const arm of [18, 18, 42, 62, 82, 88, 88, 60, 40, 22, 18]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, 0.0), { 'L-Elb': 165 }),
    );
    t += 0.1;
  }
  assert(last.repetition.reps === 1, `Complete lateral raise counts 1 rep (got ${last.repetition.reps})`);
  assert(last.stage.stage === LateralRaiseStage.LOWERED, 'Lateral raise returns to LOWERED');

  // Partial raise (reaches 62 deg < 75 deg RAISED) -> still 1 rep
  for (const arm of [40, 58, 62, 42, 20, 18]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, 0.0), { 'L-Elb': 165 }),
    );
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Partial lateral raise does not increment rep count');

  // Side switch mid-rep aborts cycle & preserves completed rep
  for (const arm of [45, 78, 86]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, 0.0), { 'L-Elb': 165 }),
    );
    t += 0.1;
  }
  tracker.setSelectedSide(AnatomicalSide.RIGHT);
  for (const arm of [55, 20, 18]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, 0.0, { side: AnatomicalSide.RIGHT }), {
        'R-Elb': 165,
      }),
    );
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Side switch mid-rep preserves lateral raise reps=1');

  // Timestamp gap > 0.50s aborts in-progress rep
  for (const arm of [45, 82, 86]) {
    last = tracker.update(
      makeFrameInput(t, makeUpperBodyPose(arm, 0.0, { side: AnatomicalSide.RIGHT }), {
        'R-Elb': 165,
      }),
    );
    t += 0.1;
  }
  t += 1.0; // > 0.50s gap
  last = tracker.update(
    makeFrameInput(t, makeUpperBodyPose(18, 0.0, { side: AnatomicalSide.RIGHT }), {
      'R-Elb': 165,
    }),
  );
  assert(last.repetition.reps === 1, 'Timestamp gap aborts disconnected lateral raise rep');

  // Tracking loss & reset
  const lost = tracker.handleTrackingLoss(t + 0.1);
  assert(lost.repetition.reps === 1 && !lost.repetition.isInProgress, 'Tracking loss preserves lateral raise reps=1');
  tracker.resetReps();
  assert(tracker.getSnapshot().repetition.reps === 0, 'resetReps clears lateral raise reps to 0');
}

// ===========================================================================
// SUITE 3: 10-Exercise Registry, Multi-Exercise Workout & Feedback Integration
// ===========================================================================
console.log('=== SUITE 3: 10-Exercise Library & Full App Integration ===');
{
  const all = defaultExerciseRegistry.listAll();
  const avail = defaultExerciseRegistry.listAvailable();
  assert(all.length === 10, `Registry contains all 10 exercises (got ${all.length})`);
  assert(avail.length === 10, `All 10 exercises are implemented (got ${avail.length})`);
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.SHOULDER_PRESS), 'Shoulder Press is available');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.LATERAL_RAISE), 'Lateral Raise is available');

  const manager = new ExerciseTrackerManager();
  assert(manager.selectExercise(ExerciseId.SHOULDER_PRESS).isSupported, 'Manager selects Shoulder Press');
  assert(manager.setActiveSide(AnatomicalSide.RIGHT), 'Manager switches Shoulder Press to RIGHT');
  assert(manager.selectExercise(ExerciseId.LATERAL_RAISE).isSupported, 'Manager selects Lateral Raise');
  assert(manager.getActiveSide() === AnatomicalSide.LEFT, 'Lateral Raise defaults cleanly to LEFT');
  assert(manager.selectExercise(ExerciseId.PLANK).isSupported, 'Manager switches cleanly to Plank');

  // Multi-exercise workout combining Shoulder Press (REPETITIONS) + Plank (HOLD_DURATION)
  let now = 30_000;
  const sessionMgr = new WorkoutSessionManager({ clock: () => now });
  sessionMgr.createWorkout({
    name: 'Upper Body & Core',
    exercises: [
      {
        exerciseId: ExerciseId.SHOULDER_PRESS,
        displayName: 'Shoulder Press',
        trackingMode: ExerciseTrackingMode.REPETITIONS,
        targetSets: 1,
        targetRepsPerSet: 5,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.LEFT,
      },
      {
        exerciseId: ExerciseId.LATERAL_RAISE,
        displayName: 'Lateral Raise',
        trackingMode: ExerciseTrackingMode.REPETITIONS,
        targetSets: 1,
        targetRepsPerSet: 5,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.LEFT,
      },
    ],
  });
  sessionMgr.startWorkout();
  sessionMgr.startSet(1);

  const sp = new ShoulderPressExerciseTracker({ smoothingAlpha: 1.0 });
  let t = 1.0;
  for (const [arm, wrH, elb] of [
    [85, 0.2, 95],
    [85, 0.2, 95],
    [120, 0.45, 132],
    [160, 0.72, 168],
    [120, 0.40, 130],
    [85, 0.2, 95],
  ]) {
    const out = sp.update(makeFrameInput(t, makeUpperBodyPose(arm, wrH), { 'L-Elb': elb }));
    sessionMgr.ingestTrackerOutput(out, 1);
    t += 0.1;
  }
  now += 2000;
  sessionMgr.completeSet();
  sessionMgr.skipRest();
  sessionMgr.moveToNextExercise();
  sessionMgr.startSet(2);

  const lr = new LateralRaiseExerciseTracker({ smoothingAlpha: 1.0 });
  for (const arm of [18, 18, 45, 84, 50, 18]) {
    const out = lr.update(makeFrameInput(t, makeUpperBodyPose(arm, 0.0), { 'L-Elb': 165 }));
    sessionMgr.ingestTrackerOutput(out, 2);
    t += 0.1;
  }
  now += 2000;
  sessionMgr.completeSet();
  const finish = sessionMgr.finishWorkout();
  assert(
    finish.ok && finish.summary?.totalReps === 2 && (finish.summary?.totalHoldDurationSec ?? 0) === 0,
    `Multi-exercise workout records 2 reps & 0 hold seconds (got reps=${finish.summary?.totalReps})`,
  );

  // Durable repository round-trip
  const repo = new WorkoutRepository(new InMemoryKeyValueStorage());
  await repo.saveCompletedWorkout(finish.summary!);
  const reloaded = await repo.loadWorkoutHistory();
  assert(
    reloaded.ok && reloaded.entries.length === 1 && reloaded.entries[0].summary.totalReps === 2,
    'Batch 3 workout persists & reloads cleanly from WorkoutRepository',
  );

  // Dashboard view-models
  const spVm = buildExerciseDashboardViewModel(sp.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
  });
  const lrVm = buildExerciseDashboardViewModel(lr.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
  });
  assert(
    spVm.kind === 'shoulder_press' && isShoulderPressExerciseOutput(sp.getSnapshot()),
    'Dashboard builds shoulder_press view-model',
  );
  assert(
    lrVm.kind === 'lateral_raise' && isLateralRaiseExerciseOutput(lr.getSnapshot()),
    'Dashboard builds lateral_raise view-model',
  );

  // Operational feedback rules
  const fbRegistry = new FeedbackRuleRegistry();
  for (const rule of createExerciseFeedbackRules()) {
    fbRegistry.register(rule);
  }
  assert(
    fbRegistry.get('shoulder_press.position_unavailable') !== null &&
      fbRegistry.get('shoulder_press.cycle_completed') !== null &&
      fbRegistry.get('lateral_raise.front_view_recommended') !== null &&
      fbRegistry.get('lateral_raise.cycle_completed') !== null,
    'All Batch 3 operational feedback rules registered',
  );
  const fbEngine = new FeedbackEngine({ registry: fbRegistry });
  const evalRes = fbEngine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.SHOULDER_PRESS,
    expectedTrackerGeneration: 1,
    output: sp.getSnapshot(),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    workoutSession: null,
    lastWorkoutEvent: null,
  });
  assert(evalRes !== null, 'FeedbackEngine evaluates Shoulder Press output cleanly');
}

console.log(`\nBatch 3 Exercise Expansion Tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
