/**
 * Comprehensive Automated Unit & Integration Tests for STEP 6.1.2 —
 * Bicep Curl Movement Tracking and Repetition Counting.
 *
 * Explicitly covers all 26 required test scenarios:
 *  1. One complete repetition
 *  2. Multiple complete repetitions
 *  3. Partial curls
 *  4. Starting from the contracted position
 *  5. Incomplete lowering
 *  6. Mid-movement reversal (concentric & eccentric)
 *  7. Fast and slow movement
 *  8. Threshold boundary noise
 *  9. Static extended position
 * 10. Static contracted position
 * 11. Missing selected-arm measurement
 * 12. Unreliable selected-arm measurement (no opposite-arm substitution)
 * 13. Non-selected arm occlusion (including shared `angles.ts` + `AngleSmoother` pipeline)
 * 14. NaN and infinite values (angles & timestamps)
 * 15. Duplicate timestamps
 * 16. Out-of-order timestamps
 * 17. Excessive timestamp gaps
 * 18. Tracking loss during each movement stage (EXTENDED, CURLING, CONTRACTED, LOWERING)
 * 19. Recovery after tracking loss
 * 20. Explicit reset
 * 21. Camera-switch equivalent reset (resetInProgressRep & pause)
 * 22. Left-arm tracking
 * 23. Right-arm tracking
 * 24. Selected-arm switching mid-repetition
 * 25. Exercise registry integration
 * 26. Squat-to-curl and curl-to-squat switching
 */

