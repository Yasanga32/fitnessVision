/**
 * Automated verification suite for STEP 6.3.1c — Home Workout Exercise
 * Expansion: Batch 2 (Standing Calf Raise & Standard Jumping Jack).
 *
 * Covers:
 * 1. Standing Calf Raise: complete cycles, partial raises, static heel
 *    elevation, missing foot landmarks, invalid (squat/bent-knee) posture,
 *    boundary noise suppression, tracking loss, timestamp gaps, side switch,
 *    camera switch & counter reset.
 * 2. Standard Jumping Jack: complete cycles, arm-only movement, leg-only
 *    movement, incomplete opening/closing, static open posture, missing
 *    bilateral landmarks, side-view camera warning, boundary noise, tracking
 *    loss, timestamp gaps, camera switch & counter reset.
 * 3. Registry (8 exercises), ExerciseTrackerManager switching & state
 *    isolation, WorkoutSessionManager integration, dashboard view-models,
 *    and operational feedback rules.
 */

import {
  AnatomicalSide,
  ExerciseId,
  type ExerciseFrameInput,
} from '../src/types/exercise.ts';
import type { JointKey } from '../src/utils/angles.ts';
import type { JointAngleMeasurement } from '../src/hooks/useJointAngles.ts';
import type { Landmark } from '../src/types/pose.ts';
import { defaultExerciseRegistry } from '../src/exercises/registry.ts';
import { ExerciseTrackerManager } from '../src/exercises/exerciseManager.ts';
import {
  CalfRaiseExerciseTracker,
  isCalfRaiseExerciseOutput,
} from '../src/exercises/calfRaiseTracker.ts';
import { CalfRaiseStage } from '../src/utils/calfRaiseStage.ts';
import {
  CalfRaiseEligibilityStatus,
  LEFT_FOOT_INDEX,
  LEFT_HEEL,
  RIGHT_FOOT_INDEX,
  RIGHT_HEEL,
} from '../src/utils/calfRaisePosition.ts';
import {
  JumpingJackExerciseTracker,
  isJumpingJackExerciseOutput,
} from '../src/exercises/jumpingJackTracker.ts';
import { JumpingJackStage } from '../src/utils/jumpingJackStage.ts';
import { JumpingJackEligibilityStatus } from '../src/utils/jumpingJackMetrics.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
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

function makeJoint(key: JointKey, angleDeg: number = 175): JointAngleMeasurement {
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
): ExerciseFrameInput {
  const keys: JointKey[] = ['L-Knee', 'R-Knee', 'L-Hip', 'R-Hip', 'L-Elb', 'R-Elb'];
  return {
    timestampSec,
    landmarks,
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: keys.map((k) => makeJoint(k, 175)),
    isTracking: landmarks !== null,
  };
}

/**
 * Side-view standing calf raise pose in 720x1280 frame.
 * `heelLiftRatio` controls `(footIndex.y - heel.y) / footLen` (~0.02 flat, ~0.40 raised).
 */
