/**
 * Automated Validation & Edge-Case Tests for Torso Inclination Measurement (STEP 5.2).
 *
 * Validates:
 * 1. Stability across squat movement stages (STANDING -> DESCENDING -> BOTTOM -> ASCENDING).
 * 2. Suppression behavior under tracking loss and low landmark confidence.
 * 3. Anthropometric edge cases (broad/narrow shoulders) and camera pitch tilt.
 * 4. Validation session recorder and statistical metrics (MAE, RMSE, View Accuracy, Jitter).
 */

import {
  measureTorsoInclination,
  CameraView,
  LEFT_SHOULDER,
  RIGHT_SHOULDER,
  LEFT_HIP,
  RIGHT_HIP,
} from '../src/utils/torsoInclination.ts';
import { AngleSmoother } from '../src/utils/smoothing.ts';
import {
  createTorsoObservation,
  computeValidationSummary,
} from '../src/utils/torsoValidation.ts';
import type { TorsoObservation } from '../src/utils/torsoValidation.ts';
import type { Landmark } from '../src/types/pose.ts';

function createDummyPose(): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({
      x: 0.5,
      y: 0.5,
      z: 0.0,
      visibility: 0.95,
      presence: 0.95,
    });
  }
  return pose;
}

const W = 720;
const H = 1280;

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg}`);
  }
}

function assertClose(actual: number, expected: number, tolerance: number, msg: string) {
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    passed++;
    console.log(`  ✓ ${msg} (${actual.toFixed(3)} ≈ ${expected.toFixed(3)})`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg} (actual: ${actual.toFixed(3)}, expected: ${expected.toFixed(3)}, diff: ${diff.toFixed(3)})`);
  }
}

console.log('=== TEST SUITE 1: Torso Stability Across Squat Stages ===');