import {
  ArmSide,
  BicepCurlStage,
  BicepCurlStageDetector,
  BicepCurlTrackingMode,
  DEFAULT_BICEP_CURL_ARM,
  DEFAULT_BICEP_CURL_STAGE_CONFIG,
} from '../src/utils/bicepCurlStage.ts';
import {
  BicepCurlRepCounter,
  BicepCurlRepState,
} from '../src/utils/bicepCurlCounter.ts';
import {
  BICEP_CURL_EXERCISE_DEFINITION,
  BicepCurlExerciseTracker,
  ExerciseTrackerManager,
  defaultExerciseRegistry,
  isBicepCurlExerciseOutput,
  isSquatExerciseOutput,
} from '../src/exercises/index.ts';
import {
  ExerciseId,
  ExerciseMeasurementKey,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
} from '../src/types/exercise.ts';
import {
  LEFT_ELBOW,
  LEFT_ELBOW_JOINT,
  LEFT_HIP,
  LEFT_SHOULDER,
  LEFT_WRIST,
  RIGHT_ELBOW,
  RIGHT_ELBOW_JOINT,
  RIGHT_HIP,
  RIGHT_SHOULDER,
  RIGHT_WRIST,
  evaluateJointReliability,
  getJointAngle,
  type JointAngleMeasurement,
  type JointKey,
} from '../src/utils/angles.ts';
import { AngleSmoother } from '../src/utils/smoothing.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';
import type { Landmark } from '../src/types/pose.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string): void {
  if (condition) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg}`);
  }
}

function assertClose(
  actual: number | null,
  expected: number,
  tolerance: number,
  msg: string
): void {
  if (actual === null || Math.abs(actual - expected) > tolerance) {
    failed++;
    console.error(
      `  ✗ FAIL [${msg}]: got ${actual}, expected ${expected} (±${tolerance})`
    );
  } else {
    passed++;
    console.log(`  ✓ ${msg} (${actual.toFixed(3)} ≈ ${expected.toFixed(3)})`);
  }
}

function makeElbowJoint(
  key: 'L-Elb' | 'R-Elb',
  smoothedAngle: number | null,
  isReliable: boolean = true,
  rawAngle?: number,
  reasons: string[] = []
): JointAngleMeasurement {
  return {
    key: key as JointKey,
    label: key,
    rawAngle: rawAngle ?? smoothedAngle ?? 0,
    smoothedAngle,
    vertexPx: [360, 640],
    vertexNormalized: [0.5, 0.5],
    reliability: {
      isReliable,
      reasons: isReliable
        ? []
        : reasons.length > 0
          ? reasons
          : ['low visibility'],
      proximalDistPx: 100,
      vertexDistPx: 100,
      upperSegPx: 160,
      lowerSegPx: 160,
    },
    alignRight: key === 'L-Elb',
  };
}

function makeSideLandmarks(): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 });
  }
  pose[LEFT_SHOULDER] = { x: 0.5, y: 0.32, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[RIGHT_SHOULDER] = { x: 0.51, y: 0.32, z: 0.1, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.5, y: 0.56, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[RIGHT_HIP] = { x: 0.51, y: 0.56, z: 0.1, visibility: 0.95, presence: 0.95 };
  return pose;
}

function feedTrajectory(
  tracker: BicepCurlExerciseTracker,
  startT: number,
  segments: Array<{ from: number; to: number; durationSec: number }>,
  arm: ArmSide = ArmSide.LEFT,
  otherAngle: number | null = 166,
  dt: number = 1 / 30
): number {
  let t = startT;
  const sidePose = makeSideLandmarks();

  for (const seg of segments) {
    const steps = Math.max(1, Math.round(seg.durationSec / dt));
    for (let i = 0; i < steps; i++) {
      const frac = (i + 1) / steps;
      const angle = seg.from + frac * (seg.to - seg.from);
      const jointAngles: JointAngleMeasurement[] = [];

      if (arm === ArmSide.LEFT) {
        jointAngles.push(makeElbowJoint('L-Elb', angle, true));
        if (otherAngle !== null) {
          jointAngles.push(makeElbowJoint('R-Elb', otherAngle, true));
        }
      } else {
        jointAngles.push(makeElbowJoint('R-Elb', angle, true));
        if (otherAngle !== null) {
          jointAngles.push(makeElbowJoint('L-Elb', otherAngle, true));
        }
      }

      tracker.update({
        landmarks: sidePose,
        frameDimensions: { width: 720, height: 1280 },
        jointAngles,
        timestampSec: t,
        isTracking: true,
      });
      t += dt;
    }
  }
  return t;
}

const FULL_CURL_SEGMENTS = [
  { from: 168, to: 168, durationSec: 0.2 },
  { from: 168, to: 46, durationSec: 0.65 },
  { from: 46, to: 46, durationSec: 0.2 },
  { from: 46, to: 168, durationSec: 0.65 },
  { from: 168, to: 168, durationSec: 0.2 },
];

// ===========================================================================
// SCENARIOS 1–6: Core Repetition Cycle & Invalid Movement Rejections
// ===========================================================================
console.log('=== SCENARIOS 1–6: Core Cycle, Partials, Contracted Start & Reversals ===');
{
  // 1. One complete repetition
  const tracker1 = new BicepCurlExerciseTracker();
  assert(
    tracker1.getSelectedArm() === DEFAULT_BICEP_CURL_ARM &&
      DEFAULT_BICEP_CURL_ARM === ArmSide.LEFT,
    'Default selected arm is LEFT'
  );
  let t = feedTrajectory(tracker1, 0, FULL_CURL_SEGMENTS, ArmSide.LEFT);
  assert(tracker1.getSnapshot().repetition.reps === 1, '[1] One complete repetition increments counter to 1');
  assert(tracker1.getSnapshot().stage.stage === BicepCurlStage.EXTENDED, '[1] Ends in EXTENDED stage');
  assert(!tracker1.getSnapshot().repetition.isInProgress, '[1] Repetition no longer in progress');

  // 2. Multiple complete repetitions
  t = feedTrajectory(tracker1, t, FULL_CURL_SEGMENTS, ArmSide.LEFT);
  t = feedTrajectory(tracker1, t, FULL_CURL_SEGMENTS, ArmSide.LEFT);
  assert(tracker1.getSnapshot().repetition.reps === 3, '[2] Multiple complete repetitions count 3 accurately');

  // 3. Partial curl (168° -> 90° -> 168°)
  const partialTracker = new BicepCurlExerciseTracker();
  feedTrajectory(partialTracker, 0, [
    { from: 168, to: 168, durationSec: 0.2 },
    { from: 168, to: 90, durationSec: 0.5 },
    { from: 90, to: 90, durationSec: 0.15 },
    { from: 90, to: 168, durationSec: 0.5 },
    { from: 168, to: 168, durationSec: 0.2 },
  ]);
  assert(partialTracker.getSnapshot().repetition.reps === 0, '[3] Partial curl does not count');

  // 4. Starting from contracted position (45° -> 168°)
  const contractedStartTracker = new BicepCurlExerciseTracker();
  let tc = feedTrajectory(contractedStartTracker, 0, [
    { from: 45, to: 45, durationSec: 0.25 },
    { from: 45, to: 168, durationSec: 0.65 },
    { from: 168, to: 168, durationSec: 0.25 },
  ]);
  assert(contractedStartTracker.getSnapshot().repetition.reps === 0, '[4] Starting from CONTRACTED position does not count');
  assert(contractedStartTracker.getSnapshot().repetition.isReady, '[4] Reaching EXTENDED after contracted start arms readiness');
  tc = feedTrajectory(contractedStartTracker, tc, FULL_CURL_SEGMENTS);
  assert(contractedStartTracker.getSnapshot().repetition.reps === 1, '[4] Subsequent full rep after reaching EXTENDED counts 1');

  // 5. Incomplete lowering (168° -> 45° -> 105° -> 45° -> 168°)
  const incompleteLowerTracker = new BicepCurlExerciseTracker();
  feedTrajectory(incompleteLowerTracker, 0, [
    { from: 168, to: 168, durationSec: 0.2 },
    { from: 168, to: 45, durationSec: 0.6 },
    { from: 45, to: 45, durationSec: 0.2 },
    { from: 45, to: 105, durationSec: 0.45 },
    { from: 105, to: 45, durationSec: 0.45 },
    { from: 45, to: 45, durationSec: 0.2 },
    { from: 45, to: 168, durationSec: 0.6 },
    { from: 168, to: 168, durationSec: 0.25 },
  ]);
  assert(incompleteLowerTracker.getSnapshot().repetition.reps === 0, '[5] Incomplete lowering followed by re-curl does not count');

  // 6. Mid-movement reversal & skipped stage unit validation
  const counter = new BicepCurlRepCounter();
  counter.update(BicepCurlStage.EXTENDED);
  counter.update(BicepCurlStage.CURLING);
  const rev1 = counter.update(BicepCurlStage.LOWERING);
  assert(!rev1.isCounting && !rev1.isReady, '[6] Concentric reversal CURLING->LOWERING aborts cycle');
  assert(counter.update(BicepCurlStage.EXTENDED).reps === 0, '[6] Returning to EXTENDED after reversal yields 0 reps');

  // Skipped stage EXTENDED -> CONTRACTED -> LOWERING -> EXTENDED
  counter.update(BicepCurlStage.CONTRACTED);
  counter.update(BicepCurlStage.LOWERING);
  assert(counter.update(BicepCurlStage.EXTENDED).reps === 0, '[6] Skipped stage EXTENDED->CONTRACTED does not count');
}

// ===========================================================================
// SCENARIOS 7–10: Fast/Slow Speeds, Boundary Noise & Static Postures
// ===========================================================================
console.log('\n=== SCENARIOS 7–10: Fast/Slow Movement, Boundary Noise & Static Holds ===');
{
  // 7a. Fast movement (~1.1s total cycle)
  const fastTracker = new BicepCurlExerciseTracker();
  feedTrajectory(fastTracker, 0, [
    { from: 168, to: 168, durationSec: 0.16 },
    { from: 168, to: 44, durationSec: 0.36 },
    { from: 44, to: 44, durationSec: 0.16 },
    { from: 44, to: 168, durationSec: 0.36 },
    { from: 168, to: 168, durationSec: 0.16 },
  ]);
  assert(fastTracker.getSnapshot().repetition.reps === 1, '[7] Fast curl movement counts 1 rep');

  // 7b. Very slow controlled movement (~18s total cycle, < 10°/s velocity via slowTransitionMarginDeg)
  const slowTracker = new BicepCurlExerciseTracker();
  feedTrajectory(
    slowTracker,
    0,
    [
      { from: 166, to: 166, durationSec: 0.3 },
      { from: 166, to: 48, durationSec: 16.0 }, // ~7.375 deg/sec (< 10 deg/sec threshold!)
      { from: 48, to: 48, durationSec: 0.3 },
      { from: 48, to: 166, durationSec: 16.0 }, // ~7.375 deg/sec (< 10 deg/sec threshold!)
      { from: 166, to: 166, durationSec: 0.3 },
    ],
    ArmSide.LEFT,
    166,
    0.05
  );
  assert(slowTracker.getSnapshot().repetition.reps === 1, '[7] Slow controlled curl (<10°/s) counts 1 rep');

  // 8. Threshold boundary noise near 155°/145° and 55°/65°
  const noiseDetector = new BicepCurlStageDetector();
  const noiseCounter = new BicepCurlRepCounter();
  let tn = 0;
  // Confirm EXTENDED first
  for (let i = 0; i < 6; i++) {
    noiseCounter.update(noiseDetector.update(160, null, tn));
    tn += 0.033;
  }
  assert(noiseDetector.stage === BicepCurlStage.EXTENDED, '[8] Initialized EXTENDED before boundary jitter');

  // Oscillate inside hysteresis band (146°..154°) + single-frame sub-100ms dip to 143°
  const jitterAngles = [152, 148, 146, 143, 149, 153, 147, 146, 151, 144, 150];
  let stayedExtended = true;
  for (const ang of jitterAngles) {
    const sr = noiseDetector.update(ang, null, tn);
    noiseCounter.update(sr);
    if (sr.stage !== BicepCurlStage.EXTENDED) stayedExtended = false;
    tn += 0.033;
  }
  assert(stayedExtended, '[8] Hysteresis + debounce suppress boundary jitter without leaving EXTENDED');
  assert(noiseCounter.reps === 0, '[8] Boundary jitter produces 0 false reps');

  // 9. Static extended position (90 frames at ~167°)
  const staticExtTracker = new BicepCurlExerciseTracker();
  feedTrajectory(staticExtTracker, 0, [{ from: 167, to: 167, durationSec: 3.0 }]);
  assert(
    staticExtTracker.getSnapshot().stage.stage === BicepCurlStage.EXTENDED &&
      staticExtTracker.getSnapshot().repetition.reps === 0,
    '[9] Static extended arm stays EXTENDED with 0 reps'
  );

  // 10. Static contracted position (90 frames at ~45°)
  const staticConTracker = new BicepCurlExerciseTracker();
  feedTrajectory(staticConTracker, 0, [{ from: 45, to: 45, durationSec: 3.0 }]);
  assert(
    staticConTracker.getSnapshot().stage.stage === BicepCurlStage.CONTRACTED &&
      staticConTracker.getSnapshot().repetition.reps === 0 &&
      !staticConTracker.getSnapshot().repetition.isReady,
    '[10] Static contracted arm stays CONTRACTED, un-armed, with 0 reps'
  );
}

// ===========================================================================
// SCENARIOS 11–14: Selected-Arm Isolation, Occlusion & NaN/Infinity Safety
// ===========================================================================
console.log('\n=== SCENARIOS 11–14: Selected-Arm Isolation, Occlusion & Invalid Values ===');
{
  const tracker = new BicepCurlExerciseTracker({ selectedArm: ArmSide.LEFT });
  let t = feedTrajectory(tracker, 0, FULL_CURL_SEGMENTS, ArmSide.LEFT);
  assert(tracker.getSnapshot().repetition.reps === 1, 'Baseline 1 rep before occlusion tests');

  // Start curling rep 2
  t = feedTrajectory(tracker, t, [{ from: 168, to: 100, durationSec: 0.4 }], ArmSide.LEFT);
  assert(tracker.getSnapshot().repetition.isInProgress, 'Rep 2 in progress on LEFT arm');

  // 11. Missing selected-arm measurement (even while RIGHT arm is valid!)
  const missingSelectedOut = tracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeElbowJoint('R-Elb', 48, true)],
    timestampSec: t,
    isTracking: true,
  });
  assert(missingSelectedOut.stage.stage === BicepCurlStage.UNKNOWN, '[11] Missing selected arm yields UNKNOWN');
  assert(!missingSelectedOut.repetition.isInProgress, '[11] Missing selected arm aborts incomplete rep');
  assert(missingSelectedOut.repetition.reps === 1, '[11] Missing selected arm preserves completed reps');
  assert(missingSelectedOut.measurements.activeElbowAngle === null, '[11] Opposite arm NOT substituted into activeElbowAngle');
  assertClose(missingSelectedOut.measurements.rightArm.smoothedAngleDeg, 48, 1e-3, '[11] Right arm recorded separately');

  // 12. Unreliable selected-arm measurement (isReliable: false while RIGHT is reliable)
  t = feedTrajectory(tracker, t + 0.05, [
    { from: 168, to: 168, durationSec: 0.2 },
    { from: 168, to: 100, durationSec: 0.4 },
  ]);
  const unreliableSelectedOut = tracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [
      makeElbowJoint('L-Elb', 50, false, 50, ['foreshortened']),
      makeElbowJoint('R-Elb', 50, true),
    ],
    timestampSec: t,
    isTracking: true,
  });
  assert(unreliableSelectedOut.stage.stage === BicepCurlStage.UNKNOWN, '[12] Unreliable selected arm yields UNKNOWN (no fallback)');
  assert(
    unreliableSelectedOut.measurementAvailability[ExerciseMeasurementKey.LEFT_ELBOW_ANGLE].status ===
      MeasurementAvailabilityStatus.UNRELIABLE,
    '[12] Left elbow availability marked UNRELIABLE'
  );
  assert(
    unreliableSelectedOut.measurementAvailability[ExerciseMeasurementKey.RIGHT_ELBOW_ANGLE].status ===
      MeasurementAvailabilityStatus.AVAILABLE,
    '[12] Right elbow availability remains AVAILABLE independently'
  );

  // 13. Non-selected arm occlusion through real shared `angles.ts` + `AngleSmoother` pipeline
  const smoother = new AngleSmoother(0.45);
  const occludedRightTracker = new BicepCurlExerciseTracker({ selectedArm: ArmSide.LEFT });
  const frameW = 720;
  const frameH = 1280;

  function buildPoseForLeftElbowAngle(deg: number): Landmark[] {
    const pose = makeSideLandmarks();
    // Near LEFT arm clearly visible: shoulder at (0.50, 0.32), elbow straight down at (0.50, 0.48)
    const shX = 360;
    const shY = 410;
    const elX = 360;
    const elY = 610;
    const forearmLen = 180;
    // Vector from elbow to shoulder is (0, -200) (straight up). Interior angle `deg` rotates wrist forward:
    const rad = (deg * Math.PI) / 180;
    const wrX = elX + forearmLen * Math.sin(rad);
    const wrY = elY - forearmLen * Math.cos(rad);

    pose[LEFT_SHOULDER] = { x: shX / frameW, y: shY / frameH, z: -0.15, visibility: 0.97, presence: 0.97 };
    pose[LEFT_ELBOW] = { x: elX / frameW, y: elY / frameH, z: -0.15, visibility: 0.97, presence: 0.97 };
    pose[LEFT_WRIST] = { x: wrX / frameW, y: wrY / frameH, z: -0.15, visibility: 0.97, presence: 0.97 };

    // Far RIGHT arm occluded behind body (visibility 0.15 < 0.5, displaced slightly so no vertex overlap)
    pose[RIGHT_SHOULDER] = { x: (shX + 10) / frameW, y: shY / frameH, z: 0.2, visibility: 0.15, presence: 0.4 };
    pose[RIGHT_ELBOW] = { x: (elX + 45) / frameW, y: (elY + 10) / frameH, z: 0.2, visibility: 0.15, presence: 0.4 };
    pose[RIGHT_WRIST] = { x: (elX + 55) / frameW, y: (elY + 150) / frameH, z: 0.2, visibility: 0.15, presence: 0.4 };
    return pose;
  }

  let tp = 0;
  const angleProfile = [
    ...Array(8).fill(168),
    150, 135, 118, 100, 82, 65, 50, 46,
    ...Array(6).fill(46),
    62, 80, 98, 116, 134, 152, 166,
    ...Array(8).fill(168),
  ];
  for (const targetDeg of angleProfile) {
    const pose = buildPoseForLeftElbowAngle(targetDeg);
    const jointAngles: JointAngleMeasurement[] = [];

    for (const [key, triplet, oppTriplet] of [
      ['L-Elb', LEFT_ELBOW_JOINT, RIGHT_ELBOW_JOINT],
      ['R-Elb', RIGHT_ELBOW_JOINT, LEFT_ELBOW_JOINT],
    ] as const) {
      const jd = getJointAngle(pose, triplet, frameW, frameH, 0.5, 0.5);
      const rel = evaluateJointReliability(pose, triplet, oppTriplet, frameW, frameH, 0.5);
      if (jd && rel.isReliable) {
        const sm = smoother.update(key, jd.angle);
        jointAngles.push(makeElbowJoint(key, sm, true, jd.angle));
      } else {
        smoother.reset(key);
      }
    }

    occludedRightTracker.update({
      landmarks: pose,
      frameDimensions: { width: frameW, height: frameH },
      jointAngles,
      timestampSec: tp,
      isTracking: true,
    });
    tp += 1 / 30;
  }
  const occSnap = occludedRightTracker.getSnapshot();
  assert(occSnap.repetition.reps === 1, '[13] Selected LEFT arm completes rep via shared angles+EMA pipeline while RIGHT arm is occluded');
  assert(occSnap.reliability.cameraView === CameraView.SIDE, '[13] Side view detected from landmarks');
  assert(!occSnap.measurements.rightArm.isValid, '[13] Occluded non-selected RIGHT arm remains marked invalid');

  // 14. NaN and Infinite values (both angles and timestamps)
  const nanTracker = new BicepCurlExerciseTracker();
  const nanAngleOut = nanTracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeElbowJoint('L-Elb', Number.NaN, true, Number.NaN)],
    timestampSec: 0.1,
    isTracking: true,
  });
  assert(
    nanAngleOut.stage.stage === BicepCurlStage.UNKNOWN &&
      nanAngleOut.measurements.activeElbowAngle === null,
    '[14] NaN elbow angle rejected safely'
  );

  const infAngleOut = nanTracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeElbowJoint('L-Elb', Number.POSITIVE_INFINITY, true, Number.POSITIVE_INFINITY)],
    timestampSec: 0.2,
    isTracking: true,
  });
  assert(infAngleOut.stage.stage === BicepCurlStage.UNKNOWN, '[14] Infinite elbow angle rejected safely');

  const nanTsOut = nanTracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeElbowJoint('L-Elb', 165, true)],
    timestampSec: Number.NaN,
    isTracking: true,
  });
  assert(
    nanTsOut.stage.stage === BicepCurlStage.UNKNOWN &&
      !nanTsOut.measurements.stageResult.isTimestampValid,
    '[14] NaN timestamp rejected safely'
  );
}

// ===========================================================================
// SCENARIOS 15–17: Duplicate, Out-of-Order & Excessive-Gap Timestamps
// ===========================================================================
console.log('\n=== SCENARIOS 15–17: Timestamp Validation & Gap Protection ===');
{
  const tsTracker = new BicepCurlExerciseTracker();
  let t = feedTrajectory(tsTracker, 0, FULL_CURL_SEGMENTS);
  assert(tsTracker.getSnapshot().repetition.reps === 1, '1 rep completed before duplicate timestamp test');

  // 15. Duplicate timestamp
  const lastTs = t - 1 / 30;
  const dupOut = tsTracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeElbowJoint('L-Elb', 168, true)],
    timestampSec: lastTs,
    isTracking: true,
  });
  assert(
    dupOut.measurements.stageResult.timestampDiscontinuity === 'duplicate' &&
      dupOut.repetition.reps === 1 &&
      !dupOut.repetition.repJustCompleted,
    '[15] Duplicate timestamp does not create extra repetition or corrupt velocity'
  );

  // 16. Out-of-order timestamp
  t = feedTrajectory(tsTracker, t, [{ from: 168, to: 105, durationSec: 0.4 }]);
  assert(tsTracker.getSnapshot().repetition.isInProgress, 'Curling before out-of-order timestamp');
  const oooOut = tsTracker.update({
    landmarks: makeSideLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeElbowJoint('L-Elb', 50, true)],
    timestampSec: t - 0.25,
    isTracking: true,
  });
  assert(
    oooOut.stage.stage === BicepCurlStage.UNKNOWN &&
      oooOut.measurements.stageResult.timestampDiscontinuity === 'out_of_order' &&
      !oooOut.repetition.isInProgress &&
      oooOut.repetition.reps === 1,
    '[16] Out-of-order timestamp resets stage, aborts active rep, and preserves completed reps'
  );

  // 17. Excessive timestamp gap (> 0.50s) cannot join disconnected movement segments
  const gapTracker = new BicepCurlExerciseTracker();
  let tg = feedTrajectory(gapTracker, 0, [
    { from: 168, to: 168, durationSec: 0.2 },
    { from: 168, to: 100, durationSec: 0.4 },
  ]);
  assert(gapTracker.getSnapshot().stage.stage === BicepCurlStage.CURLING, '[17] In CURLING before frame stall');

  // Stall for 1.0s (> maxFrameGapSec = 0.50s), then feed CONTRACTED -> LOWERING -> EXTENDED
  tg += 1.0;
  tg = feedTrajectory(gapTracker, tg, [
    { from: 46, to: 46, durationSec: 0.25 },
    { from: 46, to: 168, durationSec: 0.65 },
    { from: 168, to: 168, durationSec: 0.25 },
  ]);
  assert(
    gapTracker.getSnapshot().repetition.reps === 0,
    '[17] Excessive timestamp gap prevents joining disconnected segments into a valid rep'
  );
  assert(
    gapTracker.getSnapshot().repetition.isReady,
    '[17] Tracker recovers readiness once EXTENDED is re-established after gap'
  );
}

// ===========================================================================
// SCENARIOS 18–21: Tracking Loss in Every Stage, Recovery & Resets
// ===========================================================================
console.log('\n=== SCENARIOS 18–21: Per-Stage Tracking Loss, Recovery & Resets ===');
{
  const stagesToLose: Array<{
    name: BicepCurlStage;
    setup: Array<{ from: number; to: number; durationSec: number }>;
  }> = [
    {
      name: BicepCurlStage.EXTENDED,
      setup: [{ from: 168, to: 168, durationSec: 0.25 }],
    },
    {
      name: BicepCurlStage.CURLING,
      setup: [
        { from: 168, to: 168, durationSec: 0.2 },
        { from: 168, to: 105, durationSec: 0.4 },
      ],
    },
    {
      name: BicepCurlStage.CONTRACTED,
      setup: [
        { from: 168, to: 168, durationSec: 0.2 },
        { from: 168, to: 46, durationSec: 0.6 },
        { from: 46, to: 46, durationSec: 0.2 },
      ],
    },
    {
      name: BicepCurlStage.LOWERING,
      setup: [
        { from: 168, to: 168, durationSec: 0.2 },
        { from: 168, to: 46, durationSec: 0.6 },
        { from: 46, to: 46, durationSec: 0.2 },
        { from: 46, to: 105, durationSec: 0.4 },
      ],
    },
  ];

  // 18 & 19. Tracking loss in each stage + recovery
  for (const item of stagesToLose) {
    const tr = new BicepCurlExerciseTracker();
    let tl = feedTrajectory(tr, 0, FULL_CURL_SEGMENTS);
    assert(tr.getSnapshot().repetition.reps === 1, `Baseline rep=1 before loss in ${item.name}`);

    tl = feedTrajectory(tr, tl, item.setup);
    assert(tr.getSnapshot().stage.stage === item.name, `[18] Reached ${item.name} before tracking loss`);

    const lost = tr.handleTrackingLoss(tl);
    assert(
      lost.stage.stage === BicepCurlStage.UNKNOWN &&
        lost.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST &&
        !lost.repetition.isInProgress &&
        !lost.repetition.isReady &&
        lost.repetition.reps === 1,
      `[18] Tracking loss during ${item.name} aborts active state and preserves reps=1`
    );

    // Trying to finish from CONTRACTED->LOWERING->EXTENDED right after loss must NOT count
    tl = feedTrajectory(tr, tl + 0.05, [
      { from: 46, to: 46, durationSec: 0.2 },
      { from: 46, to: 168, durationSec: 0.6 },
      { from: 168, to: 168, durationSec: 0.2 },
    ]);
    assert(tr.getSnapshot().repetition.reps === 1, `[19] Post-loss fragment after ${item.name} does not count`);

    // Full recovery curl after re-establishing EXTENDED counts rep 2
    tl = feedTrajectory(tr, tl, FULL_CURL_SEGMENTS);
    assert(tr.getSnapshot().repetition.reps === 2, `[19] Full recovery rep after ${item.name} loss increments to 2`);
  }

  // 20 & 21. Camera-switch reset, pause, and explicit resets
  const resetTracker = new BicepCurlExerciseTracker();
  let trTime = feedTrajectory(resetTracker, 0, FULL_CURL_SEGMENTS);
  trTime = feedTrajectory(resetTracker, trTime, [{ from: 168, to: 100, durationSec: 0.4 }]);
  assert(resetTracker.getSnapshot().repetition.isInProgress, 'Rep 2 in progress before camera switch');

  resetTracker.resetInProgressRep();
  assert(
    resetTracker.getSnapshot().repetition.reps === 1 &&
      !resetTracker.getSnapshot().repetition.isInProgress &&
      resetTracker.getSnapshot().stage.stage === BicepCurlStage.UNKNOWN,
    '[21] Camera-switch resetInProgressRep aborts active curl and preserves completed reps=1'
  );

  // Pause operation also preserves completed reps
  trTime = feedTrajectory(resetTracker, trTime + 0.1, [
    { from: 168, to: 168, durationSec: 0.2 },
    { from: 168, to: 100, durationSec: 0.4 },
  ]);
  const pausedSnap = resetTracker.pause();
  assert(
    pausedSnap.lifecycleStatus === TrackerLifecycleStatus.PAUSED &&
      pausedSnap.repetition.reps === 1 &&
      !pausedSnap.repetition.isInProgress,
    '[21] pause() aborts incomplete rep and preserves completed reps=1'
  );

  resetTracker.resetReps();
  assert(resetTracker.getSnapshot().repetition.reps === 0, '[20] resetReps clears repetition count to 0');

  trTime = feedTrajectory(resetTracker, trTime + 0.1, FULL_CURL_SEGMENTS);
  assert(resetTracker.getSnapshot().repetition.reps === 1, 'Counted 1 rep before resetSession');
  resetTracker.resetSession();
  assert(
    resetTracker.getSnapshot().repetition.reps === 0 &&
      resetTracker.getSnapshot().lifecycleStatus === TrackerLifecycleStatus.UNINITIALIZED &&
      resetTracker.getSnapshot().stage.stage === BicepCurlStage.UNKNOWN,
    '[20] Explicit resetSession clears reps and restores UNINITIALIZED state'
  );
}

// ===========================================================================
// SCENARIOS 22–26: Left/Right Arm, Mid-Rep Arm Switch, Registry & Squat Switch
// ===========================================================================
console.log('\n=== SCENARIOS 22–26: Arm Selection, Registry & Squat<->Curl Switching ===');
{
  // 22. Left-arm tracking
  const leftTracker = new BicepCurlExerciseTracker({ selectedArm: ArmSide.LEFT });
  feedTrajectory(leftTracker, 0, FULL_CURL_SEGMENTS, ArmSide.LEFT, null);
  assert(
    leftTracker.getSnapshot().repetition.reps === 1 &&
      leftTracker.getSnapshot().diagnostics.activeSource === 'left',
    '[22] Left-arm tracking counts rep using L-Elb (landmarks 11, 13, 15)'
  );

  // 23. Right-arm tracking
  const rightTracker = new BicepCurlExerciseTracker({ selectedArm: ArmSide.RIGHT });
  let ta = feedTrajectory(rightTracker, 0, FULL_CURL_SEGMENTS, ArmSide.RIGHT, null);
  assert(
    rightTracker.getSnapshot().repetition.reps === 1 &&
      rightTracker.getSnapshot().diagnostics.activeSource === 'right',
    '[23] Right-arm tracking counts rep using R-Elb (landmarks 12, 14, 16)'
  );

  // 24. Selected-arm switching mid-repetition
  ta = feedTrajectory(rightTracker, ta, [{ from: 168, to: 90, durationSec: 0.45 }], ArmSide.RIGHT, 168);
  assert(rightTracker.getSnapshot().repetition.isInProgress, '[24] RIGHT arm rep 2 in progress before arm switch');
  const armChanged = rightTracker.setSelectedArm(ArmSide.LEFT);
  assert(
    armChanged &&
      rightTracker.getSelectedArm() === ArmSide.LEFT &&
      rightTracker.getSnapshot().repetition.reps === 1 &&
      !rightTracker.getSnapshot().repetition.isInProgress &&
      rightTracker.getSnapshot().stage.stage === BicepCurlStage.UNKNOWN,
    '[24] Switching selected arm mid-rep aborts incomplete rep and preserves completed reps=1'
  );
  // Attempting to finish RIGHT arm's curl or starting LEFT from CONTRACTED does not count
  ta = feedTrajectory(rightTracker, ta, [
    { from: 45, to: 45, durationSec: 0.2 },
    { from: 45, to: 168, durationSec: 0.6 },
    { from: 168, to: 168, durationSec: 0.2 },
  ], ArmSide.LEFT, 168);
  assert(rightTracker.getSnapshot().repetition.reps === 1, '[24] Post-switch un-armed lowering does not count');
  feedTrajectory(rightTracker, ta, FULL_CURL_SEGMENTS, ArmSide.LEFT, null);
  assert(rightTracker.getSnapshot().repetition.reps === 2, '[24] Subsequent full LEFT arm rep increments total to 2');

  // 25. Exercise registry integration
  const regDef = defaultExerciseRegistry.get(ExerciseId.BICEP_CURL)!;
  assert(regDef !== undefined && regDef.isImplemented, '[25] bicep_curl is registered and implemented in defaultExerciseRegistry');
  assert(regDef.displayName === 'Bicep Curl', '[25] Display name is Bicep Curl');
  assert(
    regDef.supportedCameraViews.length === 1 && regDef.supportedCameraViews[0] === CameraView.SIDE,
    '[25] Side view registered as preferred supported view (front/45° not marked validated)'
  );
  assert(
    regDef.cameraViewMetadata?.unvalidatedViews?.includes(CameraView.FRONT) === true &&
      regDef.cameraViewMetadata?.unvalidatedViews?.includes(CameraView.THREE_QUARTER) === true,
    '[25] Front and three-quarter views explicitly documented as unvalidated'
  );
  assert(
    regDef.armConfiguration?.defaultArm === ArmSide.LEFT &&
      regDef.armConfiguration?.defaultMode === BicepCurlTrackingMode.SINGLE_ARM &&
      regDef.armConfiguration?.requiresOnlySelectedArmInSingleMode === true,
    '[25] Arm configuration metadata accurately describes single-arm tracking'
  );
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.PUSH_UP), '[25] push_up is also available alongside squat and bicep_curl');
  assert(
    DEFAULT_BICEP_CURL_STAGE_CONFIG.extendedEnterDeg === 155 &&
      DEFAULT_BICEP_CURL_STAGE_CONFIG.extendedExitDeg === 145 &&
      DEFAULT_BICEP_CURL_STAGE_CONFIG.contractedEnterDeg === 55 &&
      DEFAULT_BICEP_CURL_STAGE_CONFIG.contractedExitDeg === 65 &&
      DEFAULT_BICEP_CURL_STAGE_CONFIG.minVelocityDegPerSec === 10 &&
      DEFAULT_BICEP_CURL_STAGE_CONFIG.velocityWindowSec === 0.1 &&
      DEFAULT_BICEP_CURL_STAGE_CONFIG.minStateDurationSec === 0.1,
    '[25] Provisional engineering thresholds match specification exactly'
  );

  // 26. Squat <-> Bicep Curl switching through ExerciseTrackerManager
  const manager = new ExerciseTrackerManager();
  assert(manager.getActiveExerciseId() === ExerciseId.SQUAT, '[26] Manager defaults to squat');

  // Complete 1 squat rep + start 2nd squat descent
  let tm = 0;
  const sidePose = makeSideLandmarks();
  const squatProfile = [
    ...Array(5).fill([175, 172]),
    [155, 150], [135, 132], [115, 118], [100, 105],
    ...Array(5).fill([100, 105]),
    [120, 122], [140, 138], [162, 158],
    ...Array(5).fill([175, 172]),
    // Start 2nd squat descent
    [145, 140], [135, 130], [128, 126], [122, 122],
  ];
  for (const [k, h] of squatProfile) {
    manager.update({
      landmarks: sidePose,
      frameDimensions: { width: 720, height: 1280 },
      jointAngles: [
        { ...makeElbowJoint('L-Elb', 165), key: 'L-Knee', label: 'L-Knee', rawAngle: k, smoothedAngle: k },
        { ...makeElbowJoint('R-Elb', 165), key: 'R-Knee', label: 'R-Knee', rawAngle: k, smoothedAngle: k },
        { ...makeElbowJoint('L-Elb', 165), key: 'L-Hip', label: 'L-Hip', rawAngle: h, smoothedAngle: h },
        { ...makeElbowJoint('R-Elb', 165), key: 'R-Hip', label: 'R-Hip', rawAngle: h, smoothedAngle: h },
      ],
      timestampSec: tm,
      isTracking: true,
    });
    tm += 0.05;
  }
  assert(
    isSquatExerciseOutput(manager.getSnapshot()) &&
      manager.getSnapshot().repetition.reps === 1 &&
      manager.getSnapshot().repetition.isInProgress,
    '[26] Completed 1 squat rep with 2nd rep in progress before switch'
  );

  // Switch Squat -> Bicep Curl (RIGHT arm)
  const curlStatus = manager.selectExercise(ExerciseId.BICEP_CURL, {
    trackerOptions: { selectedArm: ArmSide.RIGHT },
  });
  assert(curlStatus.isSupported && curlStatus.isImplemented, '[26] Switched manager to bicep_curl');
  const initCurlSnap = manager.getSnapshot();
  assert(
    isBicepCurlExerciseOutput(initCurlSnap) &&
      !isSquatExerciseOutput(initCurlSnap) &&
      initCurlSnap.repetition.reps === 0 &&
      !initCurlSnap.repetition.isInProgress &&
      initCurlSnap.measurements.selectedArm === ArmSide.RIGHT,
    '[26] Bicep curl output is isolated from squat state and not recognized as squat output'
  );

  // Complete 1 RIGHT-arm bicep curl through ExerciseTrackerManager
  for (const seg of FULL_CURL_SEGMENTS) {
    const steps = Math.max(1, Math.round(seg.durationSec / (1 / 30)));
    for (let i = 0; i < steps; i++) {
      const ang = seg.from + ((i + 1) / steps) * (seg.to - seg.from);
      manager.update({
        landmarks: sidePose,
        frameDimensions: { width: 720, height: 1280 },
        jointAngles: [makeElbowJoint('R-Elb', ang, true)],
        timestampSec: tm,
        isTracking: true,
      });
      tm += 1 / 30;
    }
  }
  assert(manager.getSnapshot().repetition.reps === 1, '[26] Bicep curl counted 1 RIGHT-arm rep through ExerciseTrackerManager');

  // Switch Bicep Curl -> Squat
  const backToSquat = manager.selectExercise(ExerciseId.SQUAT);
  assert(backToSquat.isImplemented, '[26] Switched manager back to squat');
  assert(
    isSquatExerciseOutput(manager.getSnapshot()) &&
      manager.getSnapshot().repetition.reps === 0 &&
      !manager.getSnapshot().repetition.isInProgress,
    '[26] Switching back to squat starts clean session with 0 reps (zero state leakage)'
  );
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
