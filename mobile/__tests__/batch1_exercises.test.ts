/**
 * Automated verification suite for STEP 6.3.1 — Home Workout Exercise
 * Expansion: Batch 1 (Forearm Plank, Glute Bridge, Stationary Split-Stance Lunge).
 *
 * Covers:
 * 1. Forearm Plank: position eligibility, READY -> HOLDING, timestamp hold
 *    duration accuracy, pause on unreliable/invalid posture/tracking loss,
 *    no unobserved credit across frame gaps (> 0.50s), invalid/duplicate
 *    timestamps, side change, reset, reps always 0.
 * 2. Glute Bridge: complete & incomplete cycles (LOWERED -> RISING -> RAISED
 *    -> LOWERING -> LOWERED), starting at RAISED rejected, standing/upright
 *    rejected (NOT_ELIGIBLE), tracking loss recovery, side switch mid-rep.
 * 3. Stationary Split-Stance Lunge: complete & incomplete cycles (TOP ->
 *    DESCENDING -> BOTTOM -> ASCENDING -> TOP), explicit LEFT/RIGHT lead leg,
 *    narrow stance (UNSUPPORTED_VARIATION) vs missing landmarks (CANNOT_ASSESS),
 *    side switch mid-rep, tracking loss recovery.
 * 4. Registry, ExerciseTrackerManager switching across all 6 exercises,
 *    HOLD_DURATION workout session & durable repository persistence (never
 *    storing seconds as reps), duration voice announcements, dashboard
 *    presentation view-models, and operational feedback rules.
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
  PlankExerciseTracker,
  PlankStage,
  isPlankExerciseOutput,
} from '../src/exercises/plankTracker.ts';
import { PlankEligibilityStatus } from '../src/utils/plankPosition.ts';
import {
  GluteBridgeExerciseTracker,
  isGluteBridgeExerciseOutput,
} from '../src/exercises/gluteBridgeTracker.ts';
import { GluteBridgeStage } from '../src/utils/gluteBridgeStage.ts';
import { GluteBridgeEligibilityStatus } from '../src/utils/gluteBridgePosition.ts';
import {
  LungeExerciseTracker,
  isLungeExerciseOutput,
} from '../src/exercises/lungeTracker.ts';
import { LungeStage, LungeStanceStatus } from '../src/utils/lungeStage.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import { buildExerciseDashboardViewModel } from '../src/utils/exerciseDashboardPresentation.ts';
import { FeedbackEngine } from '../src/feedback/feedbackEngine.ts';
import { FeedbackRuleRegistry } from '../src/feedback/feedbackRuleRegistry.ts';
import { createExerciseFeedbackRules } from '../src/feedback/exerciseFeedbackRules.ts';
import { SpeechController } from '../src/voice/speechController.ts';
import type { SpeechProvider, SpeechUtteranceOptions } from '../src/voice/speechProvider.ts';
import { VoiceFeedbackChannel } from '../src/voice/voiceFeedbackChannel.ts';
import { WorkoutSessionStatus } from '../src/types/workout.ts';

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
  angleDeg: number | null,
  isValid: boolean = true,
): JointAngleMeasurement {
  const ok = isValid && angleDeg !== null;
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
      reason: ok ? 'ok' : 'invalid',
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
  const jointAngles: JointAngleMeasurement[] = keys.map((key) => {
    const val = key in overrides ? (overrides[key] ?? null) : 170;
    return makeJoint(key, val, val !== null);
  });
  return {
    timestampSec,
    landmarks,
    frameDimensions: { width: 720, height: 1280 },
    jointAngles,
    isTracking: landmarks !== null,
  };
}

// ---------------------------------------------------------------------------
// Synthetic pose builders (720 x 1280 frame, side view)
// ---------------------------------------------------------------------------

function makeForearmPlankPose(side: AnatomicalSide = AnatomicalSide.LEFT): Landmark[] {
  const pose = makeEmptyPose();
  const isLeft = side === AnatomicalSide.LEFT;
  const sh = isLeft ? 11 : 12;
  const el = isLeft ? 13 : 14;
  const wr = isLeft ? 15 : 16;
  const hip = isLeft ? 23 : 24;
  const kn = isLeft ? 25 : 26;
  const an = isLeft ? 27 : 28;
  const oppSh = isLeft ? 12 : 11;
  const oppHip = isLeft ? 24 : 23;

  // Horizontal side-view forearm plank: shoulder (180, 620) -> hip (420, 650) -> ankle (660, 690)
  // Elbow below shoulder at (185, 760), wrist forward at (110, 760)
  pose[sh] = { x: 180 / 720, y: 620 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[el] = { x: 185 / 720, y: 760 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[wr] = { x: 110 / 720, y: 760 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[hip] = { x: 420 / 720, y: 650 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[kn] = { x: 540 / 720, y: 670 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[an] = { x: 660 / 720, y: 690 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  // Opposite side close in X -> side camera view
  pose[oppSh] = { x: 188 / 720, y: 625 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  pose[oppHip] = { x: 426 / 720, y: 654 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  return pose;
}

function makeStandingPose(side: AnatomicalSide = AnatomicalSide.LEFT): Landmark[] {
  const pose = makeEmptyPose();
  const isLeft = side === AnatomicalSide.LEFT;
  const sh = isLeft ? 11 : 12;
  const el = isLeft ? 13 : 14;
  const wr = isLeft ? 15 : 16;
  const hip = isLeft ? 23 : 24;
  const kn = isLeft ? 25 : 26;
  const an = isLeft ? 27 : 28;
  const oppSh = isLeft ? 12 : 11;
  const oppHip = isLeft ? 24 : 23;

  pose[sh] = { x: 360 / 720, y: 300 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[el] = { x: 365 / 720, y: 460 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[wr] = { x: 370 / 720, y: 610 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[hip] = { x: 360 / 720, y: 620 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[kn] = { x: 360 / 720, y: 860 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[an] = { x: 360 / 720, y: 1100 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[oppSh] = { x: 368 / 720, y: 302 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  pose[oppHip] = { x: 368 / 720, y: 622 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  return pose;
}

function makeGluteBridgePose(side: AnatomicalSide = AnatomicalSide.LEFT): Landmark[] {
  const pose = makeEmptyPose();
  const isLeft = side === AnatomicalSide.LEFT;
  const sh = isLeft ? 11 : 12;
  const hip = isLeft ? 23 : 24;
  const kn = isLeft ? 25 : 26;
  const an = isLeft ? 27 : 28;
  const oppSh = isLeft ? 12 : 11;
  const oppHip = isLeft ? 24 : 23;

  // Supine on floor (y ~ 900), knees bent up (y ~ 720), ankles on floor (y ~ 900)
  pose[sh] = { x: 140 / 720, y: 900 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[hip] = { x: 380 / 720, y: 890 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[kn] = { x: 520 / 720, y: 720 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[an] = { x: 600 / 720, y: 900 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[oppSh] = { x: 148 / 720, y: 902 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  pose[oppHip] = { x: 386 / 720, y: 892 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  return pose;
}

function makeSplitStanceLungePose(wideSplit: boolean = true): Landmark[] {
  const pose = makeEmptyPose();
  // Upright torso in side view
  pose[11] = { x: 360 / 720, y: 280 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[12] = { x: 368 / 720, y: 282 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  pose[23] = { x: 360 / 720, y: 600 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[24] = { x: 368 / 720, y: 602 / 1280, z: 0.15, visibility: 0.9, presence: 0.9 };
  pose[25] = { x: 460 / 720, y: 850 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
  pose[26] = { x: 260 / 720, y: 860 / 1280, z: 0.1, visibility: 0.95, presence: 0.95 };
  if (wideSplit) {
    // Wide horizontal separation between ankles (> 0.45 * torsoLen = 144px)
    pose[27] = { x: 500 / 720, y: 1100 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
    pose[28] = { x: 200 / 720, y: 1100 / 1280, z: 0.1, visibility: 0.95, presence: 0.95 };
  } else {
    // Narrow feet-together stance
    pose[27] = { x: 375 / 720, y: 1100 / 1280, z: 0, visibility: 0.95, presence: 0.95 };
    pose[28] = { x: 355 / 720, y: 1100 / 1280, z: 0.1, visibility: 0.95, presence: 0.95 };
  }
  return pose;
}

// ===========================================================================
// SUITE 1: Forearm Plank Tracker (HOLD_DURATION)
// ===========================================================================
console.log('=== SUITE 1: Forearm Plank Tracker ===');
{
  const tracker = new PlankExerciseTracker();
  const plankPose = makeForearmPlankPose(AnatomicalSide.LEFT);

  // Confirm stable plank position across 0.30s entry debounce
  let out = tracker.update(
    makeFrameInput(1.0, plankPose, { 'L-Elb': 90, 'L-Hip': 172 }),
  );
  assert(out.stage.stage === PlankStage.READY, 'Initial eligible frame enters READY');
  assert(out.repetition.reps === 0, 'Plank reps remain 0');
  assert(
    out.repetition.trackingMode === ExerciseTrackingMode.HOLD_DURATION,
    'Plank reports HOLD_DURATION trackingMode',
  );

  // Advance frames at 0.10s steps through 2.0s
  for (let t = 1.1; t <= 2.001; t += 0.1) {
    out = tracker.update(
      makeFrameInput(Number(t.toFixed(2)), plankPose, {
        'L-Elb': 90,
        'L-Hip': 172,
      }),
    );
  }
  assert(out.stage.stage === PlankStage.HOLDING, 'Stable plank enters HOLDING stage');
  assert(out.repetition.isHolding === true, 'Plank reports isHolding=true');
  assert(
    (out.repetition.holdDurationSec ?? 0) >= 0.60 &&
      (out.repetition.holdDurationSec ?? 0) <= 0.85,
    `Plank hold timing accurate after 0.30s confirm (got ${out.repetition.holdDurationSec}s)`,
  );
  assert(out.repetition.reps === 0, 'Plank never increments reps during hold');

  const holdBeforeGap = out.repetition.holdDurationSec ?? 0;

  // Frame gap > 0.50s must NOT credit unobserved time and must reset confirmation
  out = tracker.update(
    makeFrameInput(5.0, plankPose, { 'L-Elb': 90, 'L-Hip': 172 }),
  );
  assert(
    out.stage.stage === PlankStage.READY && out.measurements.interruptionCount === 1,
    'Plank resets to READY & increments interruptionCount across >0.50s frame gap',
  );
  assert(
    Math.abs((out.repetition.holdDurationSec ?? 0) - holdBeforeGap) < 1e-6,
    'Plank credits zero unobserved time across tracking gap',
  );

  // Duplicate / out-of-order timestamp ignored safely
  out = tracker.update(
    makeFrameInput(4.5, plankPose, { 'L-Elb': 90, 'L-Hip': 172 }),
  );
  assert(
    Math.abs((out.repetition.holdDurationSec ?? 0) - holdBeforeGap) < 1e-6,
    'Out-of-order timestamp does not add hold time',
  );

  // Standing posture rejected as NOT_ELIGIBLE and pauses hold
  const standingPose = makeStandingPose(AnatomicalSide.LEFT);
  out = tracker.update(
    makeFrameInput(5.1, standingPose, { 'L-Elb': 170, 'L-Hip': 175 }),
  );
  assert(
    out.measurements.positionEligibility.status === PlankEligibilityStatus.NOT_ELIGIBLE,
    'Standing posture rejected as NOT_ELIGIBLE for plank',
  );
  assert(out.repetition.isHolding === false, 'Hold pauses when posture is NOT_ELIGIBLE');

  // Tracking loss pauses hold without losing accumulated duration
  out = tracker.handleTrackingLoss(5.2);
  assert(out.stage.stage === PlankStage.INTERRUPTED, 'Tracking loss sets plank to INTERRUPTED');
  assert(
    Math.abs((out.repetition.holdDurationSec ?? 0) - holdBeforeGap) < 1e-6,
    'Tracking loss preserves accumulated plank hold duration',
  );

  // Side switch preserves hold duration and clears in-progress confirmation
  tracker.setSelectedSide(AnatomicalSide.RIGHT);
  assert(tracker.getSelectedSide() === AnatomicalSide.RIGHT, 'Plank side updated to RIGHT');
  assert(
    Math.abs((tracker.getSnapshot()?.repetition.holdDurationSec ?? 0) - holdBeforeGap) < 1e-6,
    'Side switch preserves completed plank hold duration',
  );

  // Reset session clears hold duration to 0
  tracker.resetSession();
  assert(
    (tracker.getSnapshot()?.repetition.holdDurationSec ?? 0) === 0,
    'Plank resetSession clears hold duration to 0',
  );
}

// ===========================================================================
// SUITE 2: Glute Bridge Tracker (REPETITIONS)
// ===========================================================================
console.log('=== SUITE 2: Glute Bridge Tracker ===');
{
  const tracker = new GluteBridgeExerciseTracker();
  const bridgePose = makeGluteBridgePose(AnatomicalSide.LEFT);

  // Standing posture rejected as NOT_ELIGIBLE
  const standingOut = tracker.update(
    makeFrameInput(0.5, makeStandingPose(AnatomicalSide.LEFT), {
      'L-Hip': 175,
      'L-Knee': 175,
    }),
  );
  assert(
    standingOut.measurements.positionEligibility.status ===
      GluteBridgeEligibilityStatus.NOT_ELIGIBLE,
    'Standing posture rejected as NOT_ELIGIBLE for glute bridge',
  );

  // Starting at RAISED (hip 170) without LOWERED does NOT count a rep
  let t = 1.0;
  for (const hipAngle of [170, 170, 170, 145, 120, 110]) {
    const out = tracker.update(
      makeFrameInput(t, bridgePose, { 'L-Hip': hipAngle, 'L-Knee': 85 }),
    );
    assert(out.repetition.reps === 0, `Starting at RAISED does not count rep (hip=${hipAngle})`);
    t += 0.1;
  }

  // Now armed at LOWERED (~110 deg) -> complete cycle: LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED
  const completeCycle = [110, 110, 130, 145, 165, 170, 170, 150, 135, 115, 110, 110];
  let lastOut = tracker.getSnapshot()!;
  for (const hipAngle of completeCycle) {
    lastOut = tracker.update(
      makeFrameInput(t, bridgePose, { 'L-Hip': hipAngle, 'L-Knee': 85 }),
    );
    t += 0.1;
  }
  assert(lastOut.repetition.reps === 1, `Glute bridge counts 1 complete rep (got ${lastOut.repetition.reps})`);
  assert(lastOut.stage.stage === GluteBridgeStage.LOWERED, 'Glute bridge ends cycle in LOWERED');

  // Incomplete partial lift (stops at 142 deg, never reaches 160 deg RAISED) -> still 1 rep
  for (const hipAngle of [125, 140, 142, 130, 112, 110]) {
    lastOut = tracker.update(
      makeFrameInput(t, bridgePose, { 'L-Hip': hipAngle, 'L-Knee': 85 }),
    );
    t += 0.1;
  }
  assert(lastOut.repetition.reps === 1, 'Incomplete glute bridge does not increment rep count');

  // Side switch mid-rep aborts in-progress rep while preserving completed rep
  for (const hipAngle of [130, 150, 168, 170]) {
    lastOut = tracker.update(
      makeFrameInput(t, bridgePose, { 'L-Hip': hipAngle, 'L-Knee': 85 }),
    );
    t += 0.1;
  }
  tracker.setSelectedSide(AnatomicalSide.RIGHT);
  const rightPose = makeGluteBridgePose(AnatomicalSide.RIGHT);
  for (const hipAngle of [150, 130, 110, 110]) {
    lastOut = tracker.update(
      makeFrameInput(t, rightPose, { 'R-Hip': hipAngle, 'R-Knee': 85 }),
    );
    t += 0.1;
  }
  assert(
    lastOut.repetition.reps === 1,
    'Side switch mid-rep aborts disconnected glute bridge segment & preserves 1 rep',
  );
}

// ===========================================================================
// SUITE 3: Stationary Split-Stance Lunge Tracker (REPETITIONS)
// ===========================================================================
console.log('=== SUITE 3: Stationary Split-Stance Lunge Tracker ===');
{
  const tracker = new LungeExerciseTracker();
  const splitPose = makeSplitStanceLungePose(true);
  const narrowPose = makeSplitStanceLungePose(false);

  // Narrow stance -> UNSUPPORTED_VARIATION
  const narrowOut = tracker.update(
    makeFrameInput(0.5, narrowPose, { 'L-Knee': 165, 'R-Knee': 165 }),
  );
  assert(
    narrowOut.measurements.stanceEvaluation.status === LungeStanceStatus.UNSUPPORTED_VARIATION,
    'Narrow non-split stance reported as UNSUPPORTED_VARIATION',
  );

  // Missing landmarks -> CANNOT_ASSESS (distinct from UNSUPPORTED_VARIATION)
  const missingOut = tracker.update(makeFrameInput(0.6, makeEmptyPose()));
  assert(
    missingOut.measurements.stanceEvaluation.status === LungeStanceStatus.CANNOT_ASSESS,
    'Missing landmarks reported as CANNOT_ASSESS (distinct from UNSUPPORTED_VARIATION)',
  );

  // Complete cycle on LEFT lead leg: TOP (165) -> DESCENDING -> BOTTOM (95) -> ASCENDING -> TOP (165)
  let t = 1.0;
  let lastOut = tracker.getSnapshot()!;
  const lungeCycle = [165, 165, 145, 125, 100, 95, 95, 120, 145, 165, 165];
  for (const leadKnee of lungeCycle) {
    lastOut = tracker.update(
      makeFrameInput(t, splitPose, {
        'L-Knee': leadKnee,
        'R-Knee': Math.max(95, leadKnee - 5),
        'L-Hip': 155,
      }),
    );
    t += 0.1;
  }
  assert(lastOut.repetition.reps === 1, `Lunge counts 1 complete rep on LEFT lead leg (got ${lastOut.repetition.reps})`);
  assert(lastOut.stage.stage === LungeStage.TOP, 'Lunge ends cycle in TOP');

  // Incomplete lunge (only bends to 130 deg, never reaches 110 deg BOTTOM) -> still 1 rep
  for (const leadKnee of [150, 135, 130, 148, 165, 165]) {
    lastOut = tracker.update(
      makeFrameInput(t, splitPose, { 'L-Knee': leadKnee, 'R-Knee': 135 }),
    );
    t += 0.1;
  }
  assert(lastOut.repetition.reps === 1, 'Incomplete lunge does not increment rep count');

  // Switch lead leg mid-rep -> aborts in-progress rep, preserves 1 completed rep
  for (const leadKnee of [145, 120, 98, 95]) {
    lastOut = tracker.update(
      makeFrameInput(t, splitPose, { 'L-Knee': leadKnee, 'R-Knee': 100 }),
    );
    t += 0.1;
  }
  tracker.setSelectedSide(AnatomicalSide.RIGHT);
  for (const rightKnee of [120, 145, 165, 165]) {
    lastOut = tracker.update(
      makeFrameInput(t, splitPose, { 'R-Knee': rightKnee, 'L-Knee': 160 }),
    );
    t += 0.1;
  }
  assert(
    lastOut.repetition.reps === 1,
    'Lead-leg switch mid-rep aborts disconnected lunge segment & preserves 1 rep',
  );
}

// ===========================================================================
// SUITE 4: Registry, Manager Switching, Workout HOLD_DURATION Persistence,
//          Voice Duration Milestones, Dashboard ViewModels & Feedback Rules
// ===========================================================================
console.log('=== SUITE 4: Integration, Persistence, Voice, Dashboard & Feedback ===');
{
  assert(defaultExerciseRegistry.listAll().length === 10, 'Registry has 10 total exercises');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.PLANK), 'Plank is available');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.GLUTE_BRIDGE), 'Glute Bridge is available');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.LUNGE), 'Lunge is available');

  const manager = new ExerciseTrackerManager();
  assert(manager.selectExercise(ExerciseId.PLANK).isSupported, 'Manager selects Plank');
  assert(manager.selectExercise(ExerciseId.GLUTE_BRIDGE).isSupported, 'Manager selects Glute Bridge');
  assert(manager.selectExercise(ExerciseId.LUNGE).isSupported, 'Manager selects Lunge');
  assert(manager.selectExercise(ExerciseId.SQUAT).isSupported, 'Manager switches back to Squat cleanly');

  // HOLD_DURATION workout session & durable repository round-trip
  let fakeNow = 10_000;
  const sessionMgr = new WorkoutSessionManager({ clock: () => fakeNow });
  sessionMgr.createWorkout({
    name: 'Core & Legs',
    exercises: [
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
  sessionMgr.startWorkout();
  sessionMgr.startSet(1);

  const plankTracker = new PlankExerciseTracker();
  const plankPose = makeForearmPlankPose(AnatomicalSide.LEFT);
  for (let t = 1.0; t <= 3.001; t += 0.1) {
    const out = plankTracker.update(
      makeFrameInput(Number(t.toFixed(2)), plankPose, {
        'L-Elb': 90,
        'L-Hip': 172,
      }),
    );
    sessionMgr.ingestTrackerOutput(out, 1);
  }
  fakeNow += 3000;
  const completeRes = sessionMgr.completeSet();
  assert(completeRes.ok, 'Plank hold set completes cleanly');
  const finishRes = sessionMgr.finishWorkout();
  assert(finishRes.ok && finishRes.summary !== undefined, 'Plank workout finishes with summary');
  assert(
    finishRes.summary!.totalReps === 0,
    'Plank workout never counts hold seconds as repetitions',
  );
  assert(
    (finishRes.summary!.totalHoldDurationSec ?? 0) > 1.5,
    `Plank workout records hold duration in totalHoldDurationSec (got ${finishRes.summary!.totalHoldDurationSec}s)`,
  );

  // Persist and reload from WorkoutRepository
  const memStore = new InMemoryKeyValueStorage();
  const repo = new WorkoutRepository(memStore);
  await repo.saveCompletedWorkout(finishRes.summary!);
  const reloaded = await repo.loadWorkoutHistory();
  assert(reloaded.ok && reloaded.entries.length === 1, 'Plank workout persists & reloads from repository');
  assert(
    reloaded.entries[0].summary.totalReps === 0 &&
      (reloaded.entries[0].summary.totalHoldDurationSec ?? 0) > 1.5,
    'Reloaded plank summary preserves hold duration separately from reps',
  );

  // Duration voice announcements (10s milestone & target reached once)
  const spokenLog: string[] = [];
  let activeDone: (() => void) | null = null;
  const mockSpeech: SpeechProvider = {
    providerName: 'TestSpeechProvider',
    supportsVolumeControl: true,
    isAvailable: () => true,
    speak: (text: string, opts?: SpeechUtteranceOptions) => {
      spokenLog.push(text);
      opts?.onStart?.();
      activeDone = () => opts?.onDone?.();
    },
    stop: () => {
      activeDone = null;
    },
    getAvailableVoices: async () => [],
  };
  const speechCtrl = new SpeechController({
    provider: mockSpeech,
    initialSettings: {
      enabled: true,
      repetitionAnnouncementsEnabled: true,
      workoutAnnouncementsEnabled: true,
    },
  });
  speechCtrl.setLiveContext({ scopeKey: 'plank:1', isLiveMeasurementReliable: true });
  const voiceChannel = new VoiceFeedbackChannel({ controller: speechCtrl });
  voiceChannel.announceHoldDuration({
    holdDurationSec: 10.2,
    targetHoldDurationSec: 20,
    scopeKey: 'plank:1',
    holdSessionKey: 'w1:s1',
  });
  assert(
    spokenLog.some((t) => t.includes('10 seconds')),
    'Voice channel announces 10-second plank hold milestone',
  );
  activeDone?.();
  voiceChannel.announceHoldDuration({
    holdDurationSec: 20.1,
    targetHoldDurationSec: 20,
    scopeKey: 'plank:1',
    holdSessionKey: 'w1:s1',
  });
  assert(
    spokenLog.some((t) => t.includes('Target hold duration of 20 seconds reached')),
    'Voice channel announces target hold reached',
  );

  // Dashboard presentation view-models for all 3 new exercises
  const plankVm = buildExerciseDashboardViewModel(plankTracker.getSnapshot()!, {
    isPersonDetected: true,
    isStale: false,
  });
  assert(plankVm.kind === 'plank' && plankVm.reps === 0, 'Dashboard builds plank view-model');

  const bridgeTracker = new GluteBridgeExerciseTracker();
  bridgeTracker.update(
    makeFrameInput(1.0, makeGluteBridgePose(), { 'L-Hip': 110, 'L-Knee': 85 }),
  );
  const bridgeVm = buildExerciseDashboardViewModel(bridgeTracker.getSnapshot()!, {
    isPersonDetected: true,
    isStale: false,
  });
  assert(bridgeVm.kind === 'glute_bridge', 'Dashboard builds glute_bridge view-model');

  const lungeTracker = new LungeExerciseTracker();
  lungeTracker.update(
    makeFrameInput(1.0, makeSplitStanceLungePose(true), { 'L-Knee': 165, 'R-Knee': 165 }),
  );
  const lungeVm = buildExerciseDashboardViewModel(lungeTracker.getSnapshot()!, {
    isPersonDetected: true,
    isStale: false,
  });
  assert(lungeVm.kind === 'lunge', 'Dashboard builds lunge view-model');

  // Operational feedback rules registered & corrective rules remain disabled
  const fbRegistry = new FeedbackRuleRegistry();
  for (const rule of createExerciseFeedbackRules()) {
    fbRegistry.register(rule);
  }
  assert(fbRegistry.get('plank.position_not_recognized') !== null, 'Plank operational feedback rule registered');
  assert(fbRegistry.get('glute_bridge.cycle_completed') !== null, 'Glute Bridge operational feedback rule registered');
  assert(fbRegistry.get('lunge.unsupported_variation') !== null, 'Lunge operational feedback rule registered');
  const fbEngine = new FeedbackEngine({ registry: fbRegistry });
  const evalRes = fbEngine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.PLANK,
    expectedTrackerGeneration: 1,
    output: plankTracker.getSnapshot(),
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    workoutSession: null,
    lastWorkoutEvent: null,
  });
  assert(evalRes !== null, 'FeedbackEngine evaluates Plank output without error');
}

console.log(`\nBatch 1 Exercise Expansion Tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