// Simulate a dynamic squat cycle with known ground truth lean
// Standing (0-5°), Descent (5° -> 35°), Bottom (35° with minor breathing jitter), Ascent (35° -> 0°)
{
  const smoother = new AngleSmoother(0.45);
  const observations: TorsoObservation[] = [];

  const stageSequence: { stage: any; trueLean: number; noise: number }[] = [
    // Standing (frames 0-4)
    { stage: 'STANDING', trueLean: 2.0, noise: 0.05 },
    { stage: 'STANDING', trueLean: 2.0, noise: -0.05 },
    { stage: 'STANDING', trueLean: 2.1, noise: 0.08 },
    { stage: 'STANDING', trueLean: 2.0, noise: 0.0 },
    { stage: 'STANDING', trueLean: 2.0, noise: 0.05 },

    // Descending smoothly (frames 5-15, ~3° per frame at 30fps)
    { stage: 'DESCENDING', trueLean: 5.0, noise: 0.1 },
    { stage: 'DESCENDING', trueLean: 8.0, noise: -0.1 },
    { stage: 'DESCENDING', trueLean: 12.0, noise: 0.1 },
    { stage: 'DESCENDING', trueLean: 16.0, noise: -0.1 },
    { stage: 'DESCENDING', trueLean: 20.0, noise: 0.1 },
    { stage: 'DESCENDING', trueLean: 24.0, noise: 0.0 },
    { stage: 'DESCENDING', trueLean: 28.0, noise: 0.1 },
    { stage: 'DESCENDING', trueLean: 31.0, noise: -0.1 },
    { stage: 'DESCENDING', trueLean: 34.0, noise: 0.1 },
    { stage: 'DESCENDING', trueLean: 36.0, noise: 0.0 },

    // Bottom hold (frames 15-22, holding deep posture at ~36°)
    { stage: 'BOTTOM', trueLean: 36.0, noise: 0.1 },
    { stage: 'BOTTOM', trueLean: 36.1, noise: -0.1 },
    { stage: 'BOTTOM', trueLean: 36.0, noise: 0.08 },
    { stage: 'BOTTOM', trueLean: 35.9, noise: -0.08 },
    { stage: 'BOTTOM', trueLean: 36.0, noise: 0.05 },
    { stage: 'BOTTOM', trueLean: 36.1, noise: -0.05 },
    { stage: 'BOTTOM', trueLean: 36.0, noise: 0.0 },

    // Ascending smoothly (frames 22-31)
    { stage: 'ASCENDING', trueLean: 33.0, noise: 0.1 },
    { stage: 'ASCENDING', trueLean: 29.0, noise: -0.1 },
    { stage: 'ASCENDING', trueLean: 25.0, noise: 0.1 },
    { stage: 'ASCENDING', trueLean: 21.0, noise: -0.1 },
    { stage: 'ASCENDING', trueLean: 17.0, noise: 0.1 },
    { stage: 'ASCENDING', trueLean: 13.0, noise: 0.0 },
    { stage: 'ASCENDING', trueLean: 9.0, noise: -0.1 },
    { stage: 'ASCENDING', trueLean: 5.0, noise: 0.1 },
    { stage: 'ASCENDING', trueLean: 2.5, noise: 0.0 },

    // Return to Standing (frames 31-35)
    { stage: 'STANDING', trueLean: 2.0, noise: 0.05 },
    { stage: 'STANDING', trueLean: 2.0, noise: 0.0 },
    { stage: 'STANDING', trueLean: 2.0, noise: -0.05 },
    { stage: 'STANDING', trueLean: 2.0, noise: 0.0 },
  ];

  const torsoL_px = 320;
  const hipX_px = 360;
  const hipY_px = 750;

  for (let idx = 0; idx < stageSequence.length; idx++) {
    const item = stageSequence[idx];
    const totalLean = item.trueLean + item.noise;
    const rad = (totalLean * Math.PI) / 180.0;

    const shMidX_px = hipX_px + torsoL_px * Math.sin(rad);
    const shMidY_px = hipY_px - torsoL_px * Math.cos(rad);

    const pose = createDummyPose();
    // Side profile: shoulder width = 40 px
    const halfSh = 20 / W;
    pose[LEFT_SHOULDER] = { x: shMidX_px / W - halfSh, y: shMidY_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };
    pose[RIGHT_SHOULDER] = { x: shMidX_px / W + halfSh, y: shMidY_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };
    pose[LEFT_HIP] = { x: hipX_px / W - 0.01, y: hipY_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };
    pose[RIGHT_HIP] = { x: hipX_px / W + 0.01, y: hipY_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };

    const torsoRes = measureTorsoInclination(pose, W, H, smoother);
    const obs = createTorsoObservation(
      idx,
      idx * 0.033,
      item.stage,
      torsoRes,
      'SIDE',
      item.trueLean
    );
    observations.push(obs);
  }

  const summary = computeValidationSummary(observations);

  assert(summary.totalObservations === stageSequence.length, `Evaluated all ${stageSequence.length} frames in sequence`);
  assert(summary.comparedObservationsCount === stageSequence.length, 'All frames compared against ground truth');
  assert(summary.viewAccuracyPercent === 100.0, '100% Side view classification accuracy throughout squat');
  assert(summary.maeDeg !== null && summary.maeDeg < 3.5, `MAE is low throughout dynamic motion (${summary.maeDeg}° < 3.5°)`);

  const bottomMetric = summary.stageMetrics['BOTTOM'];
  assert(bottomMetric !== undefined, 'Bottom stage metrics computed');
  assert(bottomMetric!.sampleCount === 7, '7 bottom stage samples captured');
  assertClose(bottomMetric!.meanAngleDeg, 36.0, 1.0, 'Mean bottom torso inclination captures depth (~36°)');
  assert(bottomMetric!.meanFrameJitterDeg < 0.5, `Bottom hold jitter is minimal (${bottomMetric!.meanFrameJitterDeg}° < 0.5°)`);
}

console.log('\n=== TEST SUITE 2: Tracking Loss & Landmark Confidence Suppression ===');

