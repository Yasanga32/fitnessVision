/**
 * Comprehensive Automated Unit & Integration Tests for STEP 6.1.3 —
 * Push-Up Movement Tracking and Repetition Counting.
 *
 * Covers all 33 required scenarios:
 *  1. Single complete push-up
 *  2. Multiple complete push-ups
 *  3. Partial push-up
 *  4. Starting at BOTTOM
 *  5. Incomplete ascent
 *  6. Mid-movement reversal
 *  7. Fast and slow repetitions
 *  8. Noise near thresholds
 *  9. Static TOP position
 * 10. Static BOTTOM position
 * 11. Standing elbow flexion (rejected by position gate)
 * 12. Seated bicep curl movements (rejected by position gate)
 * 13. Invalid push-up position (supine arm press / folded knees)
 * 14. Position eligibility lost during a repetition
 * 15. Missing shoulder, hip, ankle or wrist landmarks
 * 16. Selected-side occlusion
 * 17. Non-selected-side occlusion
 * 18. Unsupported camera observations (frontal/head-on & foreshortened views)
 * 19. Invalid and non-finite coordinates or angles
 * 20. Duplicate timestamps
 * 21. Out-of-order timestamps
 * 22. Excessive frame gaps
 * 23. Tracking loss during each movement stage (TOP, DESCENDING, BOTTOM, ASCENDING)
 * 24. Recovery after tracking loss
 * 25. Explicit reset
 * 26. Camera-switch equivalent reset (resetInProgressRep & pause)
 * 27. Left/right anatomical side selection
 * 28. Side switching mid-repetition
 * 29. Exercise registry integration
 * 30. Switching between all three exercise trackers (Squat <-> Curl <-> Push-Up)
 * 31. No tracker instance state leakage
 * 32. Independent position eligibility & hip-displacement geometry validation
 * 33. Existing squat and bicep curl regression coverage through ExerciseTrackerManager
 */

import {
  AnatomicalSide,
  ExerciseId,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
} from '../src/types/exercise.ts';
import {
  DEFAULT_PUSH_UP_POSITION_CONFIG,
  PushUpEligibilityStatus,
  PushUpPositionGate,
  calculateProjectedHipDisplacement,
  evaluatePushUpPositionFrame,
} from '../src/utils/pushUpPosition.ts';
import {
  DEFAULT_PUSH_UP_SIDE,
  DEFAULT_PUSH_UP_STAGE_CONFIG,
  PushUpStage,
  PushUpStageDetector,
} from '../src/utils/pushUpStage.ts';
import { PushUpRepCounter } from '../src/utils/pushUpCounter.ts';
import { ArmSide } from '../src/utils/bicepCurlStage.ts';
import {
  ExerciseTrackerManager,
  PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
  PushUpExerciseTracker,
  defaultExerciseRegistry,
  isBicepCurlExerciseOutput,
  isPushUpExerciseOutput,
  isSquatExerciseOutput,
} from '../src/exercises/index.ts';
import {
  LEFT_ANKLE,
  LEFT_ELBOW,
  LEFT_ELBOW_JOINT,
  LEFT_HIP,
  LEFT_HIP_JOINT,
  LEFT_KNEE,
  LEFT_KNEE_JOINT,
  LEFT_SHOULDER,
  LEFT_WRIST,
  RIGHT_ANKLE,
  RIGHT_ELBOW,
  RIGHT_ELBOW_JOINT,
  RIGHT_HIP,
  RIGHT_HIP_JOINT,
  RIGHT_KNEE,
  RIGHT_KNEE_JOINT,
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

const FRAME_W = 720;
const FRAME_H = 1280;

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

/**
 * Construct a biomechanically realistic 2D lateral floor push-up pose in
 * normalized [0, 1] coordinates on a 720x1280 frame, placing the selected
 * elbow vertex so the interior shoulder-elbow-wrist angle equals `elbowDeg`.
 */
function makeFloorPushUpPose(
  elbowDeg: number,
  options: {
    side?: AnatomicalSide;
    occludeOppositeSide?: boolean;
    hipSagPx?: number;
  } = {}
): Landmark[] {
  const side = options.side ?? AnatomicalSide.LEFT;
  const occludeOpposite = options.occludeOppositeSide ?? false;
  const hipSagPx = options.hipSagPx ?? 0;

  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 });
  }

  // Interpolate shoulder height smoothly between TOP (166° -> y=650) and BOTTOM (85° -> y=795)
  const clamped = Math.max(75, Math.min(175, elbowDeg));
  const depthFrac = Math.max(0, Math.min(1, (166 - clamped) / (166 - 85)));

  const shX = 195 - depthFrac * 10;
  const shY = 650 + depthFrac * 145;
  const wrX = 180;
  const wrY = 838;
  const ankX = 600;
  const ankY = 820;

  const hipX = shX + 0.48 * (ankX - shX);
  const hipY = shY + 0.48 * (ankY - shY) + hipSagPx;
  const kneeX = 0.5 * (hipX + ankX);
  const kneeY = 0.5 * (hipY + ankY);

  // Solve exact elbow vertex position from chord S->W for interior angle `elbowDeg`
  const dx = wrX - shX;
  const dy = wrY - shY;
  const chord = Math.hypot(dx, dy);
  const halfRad = ((elbowDeg * Math.PI) / 180) * 0.5;
  const h = chord / (2 * Math.tan(Math.max(0.05, halfRad)));
  const midX = 0.5 * (shX + wrX);
  const midY = 0.5 * (shY + wrY);
  // Unit normal pointing backward toward torso/feet (+X)
  const nx = dy / chord;
  const ny = -dx / chord;
  const elX = midX + h * nx;
  const elY = midY + h * ny;

  const selIndices =
    side === AnatomicalSide.LEFT
      ? {
          sh: LEFT_SHOULDER,
          el: LEFT_ELBOW,
          wr: LEFT_WRIST,
          hip: LEFT_HIP,
          kn: LEFT_KNEE,
          ank: LEFT_ANKLE,
        }
      : {
          sh: RIGHT_SHOULDER,
          el: RIGHT_ELBOW,
          wr: RIGHT_WRIST,
          hip: RIGHT_HIP,
          kn: RIGHT_KNEE,
          ank: RIGHT_ANKLE,
        };

  const oppIndices =
    side === AnatomicalSide.LEFT
      ? {
          sh: RIGHT_SHOULDER,
          el: RIGHT_ELBOW,
          wr: RIGHT_WRIST,
          hip: RIGHT_HIP,
          kn: RIGHT_KNEE,
          ank: RIGHT_ANKLE,
        }
      : {
          sh: LEFT_SHOULDER,
          el: LEFT_ELBOW,
          wr: LEFT_WRIST,
          hip: LEFT_HIP,
          kn: LEFT_KNEE,
          ank: LEFT_ANKLE,
        };

  pose[selIndices.sh] = { x: shX / FRAME_W, y: shY / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[selIndices.el] = { x: elX / FRAME_W, y: elY / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[selIndices.wr] = { x: wrX / FRAME_W, y: wrY / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[selIndices.hip] = { x: hipX / FRAME_W, y: hipY / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[selIndices.kn] = { x: kneeX / FRAME_W, y: kneeY / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[selIndices.ank] = { x: ankX / FRAME_W, y: ankY / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };

  const oppVis = occludeOpposite ? 0.15 : 0.88;
  const oppPres = occludeOpposite ? 0.35 : 0.9;
  // Offset far-side joints slightly in X/Y (>36px on vertices) to represent natural camera perspective without 2D vertex overlap
  pose[oppIndices.sh] = { x: (shX + 18) / FRAME_W, y: (shY - 8) / FRAME_H, z: 0.18, visibility: oppVis, presence: oppPres };
  pose[oppIndices.el] = { x: (elX + 44) / FRAME_W, y: (elY - 10) / FRAME_H, z: 0.18, visibility: oppVis, presence: oppPres };
  pose[oppIndices.wr] = { x: (wrX + 42) / FRAME_W, y: (wrY - 8) / FRAME_H, z: 0.18, visibility: oppVis, presence: oppPres };
  pose[oppIndices.hip] = { x: (hipX + 42) / FRAME_W, y: (hipY - 8) / FRAME_H, z: 0.18, visibility: oppVis, presence: oppPres };
  pose[oppIndices.kn] = { x: (kneeX + 42) / FRAME_W, y: (kneeY - 8) / FRAME_H, z: 0.18, visibility: oppVis, presence: oppPres };
  pose[oppIndices.ank] = { x: (ankX + 42) / FRAME_W, y: (ankY - 8) / FRAME_H, z: 0.18, visibility: oppVis, presence: oppPres };

  return pose;
}

function makeStandingCurlPose(elbowDeg: number): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.96, presence: 0.96 });
  }
  const shX = 360;
  const shY = 320;
  const elX = 360;
  const elY = 500;
  const rad = (elbowDeg * Math.PI) / 180;
  const wrX = elX + 160 * Math.sin(rad);
  const wrY = elY - 160 * Math.cos(rad);

  pose[LEFT_SHOULDER] = { x: shX / FRAME_W, y: shY / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_ELBOW] = { x: elX / FRAME_W, y: elY / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_WRIST] = { x: wrX / FRAME_W, y: wrY / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_HIP] = { x: 360 / FRAME_W, y: 660 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_KNEE] = { x: 360 / FRAME_W, y: 880 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_ANKLE] = { x: 360 / FRAME_W, y: 1100 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };

  pose[RIGHT_SHOULDER] = { x: 374 / FRAME_W, y: shY / FRAME_H, z: 0.1, visibility: 0.9, presence: 0.9 };
  pose[RIGHT_HIP] = { x: 374 / FRAME_W, y: 660 / FRAME_H, z: 0.1, visibility: 0.9, presence: 0.9 };
  return pose;
}