function makeCalfRaisePose(
  heelLiftRatio: number,
  options: {
    side?: AnatomicalSide;
    hideFoot?: boolean;
    bentKnee?: boolean;
  } = {},
): Landmark[] {
  const pose = makeEmptyPose();
  const side = options.side ?? AnatomicalSide.LEFT;
  const isLeft = side === AnatomicalSide.LEFT;
  const sh = isLeft ? 11 : 12;
  const oppSh = isLeft ? 12 : 11;
  const hip = isLeft ? 23 : 24;
  const kn = isLeft ? 25 : 26;
  const an = isLeft ? 27 : 28;
  const heel = isLeft ? LEFT_HEEL : RIGHT_HEEL;
  const toe = isLeft ? LEFT_FOOT_INDEX : RIGHT_FOOT_INDEX;

  pose[sh] = { x: 360 / 720, y: 260 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[oppSh] = { x: 370 / 720, y: 262 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  pose[hip] = { x: 360 / 720, y: 600 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  if (options.bentKnee) {
    // Deep knee bend (~100 deg) -> NOT_ELIGIBLE for standing calf raise
    pose[kn] = { x: 480 / 720, y: 800 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  } else {
    pose[kn] = { x: 360 / 720, y: 860 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  }
  pose[an] = { x: 360 / 720, y: 1080 / 1280, z: 0, visibility: 0.95, presence: 0.95 };

  const footLenPx = 100;
  const toeY = 1120;
  const heelY = toeY - heelLiftRatio * footLenPx;
  const footDx = Math.sqrt(Math.max(100, footLenPx * footLenPx - (toeY - heelY) ** 2));

  if (!options.hideFoot) {
    pose[heel] = { x: 340 / 720, y: heelY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
    pose[toe] = {
      x: (340 + footDx) / 720,
      y: toeY / 1280,
      z: 0,
      visibility: 0.95,
      presence: 0.95,
    };
  }
  return pose;
}

/**
 * Front-view jumping jack pose in 720x1280 frame.
 * - `leftArmDeg` / `rightArmDeg`: angle from downward vertical [0, 180].
 * - `stanceRatio`: `ankleSeparationPx / shoulderWidthPx` (~0.5 closed, ~1.8 open).
 */
function makeJumpingJackPose(
  leftArmDeg: number,
  rightArmDeg: number,
  stanceRatio: number,
  options: {
    sideView?: boolean;
    hideRightWrist?: boolean;
  } = {},
): Landmark[] {
  const pose = makeEmptyPose();
  const shHalf = options.sideView ? 12 : 95; // shoulderWidthPx = 190 (front) vs 24 (side)
  const cx = 360;
  const shY = 300;
  const hipY = 640;
  const ankY = 1100;
  const armLen = 220;

  const lShX = cx + shHalf;
  const rShX = cx - shHalf;
  pose[11] = { x: lShX / 720, y: shY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[12] = { x: rShX / 720, y: shY / 1280, z: 0, visibility: 0.95, presence: 0.95 };

  const lRad = (leftArmDeg * Math.PI) / 180;
  const rRad = (rightArmDeg * Math.PI) / 180;
  pose[15] = {
    x: (lShX + Math.sin(lRad) * armLen) / 720,
    y: (shY + Math.cos(lRad) * armLen) / 1280,
    z: 0,
    visibility: 0.95,
    presence: 0.95,
  };
  if (!options.hideRightWrist) {
    pose[16] = {
      x: (rShX - Math.sin(rRad) * armLen) / 720,
      y: (shY + Math.cos(rRad) * armLen) / 1280,
      z: 0,
      visibility: 0.95,
      presence: 0.95,
    };
  }

  pose[23] = { x: (cx + 60) / 720, y: hipY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[24] = { x: (cx - 60) / 720, y: hipY / 1280, z: 0, visibility: 0.95, presence: 0.95 };

  const ankHalf = (stanceRatio * (shHalf * 2)) / 2;
  pose[27] = { x: (cx + ankHalf) / 720, y: ankY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[28] = { x: (cx - ankHalf) / 720, y: ankY / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  return pose;
}

// ===========================================================================
// SUITE 1: Standing Calf Raise Tracker
// ===========================================================================
console.log('=== SUITE 1: Standing Calf Raise Tracker ===');
{
  const tracker = new CalfRaiseExerciseTracker({ smoothingAlpha: 1.0 });

  // Missing foot landmarks -> CANNOT_ASSESS & footLandmarksUnavailable=true
  const noFoot = tracker.update(
    makeFrameInput(0.5, makeCalfRaisePose(0.02, { hideFoot: true })),
  );
  assert(
    noFoot.measurements.positionEligibility.status === CalfRaiseEligibilityStatus.CANNOT_ASSESS &&
      noFoot.measurements.footLandmarksUnavailable === true,
    'Missing foot landmarks reported as CANNOT_ASSESS with footLandmarksUnavailable=true',
  );

  // Bent knee (squatting posture) -> NOT_ELIGIBLE (distinct from missing foot)
  const bentKnee = tracker.update(
    makeFrameInput(0.6, makeCalfRaisePose(0.02, { bentKnee: true })),
  );
  assert(
    bentKnee.measurements.positionEligibility.status === CalfRaiseEligibilityStatus.NOT_ELIGIBLE &&
      bentKnee.measurements.footLandmarksUnavailable === false,
    'Deep bent-knee posture rejected as NOT_ELIGIBLE for standing calf raise',
  );

  // Static elevated heel at start does NOT arm or count a rep
  let t = 1.0;
  for (const r of [0.36, 0.36, 0.36, 0.20, 0.05]) {
    const out = tracker.update(makeFrameInput(t, makeCalfRaisePose(r)));
    assert(out.repetition.reps === 0, `Static raised heel does not count rep (r=${r})`);
    t += 0.1;
  }

  // Complete cycle: LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED
  let last = tracker.getSnapshot();
  for (const r of [0.04, 0.04, 0.18, 0.24, 0.32, 0.35, 0.35, 0.20, 0.12, 0.05, 0.04]) {
    last = tracker.update(makeFrameInput(t, makeCalfRaisePose(r)));
    t += 0.1;
  }
  assert(last.repetition.reps === 1, `Complete calf raise cycle counts 1 rep (got ${last.repetition.reps})`);
  assert(last.stage.stage === CalfRaiseStage.LOWERED, 'Calf raise returns to LOWERED after rep');

  // Partial raise (reaches 0.22, never hits 0.28 RAISED) -> still 1 rep
  for (const r of [0.16, 0.22, 0.22, 0.14, 0.05, 0.04]) {
    last = tracker.update(makeFrameInput(t, makeCalfRaisePose(r)));
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Partial calf raise does not increment rep count');

  // Boundary noise near loweredExitRatio (0.14 <-> 0.16) stays suppressed
  for (const r of [0.12, 0.14, 0.13, 0.14, 0.10]) {
    last = tracker.update(makeFrameInput(t, makeCalfRaisePose(r)));
    t += 0.04;
  }
  assert(last.repetition.reps === 1, 'Threshold boundary noise does not create false calf raise reps');

  // Mid-rep tracking loss aborts cycle & preserves completed rep
  for (const r of [0.18, 0.32, 0.34]) {
    last = tracker.update(makeFrameInput(t, makeCalfRaisePose(r)));
    t += 0.1;
  }
  const lost = tracker.handleTrackingLoss(t);
  assert(
    lost.repetition.reps === 1 && !lost.repetition.isInProgress,
    'Tracking loss aborts in-progress calf raise & preserves reps=1',
  );

  // Side switch mid-rep aborts in-progress rep & preserves completed rep
  t += 0.1;
  for (const r of [0.04, 0.04, 0.20, 0.33]) {
    last = tracker.update(makeFrameInput(t, makeCalfRaisePose(r)));
    t += 0.1;
  }
  tracker.setSelectedSide(AnatomicalSide.RIGHT);
  for (const r of [0.20, 0.05, 0.04]) {
    last = tracker.update(
      makeFrameInput(t, makeCalfRaisePose(r, { side: AnatomicalSide.RIGHT })),
    );
    t += 0.1;
  }
  assert(
    last.repetition.reps === 1,
    'Side switch mid-rep aborts disconnected calf raise segment & preserves reps=1',
  );

  // Timestamp gap > 0.50s aborts in-progress rep
  for (const r of [0.04, 0.20, 0.34]) {
    last = tracker.update(
      makeFrameInput(t, makeCalfRaisePose(r, { side: AnatomicalSide.RIGHT })),
    );
    t += 0.1;
  }
  t += 1.0; // > 0.50s gap
  last = tracker.update(
    makeFrameInput(t, makeCalfRaisePose(0.04, { side: AnatomicalSide.RIGHT })),
  );
  assert(last.repetition.reps === 1, 'Large timestamp gap prevents disconnected calf raise rep');

  // Camera switch (resetInProgressRep) preserves reps; resetReps clears to 0
  tracker.resetInProgressRep();
  assert(tracker.getSnapshot().repetition.reps === 1, 'Camera switch preserves calf raise reps');
  tracker.resetReps();
  assert(tracker.getSnapshot().repetition.reps === 0, 'resetReps clears calf raise reps to 0');
}

// ===========================================================================
// SUITE 2: Standard Jumping Jack Tracker
// ===========================================================================
console.log('=== SUITE 2: Standard Jumping Jack Tracker ===');
{
  const tracker = new JumpingJackExerciseTracker({ smoothingAlpha: 1.0 });

  // Missing bilateral landmarks -> CANNOT_ASSESS
  const missingWrist = tracker.update(
    makeFrameInput(0.5, makeJumpingJackPose(20, 20, 0.5, { hideRightWrist: true })),
  );
  assert(
    missingWrist.measurements.bilateralEvaluation.status ===
      JumpingJackEligibilityStatus.CANNOT_ASSESS &&
      missingWrist.measurements.bilateralLandmarksUnavailable === true,
    'Missing bilateral wrist landmark yields CANNOT_ASSESS with bilateralLandmarksUnavailable=true',
  );

  // Side view -> CANNOT_ASSESS & isFrontViewRecommended=true
  const sideOut = tracker.update(
    makeFrameInput(0.6, makeJumpingJackPose(20, 20, 0.5, { sideView: true })),
  );
  assert(
    sideOut.measurements.isFrontViewRecommended === true,
    'Side camera view flags isFrontViewRecommended=true for jumping jacks',
  );

  // Static OPEN posture at start does NOT count a rep
  let t = 1.0;
  for (const [arm, stance] of [
    [155, 1.7],
    [155, 1.7],
    [155, 1.7],
    [90, 1.1],
    [20, 0.5],
  ]) {
    const out = tracker.update(
      makeFrameInput(t, makeJumpingJackPose(arm, arm, stance)),
    );
    assert(out.repetition.reps === 0, `Static OPEN posture does not count rep (arm=${arm})`);
    t += 0.1;
  }

  // Complete coordinated cycle: CLOSED -> OPENING -> OPEN -> CLOSING -> CLOSED
  let last = tracker.getSnapshot();
  const fullCycle: [number, number][] = [
    [20, 0.5],
    [20, 0.5],
    [80, 1.15],
    [120, 1.3],
    [150, 1.6],
    [155, 1.65],
    [100, 1.1],
    [55, 0.85],
    [20, 0.55],
    [20, 0.5],
  ];
  for (const [arm, stance] of fullCycle) {
    last = tracker.update(makeFrameInput(t, makeJumpingJackPose(arm, arm, stance)));
    t += 0.1;
  }
  assert(last.repetition.reps === 1, `Complete jumping jack cycle counts 1 rep (got ${last.repetition.reps})`);
  assert(last.stage.stage === JumpingJackStage.CLOSED, 'Jumping jack returns to CLOSED after rep');

  // Arm-only movement (legs stay closed at 0.55) -> 0 additional reps
  for (const arm of [20, 75, 130, 160, 160, 100, 40, 20]) {
    last = tracker.update(makeFrameInput(t, makeJumpingJackPose(arm, arm, 0.55)));
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Arm-only movement does NOT count a jumping jack rep');

  // Leg-only movement (arms stay down at 20 deg) -> 0 additional reps
  for (const stance of [0.55, 1.1, 1.45, 1.7, 1.7, 1.15, 0.7, 0.55]) {
    last = tracker.update(makeFrameInput(t, makeJumpingJackPose(20, 20, stance)));
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Leg-only movement does NOT count a jumping jack rep');

  // Incomplete opening (arms reach 105 deg < 130 deg, stance 1.2 < 1.35) -> 0 additional reps
  for (const [arm, stance] of [
    [20, 0.55],
    [75, 1.1],
    [105, 1.2],
    [70, 1.0],
    [20, 0.55],
  ]) {
    last = tracker.update(makeFrameInput(t, makeJumpingJackPose(arm, arm, stance)));
    t += 0.1;
  }
  assert(last.repetition.reps === 1, 'Incomplete jumping jack opening does NOT count a rep');

  // Tracking loss mid-rep aborts cycle & preserves completed rep
  for (const [arm, stance] of [
    [20, 0.55],
    [85, 1.18],
    [150, 1.6],
  ]) {
    last = tracker.update(makeFrameInput(t, makeJumpingJackPose(arm, arm, stance)));
    t += 0.1;
  }
  const lost = tracker.handleTrackingLoss(t);
  assert(
    lost.repetition.reps === 1 && !lost.repetition.isInProgress,
    'Tracking loss aborts in-progress jumping jack & preserves reps=1',
  );

  // Timestamp gap > 0.50s prevents disconnected closing segment from counting
  t += 0.1;
  for (const [arm, stance] of [
    [20, 0.55],
    [85, 1.18],
    [150, 1.6],
  ]) {
    last = tracker.update(makeFrameInput(t, makeJumpingJackPose(arm, arm, stance)));
    t += 0.1;
  }
  t += 1.0; // > 0.50s gap
  last = tracker.update(makeFrameInput(t, makeJumpingJackPose(20, 0.55, 0.55)));
  assert(last.repetition.reps === 1, 'Timestamp gap aborts disconnected jumping jack rep');

  // Camera switch preserves reps; resetReps clears to 0
  tracker.resetInProgressRep();
  assert(tracker.getSnapshot().repetition.reps === 1, 'Camera switch preserves jumping jack reps');
  tracker.resetReps();
  assert(tracker.getSnapshot().repetition.reps === 0, 'resetReps clears jumping jack reps to 0');
}

// ===========================================================================
// SUITE 3: Registry (8 Exercises), Manager Isolation, Workout, Dashboard & Feedback
// ===========================================================================
console.log('=== SUITE 3: Registry, Workout, Dashboard & Feedback Integration ===');
{
  assert(defaultExerciseRegistry.listAll().length === 10, 'Registry has 10 registered exercises');
  assert(defaultExerciseRegistry.listAvailable().length === 10, 'Registry has 10 implemented exercises');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.CALF_RAISE), 'Calf Raise is available');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.JUMPING_JACK), 'Jumping Jack is available');

  const manager = new ExerciseTrackerManager();
  assert(manager.selectExercise(ExerciseId.CALF_RAISE).isSupported, 'Manager selects Calf Raise');
  assert(manager.getActiveSide() === AnatomicalSide.LEFT, 'Calf Raise defaults to LEFT side');
  assert(manager.setActiveSide(AnatomicalSide.RIGHT), 'Manager switches Calf Raise side to RIGHT');
  assert(manager.selectExercise(ExerciseId.JUMPING_JACK).isSupported, 'Manager selects Jumping Jack');
  assert(manager.getActiveSide() === null, 'Bilateral Jumping Jack reports activeSide=null');
  assert(manager.selectExercise(ExerciseId.SQUAT).isSupported, 'Manager switches cleanly back to Squat');

  // Workout session integration for Jumping Jack
  let now = 20_000;
  const sessionMgr = new WorkoutSessionManager({ clock: () => now });
  sessionMgr.createWorkout({
    name: 'Cardio & Calves',
    exercises: [
      {
        exerciseId: ExerciseId.JUMPING_JACK,
        displayName: 'Jumping Jack',
        targetSets: 1,
        targetRepsPerSet: 5,
        restDurationSec: 30,
        selectedSide: null,
      },
    ],
  });
  sessionMgr.startWorkout();
  sessionMgr.startSet(1);

  const jj = new JumpingJackExerciseTracker({ smoothingAlpha: 1.0 });
  let t = 1.0;
  for (const [arm, stance] of [
    [20, 0.5],
    [20, 0.5],
    [85, 1.2],
    [155, 1.65],
    [95, 1.05],
    [20, 0.5],
    [20, 0.5],
  ]) {
    const out = jj.update(makeFrameInput(t, makeJumpingJackPose(arm, arm, stance)));
    sessionMgr.ingestTrackerOutput(out, 1);
    t += 0.1;
  }
  now += 2000;
  sessionMgr.completeSet();
  const finish = sessionMgr.finishWorkout();
  assert(
    finish.ok && finish.summary?.totalReps === 1,
    `Workout session records 1 tracked Jumping Jack rep (got ${finish.summary?.totalReps})`,
  );

  // Dashboard presentation view-models
  const cr = new CalfRaiseExerciseTracker({ smoothingAlpha: 1.0 });
  cr.update(makeFrameInput(1.0, makeCalfRaisePose(0.05)));
  const crVm = buildExerciseDashboardViewModel(cr.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
  });
  assert(
    crVm.kind === 'calf_raise' && isCalfRaiseExerciseOutput(cr.getSnapshot()),
    'Dashboard builds calf_raise view-model',
  );

  const jjVm = buildExerciseDashboardViewModel(jj.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
  });
  assert(
    jjVm.kind === 'jumping_jack' && isJumpingJackExerciseOutput(jj.getSnapshot()),
    'Dashboard builds jumping_jack view-model',
  );

  // Operational feedback rules
  const fbRegistry = new FeedbackRuleRegistry();
  for (const rule of createExerciseFeedbackRules()) {
    fbRegistry.register(rule);
  }
  assert(
    fbRegistry.get('calf_raise.foot_landmarks_unavailable') !== null &&
      fbRegistry.get('calf_raise.cycle_completed') !== null &&
      fbRegistry.get('jumping_jack.front_view_recommended') !== null &&
      fbRegistry.get('jumping_jack.bilateral_landmarks_unavailable') !== null &&
      fbRegistry.get('jumping_jack.cycle_completed') !== null,
    'All Batch 2 operational feedback rules registered',
  );

  const fbEngine = new FeedbackEngine({ registry: fbRegistry });
  const evalRes = fbEngine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.JUMPING_JACK,
    expectedTrackerGeneration: 1,
    output: jj.getSnapshot(),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    workoutSession: null,
    lastWorkoutEvent: null,
  });
  assert(evalRes !== null, 'FeedbackEngine evaluates Jumping Jack output cleanly');
}

console.log(`\nBatch 2 Exercise Expansion Tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