{
  const smoother = new AngleSmoother(0.45);
  const pose = createDummyPose();
  pose[LEFT_SHOULDER] = { x: 0.5, y: 0.35, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.52, y: 0.35, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.5, y: 0.65, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: 0.52, y: 0.65, z: 0.0, visibility: 0.95, presence: 0.95 };

  // Frame 1: Clean tracking
  const r1 = measureTorsoInclination(pose, W, H, smoother);
  assert(r1.isReliable, 'Frame 1: High confidence landmarks are reliable');
  assert(r1.smoothedAngle !== null, 'Frame 1: Smoothed angle is computed');

  // Frame 2: Low confidence landmark (< 0.5) on both hips
  pose[LEFT_HIP].visibility = 0.30;
  pose[RIGHT_HIP].visibility = 0.30;
  const r2 = measureTorsoInclination(pose, W, H, smoother);
  assert(!r2.isReliable, 'Frame 2: Low confidence drops reliability to false');
  assert(r2.rawAngle === null, 'Frame 2: Raw angle suppressed (null)');
  assert(r2.smoothedAngle === null, 'Frame 2: Smoothed angle suppressed (null)');
  assert(r2.reasons.some((r) => r.includes('low visibility')), 'Frame 2: Reason indicates low visibility');

  // Frame 3: Step out of frame
  const r3 = measureTorsoInclination([], W, H, smoother);
  assert(!r3.isReliable, 'Frame 3: Empty pose is unreliable');
  assert(r3.cameraView === CameraView.UNKNOWN, 'Frame 3: Camera view is UNKNOWN');
  assert(r3.reasons.includes('tracking loss'), 'Frame 3: Specifies tracking loss');

  // Frame 4: Recovery
  pose[LEFT_HIP].visibility = 0.95;
  pose[RIGHT_HIP].visibility = 0.95;
  const r4 = measureTorsoInclination(pose, W, H, smoother);
  assert(r4.isReliable, 'Frame 4: Tracking recovered reliably');
  assert(r4.smoothedAngle !== null, 'Frame 4: Smoothed angle immediately re-established');
}

console.log('\n=== TEST SUITE 3: Anthropometry & Camera Pitch Tilt Edge Cases ===');

// Edge Case 1: Broad Shoulders in Front View (W/L ratio = 0.92)
{
  const pose = createDummyPose();
  const torsoL = 0.25; // in normalized coords
  const halfSh = 0.23; // broad shoulders: total width = 0.46 * 720 = 331 px, torso = 0.25 * 1280 = 320 px. Ratio = 1.03
  pose[LEFT_SHOULDER] = { x: 0.5 - halfSh, y: 0.35, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.5 + halfSh, y: 0.35, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.45, y: 0.35 + torsoL, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: 0.55, y: 0.35 + torsoL, z: 0.0, visibility: 0.95, presence: 0.95 };

  const res = measureTorsoInclination(pose, W, H);
  assert(res.cameraView === CameraView.FRONT, 'Broad shoulders correctly classified as FRONT');
  assert(!res.isReliable, 'Broad shoulders in front view rejected from 2D inclination');
  assert(res.ratio !== null && res.ratio! > 0.80, `Computed ratio is high (${res.ratio} > 0.80)`);
}

// Edge Case 2: Camera Pitch Tilt (+15° upward angle foreshortens vertical torso length)
// In a side view with pitch tilt: shoulder width is ~40 px. Torso length foreshortened from 340px to 300px.
// Ratio = 40 / 300 = 0.133, still well below sideViewThresholdRatio (0.28).
{
  const pose = createDummyPose();
  const foreshortenedTorsoL_px = 300;
  const shoulderW_px = 40;

  const hipY = 0.65;
  const shY = hipY - foreshortenedTorsoL_px / H;
  const midX = 0.50;
  const halfShX = (shoulderW_px / 2) / W;

  pose[LEFT_SHOULDER] = { x: midX - halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: midX + halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: midX - 0.01, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: midX + 0.01, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };

  const res = measureTorsoInclination(pose, W, H);
  assert(res.cameraView === CameraView.SIDE, 'Upward camera pitch in side view preserves SIDE classification');
  assert(res.isReliable, 'Preserves reliability under pitch tilt in lateral view');
}

