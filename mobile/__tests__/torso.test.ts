/**
 * Unit tests for Mobile Torso Inclination Measurement and Viewpoint Classification.
 * Verifies mathematical formulas, edge cases, viewpoint detection, landmark reliability,
 * and temporal smoothing reset lifecycles.
 */

import {
  calculateTorsoInclinationAngle,
  measureTorsoInclination,
  CameraView,
  LEFT_SHOULDER,
  RIGHT_SHOULDER,
  LEFT_HIP,
  RIGHT_HIP,
} from '../src/utils/torsoInclination.ts';
import { AngleSmoother } from '../src/utils/smoothing.ts';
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
    console.log(`  ✓ ${msg} (${actual.toFixed(4)} ≈ ${expected.toFixed(4)})`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg} (actual: ${actual.toFixed(4)}, expected: ${expected.toFixed(4)}, diff: ${diff.toFixed(4)})`);
  }
}

console.log('=== TEST SUITE 1: calculateTorsoInclinationAngle() Math & Edge Cases ===');

// 1. Upright vertical torso (shoulder directly above hip)
{
  const hip: [number, number] = [100, 300];
  const shoulder: [number, number] = [100, 100];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assertClose(angle, 0.0, 1e-4, 'Vertical upright torso returns 0.0°');
}

// 2. 45-degree forward lean
{
  const hip: [number, number] = [100, 300];
  const shoulder: [number, number] = [100 + 200, 300 - 200];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assertClose(angle, 45.0, 1e-4, '45° forward lean returns 45.0°');
}

// 3. 90-degree forward lean (horizontal torso)
{
  const hip: [number, number] = [100, 300];
  const shoulder: [number, number] = [300, 300];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assertClose(angle, 90.0, 1e-4, 'Horizontal torso returns 90.0°');
}

// 4. 15-degree forward lean
{
  const hip: [number, number] = [100, 300];
  const rad = (15 * Math.PI) / 180.0;
  const shoulder: [number, number] = [100 + 200 * Math.sin(rad), 300 - 200 * Math.cos(rad)];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assertClose(angle, 15.0, 1e-4, '15° forward lean returns 15.0°');
}

// 5. 15-degree backward extension
{
  const hip: [number, number] = [100, 300];
  const rad = (15 * Math.PI) / 180.0;
  const shoulder: [number, number] = [100 - 200 * Math.sin(rad), 300 - 200 * Math.cos(rad)];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assertClose(angle, 15.0, 1e-4, '15° backward extension returns 15.0° (symmetric unsigned magnitude)');
}

// 6. Zero length vector (hip == shoulder)
{
  const hip: [number, number] = [150, 150];
  const shoulder: [number, number] = [150, 150];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assert(angle === 0.0 && !isNaN(angle), 'Zero length vector returns 0.0° without NaN');
}

// 7. Inverted vertical body (head down)
{
  const hip: [number, number] = [100, 100];
  const shoulder: [number, number] = [100, 300];
  const angle = calculateTorsoInclinationAngle(hip, shoulder);
  assertClose(angle, 180.0, 1e-4, 'Inverted body (head directly down) returns 180.0°');
}

console.log('\n=== TEST SUITE 2: Viewpoint Classification & Conservative Frontal Rejection ===');

const W = 720;
const H = 1280;

// Side View (Shoulder width / torso length < 0.28)
// Torso length = 384 px (0.30 in Y). Shoulder width = 50 px (50/384 = 0.13 < 0.28)
{
  const pose = createDummyPose();
  const torsoL_px = 384;
  const shoulderW_px = 50;

  const hipY = 0.65;
  const shY = hipY - torsoL_px / H; // 0.65 - 0.30 = 0.35
  const midX = 0.50;
  const halfShX = (shoulderW_px / 2) / W;

  pose[LEFT_SHOULDER] = { x: midX - halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: midX + halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: midX - 0.02, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: midX + 0.02, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(result.cameraView === CameraView.SIDE, 'Side view correctly detected as SIDE');
  assert(result.isReliable, 'Side view marked as reliable');
  assert(result.rawAngle !== null && result.rawAngle >= 0, 'Side view computes valid non-null angle');
}

// 45-degree (Three-Quarter) View (0.28 <= ratio < 0.65)
// Torso length = 384 px. Shoulder width = 160 px (160/384 = 0.417, in [0.28, 0.65))
{
  const pose = createDummyPose();
  const torsoL_px = 384;
  const shoulderW_px = 160;

  const hipY = 0.65;
  const shY = hipY - torsoL_px / H;
  const midX = 0.50;
  const halfShX = (shoulderW_px / 2) / W;

  pose[LEFT_SHOULDER] = { x: midX - halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: midX + halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: midX - 0.05, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: midX + 0.05, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(result.cameraView === CameraView.THREE_QUARTER, '45-degree view correctly detected as THREE_QUARTER');
  assert(result.isReliable, '45-degree view marked as reliable');
}

// Front View (Shoulder width / torso length >= 0.65)
// Torso length = 384 px. Shoulder width = 300 px (300/384 = 0.781 >= 0.65)
{
  const pose = createDummyPose();
  const torsoL_px = 384;
  const shoulderW_px = 300;

  const hipY = 0.65;
  const shY = hipY - torsoL_px / H;
  const midX = 0.50;
  const halfShX = (shoulderW_px / 2) / W;

  pose[LEFT_SHOULDER] = { x: midX - halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: midX + halfShX, y: shY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: midX - 0.10, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: midX + 0.10, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(result.cameraView === CameraView.FRONT, 'Front view correctly detected as FRONT');
  assert(!result.isReliable, 'Front view marked UNRELIABLE (sagittal lean cannot be measured in 2D)');
  assert(
    result.reasons.some((r) => r.includes('frontal view')),
    'Rejection reasons include frontal view explanation'
  );
}

console.log('\n=== TEST SUITE 3: Landmark Reliability & Fallback Handling ===');

// Tracking loss / null landmarks
{
  const result = measureTorsoInclination([], W, H);
  assert(result.cameraView === CameraView.UNKNOWN, 'Empty pose returns UNKNOWN view');
  assert(!result.isReliable, 'Empty pose is marked unreliable');
  assert(result.rawAngle === null, 'Empty pose returns null rawAngle');
  assert(result.reasons.includes('tracking loss'), 'Empty pose specifies tracking loss');
}

// Single-side visibility fallback (Side view where far side is occluded)
{
  const pose = createDummyPose();
  // Left side valid, right side low visibility
  pose[LEFT_SHOULDER] = { x: 0.50, y: 0.30, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.50, y: 0.60, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.52, y: 0.30, z: 0.0, visibility: 0.20, presence: 0.95 };
  pose[RIGHT_HIP] = { x: 0.52, y: 0.60, z: 0.0, visibility: 0.20, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(result.isReliable, 'Single-side visible pose is reliable');
  assert(result.source === 'left', 'Source correctly identifies left side');
  assert(result.cameraView === CameraView.SIDE, 'Single side fallback defaults to SIDE view');
  assertClose(result.rawAngle!, 0.0, 1e-4, 'Single-side calculates vertical angle accurately');
}

// Both sides low visibility
{
  const pose = createDummyPose();
  pose[LEFT_SHOULDER] = { x: 0.50, y: 0.30, z: 0.0, visibility: 0.20, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.52, y: 0.30, z: 0.0, visibility: 0.20, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(!result.isReliable, 'Both sides low visibility marked unreliable');
  assert(result.rawAngle === null, 'Both sides low visibility returns null angle');
  assert(
    result.reasons.some((r) => r.includes('low visibility')),
    'Rejection reason includes low visibility'
  );
}

// Landmark out of frame
{
  const pose = createDummyPose();
  pose[LEFT_SHOULDER] = { x: -0.05, y: 0.30, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.52, y: 0.30, z: 0.0, visibility: 0.20, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(!result.isReliable, 'Out of frame landmark marked unreliable');
  assert(result.rawAngle === null, 'Out of frame landmark returns null angle');
}

// Foreshortened torso (< 5% frame width)
{
  const pose = createDummyPose();
  // Very small torso length (e.g. 10 pixels high in 720 wide image)
  pose[LEFT_SHOULDER] = { x: 0.50, y: 0.50, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.51, y: 0.50, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.50, y: 0.51, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: 0.51, y: 0.51, z: 0.0, visibility: 0.95, presence: 0.95 };

  const result = measureTorsoInclination(pose, W, H);
  assert(!result.isReliable, 'Foreshortened torso marked unreliable');
  assert(result.reasons.includes('foreshortened'), 'Rejection reasons include foreshortened');
}

console.log('\n=== TEST SUITE 4: Temporal Smoothing & Tracking Loss Reset Lifecycle ===');

{
  const smoother = new AngleSmoother(0.45);
  const pose = createDummyPose();
  const torsoL_px = 300;
  const hipX_px = 360;
  const hipY_px = 700;

  const halfShX = 3.5 / W;
  const hipX = hipX_px / W;
  const hipY = hipY_px / H;

  pose[LEFT_HIP] = { x: hipX - halfShX, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: hipX + halfShX, y: hipY, z: 0.0, visibility: 0.95, presence: 0.95 };

  // Frame 1: 0° upright
  pose[LEFT_SHOULDER] = { x: hipX - halfShX, y: (hipY_px - torsoL_px) / H, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: hipX + halfShX, y: (hipY_px - torsoL_px) / H, z: 0.0, visibility: 0.95, presence: 0.95 };

  const res1 = measureTorsoInclination(pose, W, H, smoother);
  assertClose(res1.smoothedAngle!, 0.0, 1e-4, 'Smoother initializes directly to 0.0° on first reading');

  // Frame 2: Lean forward to 20°
  const rad20 = (20 * Math.PI) / 180.0;
  const shX20_px = hipX_px + torsoL_px * Math.sin(rad20);
  const shY20_px = hipY_px - torsoL_px * Math.cos(rad20);

  pose[LEFT_SHOULDER] = { x: (shX20_px - 3.5) / W, y: shY20_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: (shX20_px + 3.5) / W, y: shY20_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };

  const res2 = measureTorsoInclination(pose, W, H, smoother);
  // Expected rawAngle = 20.0°, smoothed = 0.45 * 20.0 + 0.55 * 0.0 = 9.0°
  assertClose(res2.rawAngle!, 20.0, 1e-4, 'Raw angle calculated as exactly 20.0° in pixel space');
  assertClose(res2.smoothedAngle!, 9.0, 1e-4, 'Smoother applies EMA update (0.45 * 20° = 9.0°)');

  // Frame 3: Tracking loss occurs (empty pose)
  const res3 = measureTorsoInclination([], W, H, smoother);
  assert(res3.smoothedAngle === null, 'Smoother resets to null on tracking loss');

  // Frame 4: Tracking recovered at 30° lean
  const rad30 = (30 * Math.PI) / 180.0;
  const shX30_px = hipX_px + torsoL_px * Math.sin(rad30);
  const shY30_px = hipY_px - torsoL_px * Math.cos(rad30);

  pose[LEFT_SHOULDER] = { x: (shX30_px - 3.5) / W, y: shY30_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: (shX30_px + 3.5) / W, y: shY30_px / H, z: 0.0, visibility: 0.95, presence: 0.95 };

  const res4 = measureTorsoInclination(pose, W, H, smoother);
  // Post-reset reading should immediately initialize to 30.0° without lingering from 9.0°
  assertClose(res4.smoothedAngle!, 30.0, 1e-4, 'Post-loss recovery reinitializes directly to 30.0° without stale history');
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