function makeSeatedCurlPose(elbowDeg: number): Landmark[] {
  const pose = makeStandingCurlPose(elbowDeg);
  // Seated: upright torso (shoulder y=360, hip y=660), thighs horizontal (knee x=540, y=665), shins vertical (ankle x=545, y=940)
  pose[LEFT_SHOULDER] = { x: 350 / FRAME_W, y: 360 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_HIP] = { x: 360 / FRAME_W, y: 660 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_KNEE] = { x: 540 / FRAME_W, y: 665 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[LEFT_ANKLE] = { x: 545 / FRAME_W, y: 940 / FRAME_H, z: -0.1, visibility: 0.96, presence: 0.96 };
  return pose;
}

function makeJoint(
  key: JointKey,
  angle: number | null,
  isReliable: boolean = true,
  reasons: string[] = []
): JointAngleMeasurement {
  return {
    key,
    label: key,
    rawAngle: angle ?? 0,
    smoothedAngle: isReliable ? angle : null,
    vertexPx: [300, 750],
    vertexNormalized: [0.4, 0.6],
    reliability: {
      isReliable,
      reasons: isReliable ? [] : reasons.length > 0 ? reasons : ['low visibility'],
      proximalDistPx: 80,
      vertexDistPx: 80,
      upperSegPx: 140,
      lowerSegPx: 140,
    },
    alignRight: key.startsWith('L-'),
  };
}

function feedPushUpSegments(
  tracker: PushUpExerciseTracker,
  startT: number,
  segments: Array<{ from: number; to: number; durationSec: number }>,
  options: {
    side?: AnatomicalSide;
    occludeOppositeSide?: boolean;
    hipSagPx?: number;
    poseBuilder?: (deg: number) => Landmark[];
    dt?: number;
  } = {}
): number {
  let t = startT;
  const side = options.side ?? AnatomicalSide.LEFT;
  const dt = options.dt ?? 1 / 30;
  const elbKey: JointKey = side === AnatomicalSide.LEFT ? 'L-Elb' : 'R-Elb';
  const oppElbKey: JointKey = side === AnatomicalSide.LEFT ? 'R-Elb' : 'L-Elb';
  const hipKey: JointKey = side === AnatomicalSide.LEFT ? 'L-Hip' : 'R-Hip';
  const kneeKey: JointKey = side === AnatomicalSide.LEFT ? 'L-Knee' : 'R-Knee';

  for (const seg of segments) {
    const steps = Math.max(1, Math.round(seg.durationSec / dt));
    for (let i = 0; i < steps; i++) {
      const frac = (i + 1) / steps;
      const deg = seg.from + frac * (seg.to - seg.from);
      const pose = options.poseBuilder
        ? options.poseBuilder(deg)
        : makeFloorPushUpPose(deg, {
            side,
            occludeOppositeSide: options.occludeOppositeSide,
            hipSagPx: options.hipSagPx,
          });

      const jointAngles: JointAngleMeasurement[] = [
        makeJoint(elbKey, deg, true),
        makeJoint(hipKey, 172, true),
        makeJoint(kneeKey, 176, true),
      ];
      if (!options.occludeOppositeSide) {
        jointAngles.push(makeJoint(oppElbKey, 166, true));
      }

      tracker.update({
        landmarks: pose,
        frameDimensions: { width: FRAME_W, height: FRAME_H },
        jointAngles,
        timestampSec: t,
        isTracking: true,
      });
      t += dt;
    }
  }
  return t;
}

const STANDARD_PUSH_UP_SEGMENTS = [
  { from: 166, to: 166, durationSec: 0.25 },
  { from: 166, to: 86, durationSec: 0.6 },
  { from: 86, to: 86, durationSec: 0.2 },
  { from: 86, to: 166, durationSec: 0.6 },
  { from: 166, to: 166, durationSec: 0.25 },
];

// ===========================================================================
// SCENARIOS 1–10: Core Push-Up Cycle, Speeds, Noise & Static Holds
// ===========================================================================
console.log('=== SCENARIOS 1–10: Core Push-Up Cycle, Speeds, Noise & Static Holds ===');
{
  // 1 & 2. Single and multiple complete push-ups (including mild hip sag so non-perfect plank still counts!)
  const tracker = new PushUpExerciseTracker();
  assert(tracker.getSelectedSide() === DEFAULT_PUSH_UP_SIDE, 'Default push-up side is LEFT');
  let t = feedPushUpSegments(tracker, 0, STANDARD_PUSH_UP_SEGMENTS, { hipSagPx: 22 });
  assert(tracker.getSnapshot().repetition.reps === 1, '[1] Single complete floor push-up counts 1 rep (even with mild hip sag)');
  assert(tracker.getSnapshot().stage.stage === PushUpStage.TOP, '[1] Ends in TOP stage');

  t = feedPushUpSegments(tracker, t, STANDARD_PUSH_UP_SEGMENTS);
  t = feedPushUpSegments(tracker, t, STANDARD_PUSH_UP_SEGMENTS);
  assert(tracker.getSnapshot().repetition.reps === 3, '[2] Multiple complete push-ups count 3 reps');

  // 3. Partial push-up (166° -> 115° -> 166°)
  const partialTracker = new PushUpExerciseTracker();
  feedPushUpSegments(partialTracker, 0, [
    { from: 166, to: 166, durationSec: 0.25 },
    { from: 166, to: 115, durationSec: 0.45 },
    { from: 115, to: 166, durationSec: 0.45 },
    { from: 166, to: 166, durationSec: 0.25 },
  ]);
  assert(partialTracker.getSnapshot().repetition.reps === 0, '[3] Partial push-up above 95° does not count');

  // 4. Starting at BOTTOM (86° -> 166°)
  const bottomStartTracker = new PushUpExerciseTracker();
  let tb = feedPushUpSegments(bottomStartTracker, 0, [
    { from: 86, to: 86, durationSec: 0.25 },
    { from: 86, to: 166, durationSec: 0.6 },
    { from: 166, to: 166, durationSec: 0.25 },
  ]);
  assert(bottomStartTracker.getSnapshot().repetition.reps === 0, '[4] Starting at BOTTOM without establishing TOP does not count');
  assert(bottomStartTracker.getSnapshot().repetition.isReady, '[4] Reaching TOP after bottom start arms readiness');
  tb = feedPushUpSegments(bottomStartTracker, tb, STANDARD_PUSH_UP_SEGMENTS);
  assert(bottomStartTracker.getSnapshot().repetition.reps === 1, '[4] Subsequent full push-up counts 1');

  // 5. Incomplete ascent (166° -> 86° -> 126° -> 86° -> 166°)
  const incAscentTracker = new PushUpExerciseTracker();
  feedPushUpSegments(incAscentTracker, 0, [
    { from: 166, to: 166, durationSec: 0.25 },
    { from: 166, to: 86, durationSec: 0.55 },
    { from: 86, to: 86, durationSec: 0.2 },
    { from: 86, to: 126, durationSec: 0.4 },
    { from: 126, to: 86, durationSec: 0.4 },
    { from: 86, to: 86, durationSec: 0.2 },
    { from: 86, to: 166, durationSec: 0.55 },
    { from: 166, to: 166, durationSec: 0.25 },
  ]);
  assert(incAscentTracker.getSnapshot().repetition.reps === 0, '[5] Incomplete ascent with mid-rep re-descent does not count');

  // 6. Mid-movement reversal & skipped stage
  const revCounter = new PushUpRepCounter();
  revCounter.update(PushUpStage.TOP);
  revCounter.update(PushUpStage.DESCENDING);
  const revRes = revCounter.update(PushUpStage.ASCENDING);
  assert(!revRes.isCounting && !revRes.isReady, '[6] Mid-descent reversal DESCENDING->ASCENDING aborts cycle');
  assert(revCounter.update(PushUpStage.TOP).reps === 0, '[6] Returning to TOP after reversal yields 0 reps');
  revCounter.update(PushUpStage.BOTTOM);
  revCounter.update(PushUpStage.ASCENDING);
  assert(revCounter.update(PushUpStage.TOP).reps === 0, '[6] Skipped DESCENDING (TOP->BOTTOM) does not count');

  // 7. Fast and slow repetitions
  const fastTracker = new PushUpExerciseTracker();
  feedPushUpSegments(fastTracker, 0, [
    { from: 166, to: 166, durationSec: 0.2 },
    { from: 166, to: 85, durationSec: 0.35 },
    { from: 85, to: 85, durationSec: 0.16 },
    { from: 85, to: 166, durationSec: 0.35 },
    { from: 166, to: 166, durationSec: 0.2 },
  ]);
  assert(fastTracker.getSnapshot().repetition.reps === 1, '[7] Fast push-up repetition counts 1');

  const slowTracker = new PushUpExerciseTracker();
  feedPushUpSegments(
    slowTracker,
    0,
    [
      { from: 165, to: 165, durationSec: 0.3 },
      { from: 165, to: 88, durationSec: 12.0 }, // ~6.4 deg/sec (< 10 deg/sec velocity threshold)
      { from: 88, to: 88, durationSec: 0.3 },
      { from: 88, to: 165, durationSec: 12.0 }, // ~6.4 deg/sec (< 10 deg/sec velocity threshold)
      { from: 165, to: 165, durationSec: 0.3 },
    ],
    { dt: 0.05 }
  );
  assert(slowTracker.getSnapshot().repetition.reps === 1, '[7] Slow controlled push-up (<10°/s) counts 1');

  // 8. Noise near thresholds (145°..155° top band & 95°..105° bottom band)
  const noiseDetector = new PushUpStageDetector();
  let tn = 0;
  for (let i = 0; i < 5; i++) {
    noiseDetector.update(162, null, tn, PushUpEligibilityStatus.ELIGIBLE);
    tn += 0.033;
  }
  let heldTop = true;
  for (const ang of [153, 148, 146, 144, 150, 147, 154, 146]) {
    if (noiseDetector.update(ang, null, tn, PushUpEligibilityStatus.ELIGIBLE).stage !== PushUpStage.TOP) {
      heldTop = false;
    }
    tn += 0.033;
  }
  assert(heldTop, '[8] Hysteresis and debounce suppress boundary noise near topExitDeg');

  // 9. Static TOP position
  const staticTopTracker = new PushUpExerciseTracker();
  feedPushUpSegments(staticTopTracker, 0, [{ from: 166, to: 166, durationSec: 2.5 }]);
  assert(
    staticTopTracker.getSnapshot().stage.stage === PushUpStage.TOP &&
      staticTopTracker.getSnapshot().repetition.reps === 0,
    '[9] Static TOP plank stays TOP with 0 reps'
  );

  // 10. Static BOTTOM position
  const staticBottomTracker = new PushUpExerciseTracker();
  feedPushUpSegments(staticBottomTracker, 0, [{ from: 86, to: 86, durationSec: 2.5 }]);
  assert(
    staticBottomTracker.getSnapshot().stage.stage === PushUpStage.BOTTOM &&
      staticBottomTracker.getSnapshot().repetition.reps === 0 &&
      !staticBottomTracker.getSnapshot().repetition.isReady,
    '[10] Static BOTTOM hold stays BOTTOM, un-armed, with 0 reps'
  );
}

// ===========================================================================
// SCENARIOS 11–19 & 32: Position Eligibility, Landmarks, Views & Diagnostics
// ===========================================================================
console.log('\n=== SCENARIOS 11–19 & 32: Position Eligibility, Occlusion & Diagnostics ===');
{
  // 11. Standing elbow flexion rejected
  const standingTracker = new PushUpExerciseTracker();
  feedPushUpSegments(standingTracker, 0, STANDARD_PUSH_UP_SEGMENTS, {
    poseBuilder: (deg) => makeStandingCurlPose(deg),
  });
  assert(
    standingTracker.getSnapshot().repetition.reps === 0 &&
      standingTracker.getSnapshot().measurements.positionEligibility.status ===
        PushUpEligibilityStatus.NOT_ELIGIBLE,
    '[11] Standing elbow flexion is rejected as NOT_ELIGIBLE with 0 push-up reps'
  );

  // 12. Seated bicep curl movements rejected
  const seatedTracker = new PushUpExerciseTracker();
  feedPushUpSegments(seatedTracker, 0, STANDARD_PUSH_UP_SEGMENTS, {
    poseBuilder: (deg) => makeSeatedCurlPose(deg),
  });
  assert(
    seatedTracker.getSnapshot().repetition.reps === 0 &&
      seatedTracker.getSnapshot().measurements.positionEligibility.status ===
        PushUpEligibilityStatus.NOT_ELIGIBLE,
    '[12] Seated bicep curl movement is rejected as NOT_ELIGIBLE with 0 push-up reps'
  );

  // 13. Invalid push-up position (supine arm press pushing wrist far above shoulder in image Y)
  const supinePose = makeFloorPushUpPose(165);
  supinePose[LEFT_WRIST] = { x: 195 / FRAME_W, y: 420 / FRAME_H, z: -0.15, visibility: 0.97, presence: 0.97 };
  const supineRes = evaluatePushUpPositionFrame(supinePose, FRAME_W, FRAME_H, AnatomicalSide.LEFT);
  assert(
    supineRes.status === PushUpEligibilityStatus.NOT_ELIGIBLE,
    '[13] Supine posture with wrist raised above shoulder is rejected as NOT_ELIGIBLE'
  );

  // 14. Position eligibility lost during a repetition aborts incomplete rep & preserves prior count
  const lossEligTracker = new PushUpExerciseTracker();
  let te = feedPushUpSegments(lossEligTracker, 0, STANDARD_PUSH_UP_SEGMENTS);
  assert(lossEligTracker.getSnapshot().repetition.reps === 1, 'Completed 1 rep before eligibility drop');
  te = feedPushUpSegments(lossEligTracker, te, [{ from: 166, to: 110, durationSec: 0.4 }]);
  assert(lossEligTracker.getSnapshot().repetition.isInProgress, 'Rep 2 descending before standing up');

  // User stands up mid-rep
  te = feedPushUpSegments(
    lossEligTracker,
    te,
    [
      { from: 86, to: 86, durationSec: 0.2 },
      { from: 86, to: 166, durationSec: 0.5 },
    ],
    { poseBuilder: (deg) => makeStandingCurlPose(deg) }
  );
  assert(
    lossEligTracker.getSnapshot().repetition.reps === 1 &&
      !lossEligTracker.getSnapshot().repetition.isInProgress &&
      lossEligTracker.getSnapshot().stage.stage === PushUpStage.UNKNOWN,
    '[14] Losing position eligibility mid-rep aborts incomplete rep and preserves reps=1'
  );

  // 15. Missing shoulder, hip, ankle, or wrist landmarks -> CANNOT_ASSESS
  for (const [name, lmIdx] of [
    ['shoulder', LEFT_SHOULDER],
    ['hip', LEFT_HIP],
    ['ankle', LEFT_ANKLE],
    ['wrist', LEFT_WRIST],
  ] as const) {
    const p = makeFloorPushUpPose(160);
    p[lmIdx] = { ...p[lmIdx], visibility: 0.1 };
    const r = evaluatePushUpPositionFrame(p, FRAME_W, FRAME_H, AnatomicalSide.LEFT);
    assert(
      r.status === PushUpEligibilityStatus.CANNOT_ASSESS,
      `[15] Low-visibility ${name} landmark yields CANNOT_ASSESS`
    );
  }

  // 16. Selected-side occlusion (while opposite side is reliable -> never substitutes opposite side)
  const selOccTracker = new PushUpExerciseTracker({ selectedSide: AnatomicalSide.LEFT });
  const occPose = makeFloorPushUpPose(160, { side: AnatomicalSide.RIGHT, occludeOppositeSide: true });
  const selOccOut = selOccTracker.update({
    landmarks: occPose,
    frameDimensions: { width: FRAME_W, height: FRAME_H },
    jointAngles: [makeJoint('R-Elb', 160, true)],
    timestampSec: 0.1,
    isTracking: true,
  });
  assert(
    selOccOut.stage.stage === PushUpStage.UNKNOWN &&
      selOccOut.measurements.activeElbowAngle === null,
    '[16] Selected-side occlusion yields UNKNOWN without substituting opposite side'
  );

  // 17. Non-selected-side occlusion through real `angles.ts` + `AngleSmoother` pipeline
  const smoother = new AngleSmoother(0.45);
  const nearOnlyTracker = new PushUpExerciseTracker({ selectedSide: AnatomicalSide.LEFT });
  let to = 0;
  const degSeq = [
    ...Array(8).fill(166),
    152, 138, 124, 110, 96, 86,
    ...Array(6).fill(86),
    98, 112, 126, 140, 154, 166,
    ...Array(8).fill(166),
  ];
  for (const deg of degSeq) {
    const pose = makeFloorPushUpPose(deg, {
      side: AnatomicalSide.LEFT,
      occludeOppositeSide: true,
      hipSagPx: 15,
    });
    const jointAngles: JointAngleMeasurement[] = [];
    for (const [key, triplet, oppTriplet] of [
      ['L-Elb', LEFT_ELBOW_JOINT, RIGHT_ELBOW_JOINT],
      ['R-Elb', RIGHT_ELBOW_JOINT, LEFT_ELBOW_JOINT],
      ['L-Hip', LEFT_HIP_JOINT, RIGHT_HIP_JOINT],
      ['L-Knee', LEFT_KNEE_JOINT, RIGHT_KNEE_JOINT],
    ] as const) {
      const jd = getJointAngle(pose, triplet, FRAME_W, FRAME_H, 0.5, 0.5);
      const rel = evaluateJointReliability(pose, triplet, oppTriplet, FRAME_W, FRAME_H, 0.5);
      if (jd && rel.isReliable) {
        jointAngles.push(makeJoint(key, smoother.update(key, jd.angle), true));
      } else {
        smoother.reset(key);
      }
    }
    nearOnlyTracker.update({
      landmarks: pose,
      frameDimensions: { width: FRAME_W, height: FRAME_H },
      jointAngles,
      timestampSec: to,
      isTracking: true,
    });
    to += 1 / 30;
  }
  const nearSnap = nearOnlyTracker.getSnapshot();
  assert(
    nearSnap.repetition.reps === 1 &&
      !nearSnap.measurements.rightElbow.isValid &&
      nearSnap.measurements.selectedHipAngle !== null &&
      nearSnap.measurements.selectedKneeAngle !== null,
    '[17] Selected LEFT side completes push-up via shared angles+EMA pipeline while RIGHT side is occluded'
  );

  // 18. Unsupported camera observations (frontal/head-on wide shoulders + foreshortened body)
  const frontPlankPose = makeFloorPushUpPose(160);
  frontPlankPose[LEFT_SHOULDER] = { x: 0.72, y: 0.48, z: -0.2, visibility: 0.96, presence: 0.96 };
  frontPlankPose[RIGHT_SHOULDER] = { x: 0.28, y: 0.48, z: -0.2, visibility: 0.96, presence: 0.96 };
  frontPlankPose[LEFT_HIP] = { x: 0.58, y: 0.54, z: 0.1, visibility: 0.95, presence: 0.95 };
  frontPlankPose[RIGHT_HIP] = { x: 0.42, y: 0.54, z: 0.1, visibility: 0.95, presence: 0.95 };
  frontPlankPose[LEFT_ANKLE] = { x: 0.55, y: 0.58, z: 0.35, visibility: 0.95, presence: 0.95 };
  const frontEval = evaluatePushUpPositionFrame(frontPlankPose, FRAME_W, FRAME_H, AnatomicalSide.LEFT);
  assert(
    frontEval.status === PushUpEligibilityStatus.CANNOT_ASSESS &&
      frontEval.cameraView === CameraView.FRONT,
    '[18] Frontal/head-on foreshortened push-up observation is rejected as CANNOT_ASSESS'
  );

  // 19. Invalid and non-finite coordinates or angles
  const nanCoordPose = makeFloorPushUpPose(160);
  nanCoordPose[LEFT_HIP] = { x: Number.NaN, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 };
  assert(
    evaluatePushUpPositionFrame(nanCoordPose, FRAME_W, FRAME_H, AnatomicalSide.LEFT).status ===
      PushUpEligibilityStatus.CANNOT_ASSESS,
    '[19] Non-finite landmark coordinate safely returns CANNOT_ASSESS'
  );
  const nanAngleTracker = new PushUpExerciseTracker();
  const nanAngleOut = nanAngleTracker.update({
    landmarks: makeFloorPushUpPose(160),
    frameDimensions: { width: FRAME_W, height: FRAME_H },
    jointAngles: [makeJoint('L-Elb', Number.POSITIVE_INFINITY, true)],
    timestampSec: 0.1,
    isTracking: true,
  });
  assert(
    nanAngleOut.stage.stage === PushUpStage.UNKNOWN &&
      nanAngleOut.measurements.activeElbowAngle === null,
    '[19] Infinite elbow angle rejected safely'
  );

  // 32. Independent hip displacement & temporal gate diagnostics check
  const dispDown = calculateProjectedHipDisplacement([200, 700], [400, 730], [600, 700]);
  const dispUp = calculateProjectedHipDisplacement([200, 700], [400, 675], [600, 700]);
  assertClose(dispDown?.displacementPx ?? null, 30, 1e-3, '[32] Downward hip displacement signed +30px');
  assertClose(dispUp?.displacementPx ?? null, -25, 1e-3, '[32] Upward hip displacement signed -25px');

  const gate = new PushUpPositionGate({ minConsecutiveEligibleFrames: 2 });
  const g1 = gate.evaluate(makeFloorPushUpPose(165), FRAME_W, FRAME_H, AnatomicalSide.LEFT);
  const g2 = gate.evaluate(makeFloorPushUpPose(165), FRAME_W, FRAME_H, AnatomicalSide.LEFT);
  assert(
    g1.status === PushUpEligibilityStatus.CANNOT_ASSESS &&
      g2.status === PushUpEligibilityStatus.ELIGIBLE &&
      nearSnap.measurementAvailability[PUSH_UP_BODY_LINE_MEASUREMENT_KEY].status ===
        MeasurementAvailabilityStatus.AVAILABLE,
    '[32] Temporal position gate stabilizes on 2nd consecutive frame and exposes body-line diagnostics'
  );
}

// ===========================================================================
// SCENARIOS 20–26: Timestamps, Per-Stage Tracking Loss, Recovery & Resets
// ===========================================================================
console.log('\n=== SCENARIOS 20–26: Timestamps, Per-Stage Tracking Loss & Resets ===');
{
  const tsTracker = new PushUpExerciseTracker();
  let t = feedPushUpSegments(tsTracker, 0, STANDARD_PUSH_UP_SEGMENTS);
  assert(tsTracker.getSnapshot().repetition.reps === 1, '1 rep completed before timestamp tests');

  // 20. Duplicate timestamp
  const dupTs = t - 1 / 30;
  const dupOut = tsTracker.update({
    landmarks: makeFloorPushUpPose(166),
    frameDimensions: { width: FRAME_W, height: FRAME_H },
    jointAngles: [makeJoint('L-Elb', 166, true)],
    timestampSec: dupTs,
    isTracking: true,
  });
  assert(
    dupOut.measurements.stageResult.timestampDiscontinuity === 'duplicate' &&
      dupOut.repetition.reps === 1 &&
      !dupOut.repetition.repJustCompleted,
    '[20] Duplicate timestamp does not advance extra repetition'
  );

  // 21. Out-of-order timestamp
  t = feedPushUpSegments(tsTracker, t, [{ from: 166, to: 118, durationSec: 0.4 }]);
  const oooOut = tsTracker.update({
    landmarks: makeFloorPushUpPose(88),
    frameDimensions: { width: FRAME_W, height: FRAME_H },
    jointAngles: [makeJoint('L-Elb', 88, true)],
    timestampSec: t - 0.25,
    isTracking: true,
  });
  assert(
    oooOut.stage.stage === PushUpStage.UNKNOWN &&
      oooOut.measurements.stageResult.timestampDiscontinuity === 'out_of_order' &&
      !oooOut.repetition.isInProgress &&
      oooOut.repetition.reps === 1,
    '[21] Out-of-order timestamp aborts incomplete rep and preserves reps=1'
  );

  // 22. Excessive frame gap (> 0.50s)
  const gapTracker = new PushUpExerciseTracker();
  let tg = feedPushUpSegments(gapTracker, 0, [
    { from: 166, to: 166, durationSec: 0.25 },
    { from: 166, to: 115, durationSec: 0.4 },
  ]);
  tg += 0.9;
  tg = feedPushUpSegments(gapTracker, tg, [
    { from: 86, to: 86, durationSec: 0.25 },
    { from: 86, to: 166, durationSec: 0.6 },
    { from: 166, to: 166, durationSec: 0.25 },
  ]);
  assert(gapTracker.getSnapshot().repetition.reps === 0, '[22] Excessive frame gap breaks disconnected movement segments');

  // 23 & 24. Tracking loss during each movement stage + recovery
  const stageSetups: Array<{
    stage: PushUpStage;
    segs: Array<{ from: number; to: number; durationSec: number }>;
  }> = [
    { stage: PushUpStage.TOP, segs: [{ from: 166, to: 166, durationSec: 0.25 }] },
    {
      stage: PushUpStage.DESCENDING,
      segs: [
        { from: 166, to: 166, durationSec: 0.25 },
        { from: 166, to: 118, durationSec: 0.4 },
      ],
    },
    {
      stage: PushUpStage.BOTTOM,
      segs: [
        { from: 166, to: 166, durationSec: 0.25 },
        { from: 166, to: 86, durationSec: 0.55 },
        { from: 86, to: 86, durationSec: 0.2 },
      ],
    },
    {
      stage: PushUpStage.ASCENDING,
      segs: [
        { from: 166, to: 166, durationSec: 0.25 },
        { from: 166, to: 86, durationSec: 0.55 },
        { from: 86, to: 86, durationSec: 0.2 },
        { from: 86, to: 125, durationSec: 0.4 },
      ],
    },
  ];

  for (const item of stageSetups) {
    const tr = new PushUpExerciseTracker();
    let tl = feedPushUpSegments(tr, 0, STANDARD_PUSH_UP_SEGMENTS);
    tl = feedPushUpSegments(tr, tl, item.segs);
    assert(tr.getSnapshot().stage.stage === item.stage, `[23] Entered ${item.stage} before tracking loss`);

    const lost = tr.handleTrackingLoss(tl);
    assert(
      lost.stage.stage === PushUpStage.UNKNOWN &&
        lost.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST &&
        !lost.repetition.isInProgress &&
        lost.repetition.reps === 1,
      `[23] Tracking loss in ${item.stage} aborts active cycle and preserves reps=1`
    );

    // Incomplete post-loss ascent from BOTTOM does not count
    tl = feedPushUpSegments(tr, tl + 0.05, [
      { from: 86, to: 86, durationSec: 0.25 },
      { from: 86, to: 166, durationSec: 0.55 },
      { from: 166, to: 166, durationSec: 0.25 },
    ]);
    assert(tr.getSnapshot().repetition.reps === 1, `[24] Post-loss bottom-to-top fragment after ${item.stage} does not count`);

    // Full post-recovery push-up counts rep 2
    feedPushUpSegments(tr, tl, STANDARD_PUSH_UP_SEGMENTS);
    assert(tr.getSnapshot().repetition.reps === 2, `[24] Full recovery push-up after ${item.stage} loss increments to 2`);
  }

  // 25 & 26. Camera-switch reset, pause, and explicit reset
  const rstTracker = new PushUpExerciseTracker();
  let trt = feedPushUpSegments(rstTracker, 0, STANDARD_PUSH_UP_SEGMENTS);
  trt = feedPushUpSegments(rstTracker, trt, [{ from: 166, to: 118, durationSec: 0.4 }]);
  rstTracker.resetInProgressRep();
  assert(
    rstTracker.getSnapshot().repetition.reps === 1 &&
      !rstTracker.getSnapshot().repetition.isInProgress &&
      rstTracker.getSnapshot().stage.stage === PushUpStage.UNKNOWN,
    '[26] Camera-switch resetInProgressRep aborts active rep and preserves reps=1'
  );

  trt = feedPushUpSegments(rstTracker, trt + 0.05, [
    { from: 166, to: 166, durationSec: 0.25 },
    { from: 166, to: 118, durationSec: 0.4 },
  ]);
  const paused = rstTracker.pause();
  assert(
    paused.lifecycleStatus === TrackerLifecycleStatus.PAUSED &&
      paused.repetition.reps === 1 &&
      !paused.repetition.isInProgress,
    '[26] pause() aborts incomplete rep and preserves reps=1'
  );

  rstTracker.resetReps();
  assert(rstTracker.getSnapshot().repetition.reps === 0, '[25] resetReps clears repetition count to 0');

  feedPushUpSegments(rstTracker, trt + 0.05, STANDARD_PUSH_UP_SEGMENTS);
  assert(rstTracker.getSnapshot().repetition.reps === 1, 'Rep counted before resetSession');
  rstTracker.resetSession();
  assert(
    rstTracker.getSnapshot().repetition.reps === 0 &&
      rstTracker.getSnapshot().lifecycleStatus === TrackerLifecycleStatus.UNINITIALIZED,
    '[25] resetSession clears reps and restores UNINITIALIZED lifecycle'
  );
}

// ===========================================================================
// SCENARIOS 27–31 & 33: Side Selection, Registry & 3-Exercise Switching
// ===========================================================================
console.log('\n=== SCENARIOS 27–31 & 33: Side Selection, Registry & 3-Exercise Switching ===');
{
  // 27 & 28. Left/right side selection & mid-repetition side switch
  const sideTracker = new PushUpExerciseTracker({ selectedSide: AnatomicalSide.RIGHT });
  let ts = feedPushUpSegments(sideTracker, 0, STANDARD_PUSH_UP_SEGMENTS, {
    side: AnatomicalSide.RIGHT,
    occludeOppositeSide: true,
  });
  assert(
    sideTracker.getSnapshot().repetition.reps === 1 &&
      sideTracker.getSnapshot().diagnostics.activeSource === 'right',
    '[27] Right-side push-up tracking counts rep using R-Elb and right-body landmarks'
  );

  ts = feedPushUpSegments(
    sideTracker,
    ts,
    [{ from: 166, to: 116, durationSec: 0.4 }],
    { side: AnatomicalSide.RIGHT }
  );
  assert(sideTracker.getSnapshot().repetition.isInProgress, 'RIGHT side rep 2 descending before side switch');

  const sideSwitched = sideTracker.setSelectedSide(AnatomicalSide.LEFT);
  assert(
    sideSwitched &&
      sideTracker.getSelectedSide() === AnatomicalSide.LEFT &&
      sideTracker.getSnapshot().repetition.reps === 1 &&
      !sideTracker.getSnapshot().repetition.isInProgress &&
      sideTracker.getSnapshot().stage.stage === PushUpStage.UNKNOWN,
    '[28] Switching tracked side mid-rep aborts incomplete cycle and preserves reps=1'
  );

  ts = feedPushUpSegments(sideTracker, ts, STANDARD_PUSH_UP_SEGMENTS, {
    side: AnatomicalSide.LEFT,
    occludeOppositeSide: true,
  });
  assert(sideTracker.getSnapshot().repetition.reps === 2, '[27/28] Subsequent full LEFT-side push-up increments total to 2');

  // 29. Exercise registry integration
  const pushDef = defaultExerciseRegistry.get(ExerciseId.PUSH_UP)!;
  assert(
    pushDef !== undefined &&
      pushDef.isImplemented &&
      pushDef.displayName === 'Push-Up' &&
      defaultExerciseRegistry.listAvailable().length === 3,
    '[29] push_up is implemented alongside squat and bicep_curl in defaultExerciseRegistry'
  );
  assert(
    pushDef.supportedCameraViews.length === 1 &&
      pushDef.supportedCameraViews[0] === CameraView.SIDE &&
      pushDef.cameraViewMetadata?.unvalidatedViews?.includes(CameraView.SIDE) === true,
    '[29] Only SIDE is advertised as preferred experimental view and no view is claimed physically validated'
  );
  assert(
    DEFAULT_PUSH_UP_STAGE_CONFIG.topEnterDeg === 155 &&
      DEFAULT_PUSH_UP_STAGE_CONFIG.topExitDeg === 145 &&
      DEFAULT_PUSH_UP_STAGE_CONFIG.bottomEnterDeg === 95 &&
      DEFAULT_PUSH_UP_STAGE_CONFIG.bottomExitDeg === 105 &&
      DEFAULT_PUSH_UP_POSITION_CONFIG.minConsecutiveEligibleFrames === 2,
    '[29] Provisional stage and position-gate parameters match specification'
  );

  // 30, 31 & 33. Full 3-way switching & regression check:
  // Squat -> Push-Up -> Bicep Curl -> Push-Up -> Squat
  const manager = new ExerciseTrackerManager();
  let tm = 0;

  // A. Squat (1 rep + active 2nd descent)
  const standingPose = makeStandingCurlPose(165);
  const squatAngles = [
    ...Array(5).fill([175, 172]),
    [155, 150], [135, 132], [115, 118], [100, 105],
    ...Array(5).fill([100, 105]),
    [120, 122], [140, 138], [162, 158],
    ...Array(5).fill([175, 172]),
    [142, 138], [132, 128], [124, 124],
  ];
  for (const [k, h] of squatAngles) {
    manager.update({
      landmarks: standingPose,
      frameDimensions: { width: FRAME_W, height: FRAME_H },
      jointAngles: [
        makeJoint('L-Knee', k),
        makeJoint('R-Knee', k),
        makeJoint('L-Hip', h),
        makeJoint('R-Hip', h),
      ],
      timestampSec: tm,
      isTracking: true,
    });
    tm += 0.05;
  }
  const squatTrackerInstance1 = manager.getActiveTracker();
  assert(
    isSquatExerciseOutput(manager.getSnapshot()) &&
      manager.getSnapshot().repetition.reps === 1 &&
      manager.getSnapshot().repetition.isInProgress,
    '[33] Squat regression: counted 1 rep with 2nd rep in progress'
  );

  // B. Squat -> Push-Up
  manager.selectExercise(ExerciseId.PUSH_UP);
  const pushSnap0 = manager.getSnapshot();
  assert(
    isPushUpExerciseOutput(pushSnap0) &&
      !isSquatExerciseOutput(pushSnap0) &&
      !isBicepCurlExerciseOutput(pushSnap0) &&
      pushSnap0.repetition.reps === 0 &&
      !pushSnap0.repetition.isInProgress,
    '[30/31] Squat -> Push-Up isolates state and output type guard'
  );

  for (const seg of STANDARD_PUSH_UP_SEGMENTS) {
    const steps = Math.max(1, Math.round(seg.durationSec / (1 / 30)));
    for (let i = 0; i < steps; i++) {
      const deg = seg.from + ((i + 1) / steps) * (seg.to - seg.from);
      manager.update({
        landmarks: makeFloorPushUpPose(deg),
        frameDimensions: { width: FRAME_W, height: FRAME_H },
        jointAngles: [makeJoint('L-Elb', deg)],
        timestampSec: tm,
        isTracking: true,
      });
      tm += 1 / 30;
    }
  }
  assert(manager.getSnapshot().repetition.reps === 1, '[30] Push-Up counted 1 rep via ExerciseTrackerManager');
  // Idempotent re-selection preserves active push-up reps
  manager.selectExercise(ExerciseId.PUSH_UP);
  assert(manager.getSnapshot().repetition.reps === 1, '[30] Re-selecting active push_up preserves reps=1');
  const pushTrackerInstance1 = manager.getActiveTracker();

  // C. Push-Up -> Bicep Curl
  manager.selectExercise(ExerciseId.BICEP_CURL, {
    trackerOptions: { selectedArm: ArmSide.LEFT },
  });
  assert(
    isBicepCurlExerciseOutput(manager.getSnapshot()) &&
      !isPushUpExerciseOutput(manager.getSnapshot()) &&
      manager.getSnapshot().repetition.reps === 0,
    '[30/31] Push-Up -> Bicep Curl starts fresh with 0 reps'
  );

  const curlProfile = [
    ...Array(6).fill(168),
    148, 125, 100, 75, 50, 46,
    ...Array(6).fill(46),
    64, 88, 114, 140, 162,
    ...Array(6).fill(168),
  ];
  for (const deg of curlProfile) {
    manager.update({
      landmarks: standingPose,
      frameDimensions: { width: FRAME_W, height: FRAME_H },
      jointAngles: [makeJoint('L-Elb', deg)],
      timestampSec: tm,
      isTracking: true,
    });
    tm += 1 / 30;
  }
  assert(manager.getSnapshot().repetition.reps === 1, '[33] Bicep Curl regression: counted 1 rep via ExerciseTrackerManager');

  // D. Bicep Curl -> Push-Up -> Squat (verifying fresh instances & zero state leakage)
  manager.selectExercise(ExerciseId.PUSH_UP);
  const pushTrackerInstance2 = manager.getActiveTracker();
  assert(
    pushTrackerInstance2 !== pushTrackerInstance1 &&
      manager.getSnapshot().repetition.reps === 0,
    '[30/31] Bicep Curl -> Push-Up creates a fresh PushUpExerciseTracker instance with 0 reps'
  );

  manager.selectExercise(ExerciseId.SQUAT);
  const squatTrackerInstance2 = manager.getActiveTracker();
  assert(
    squatTrackerInstance2 !== squatTrackerInstance1 &&
      isSquatExerciseOutput(manager.getSnapshot()) &&
      manager.getSnapshot().repetition.reps === 0,
    '[30/31] Push-Up -> Squat creates a fresh SquatExerciseTracker instance with 0 reps'
  );
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