// Edge Case 3: Threshold Boundary Discontinuity Check (R = 0.279 vs 0.281, R = 0.649 vs 0.651)
{
  const pose = createDummyPose();
  const torsoL_px = 300;
  const hipY = 0.65;
  const shY = hipY - torsoL_px / H;
  const midX = 0.50;

  // Just below side view threshold (0.279 * 300 = 83.7 px)
  const shW_side = (0.279 * torsoL_px) / W;
  pose[LEFT_SHOULDER] = { x: midX - shW_side / 2, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: midX + shW_side / 2, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: midX - 0.01, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: midX + 0.01, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };

  const resSide = measureTorsoInclination(pose, W, H);
  assert(resSide.cameraView === CameraView.SIDE, 'R=0.279 cleanly classified as SIDE');

  // Just above side view threshold (0.281 * 300 = 84.3 px)
  const shW_34 = (0.281 * torsoL_px) / W;
  pose[LEFT_SHOULDER].x = midX - shW_34 / 2;
  pose[RIGHT_SHOULDER].x = midX + shW_34 / 2;

  const res34 = measureTorsoInclination(pose, W, H);
  assert(res34.cameraView === CameraView.THREE_QUARTER, 'R=0.281 cleanly transitions to THREE_QUARTER');

  // Just below front view threshold (0.649 * 300 = 194.7 px)
  const shW_34_high = (0.649 * torsoL_px) / W;
  pose[LEFT_SHOULDER].x = midX - shW_34_high / 2;
  pose[RIGHT_SHOULDER].x = midX + shW_34_high / 2;

  const res34High = measureTorsoInclination(pose, W, H);
  assert(res34High.cameraView === CameraView.THREE_QUARTER, 'R=0.649 cleanly classified as THREE_QUARTER');
  assert(res34High.isReliable, 'R=0.649 remains reliable');

  // Just above front view threshold (0.651 * 300 = 195.3 px)
  const shW_front = (0.651 * torsoL_px) / W;
  pose[LEFT_SHOULDER].x = midX - shW_front / 2;
  pose[RIGHT_SHOULDER].x = midX + shW_front / 2;

  const resFront = measureTorsoInclination(pose, W, H);
  assert(resFront.cameraView === CameraView.FRONT, 'R=0.651 cleanly transitions to FRONT');
  assert(!resFront.isReliable, 'R=0.651 rejected from 2D inclination');
}

console.log('\n=== TEST SUITE 4: Validation Summary Statistical Metrics Calculator ===');

{
  const mockObservations: TorsoObservation[] = [
    // 3 reliable side observations with known errors: 1.0, 2.0, 0.0
    {
      frameId: 1,
      timestampSec: 0.1,
      stage: 'STANDING',
      measuredRawAngle: 1.0,
      measuredSmoothedAngle: 1.0,
      referenceAngle: 0.0, // error = 1.0
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    {
      frameId: 2,
      timestampSec: 0.2,
      stage: 'DESCENDING',
      measuredRawAngle: 12.0,
      measuredSmoothedAngle: 12.0,
      referenceAngle: 10.0, // error = 2.0
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    {
      frameId: 3,
      timestampSec: 0.3,
      stage: 'BOTTOM',
      measuredRawAngle: 30.0,
      measuredSmoothedAngle: 30.0,
      referenceAngle: 30.0, // error = 0.0
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    // 1 front view observation correctly rejected
    {
      frameId: 4,
      timestampSec: 0.4,
      stage: 'STANDING',
      measuredRawAngle: 0.0,
      measuredSmoothedAngle: 0.0,
      referenceAngle: null,
      inferredView: CameraView.FRONT,
      actualView: 'FRONT',
      isReliable: false,
      reasons: ['frontal view'],
    },
  ];

  const summary = computeValidationSummary(mockObservations);

  // Expected MAE = (1.0 + 2.0 + 0.0) / 3 = 1.0
  assertClose(summary.maeDeg!, 1.0, 1e-4, 'MAE calculated accurately (1.0°)');
  // Expected RMSE = sqrt((1^2 + 2^2 + 0^2)/3) = sqrt(5/3) = 1.291
  assertClose(summary.rmseDeg!, Math.sqrt(5 / 3), 1e-3, 'RMSE calculated accurately (~1.291°)');
  assertClose(summary.maxErrorDeg!, 2.0, 1e-4, 'Max error calculated accurately (2.0°)');
  assert(summary.viewAccuracyPercent === 100.0, '100% viewpoint classification accuracy');
  assert(summary.frontRejectionRatePercent === 100.0, '100% frontal view rejection rate');
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
