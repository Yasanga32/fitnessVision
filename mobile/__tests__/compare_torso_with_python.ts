/**
 * Cross-Platform Parity Verification for Squat Torso Inclination & Camera Viewpoint.
 *
 * Compares React Native TypeScript output (`torsoInclination.ts`) against the Python
 * ground truth (`doc/torso_inclination.py`) across 13 diverse scenarios and 16 sequential
 * frames with temporal smoothing.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  measureTorsoInclination,
  CameraView,
} from '../src/utils/torsoInclination.ts';
import { AngleSmoother } from '../src/utils/smoothing.ts';
import type { Landmark } from '../src/types/pose.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const jsonPath = path.join(__dirname, 'expected_python_torso_results.json');
const testData = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

const frameWidth: number = testData.frame_width;
const frameHeight: number = testData.frame_height;

let totalChecks = 0;
let passedChecks = 0;
let failedChecks = 0;

function checkEqual<T>(actual: T, expected: T, msg: string) {
  totalChecks++;
  if (actual === expected) {
    passedChecks++;
  } else {
    failedChecks++;
    console.error(`  ✗ FAIL [${msg}]: Got ${actual}, expected ${expected}`);
  }
}

function checkClose(actual: number | null, expected: number | null, tolerance: number, msg: string) {
  totalChecks++;
  if (actual === null && expected === null) {
    passedChecks++;
    return;
  }
  if (actual === null || expected === null) {
    failedChecks++;
    console.error(`  ✗ FAIL [${msg}]: Null mismatch. Got ${actual}, expected ${expected}`);
    return;
  }
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    passedChecks++;
  } else {
    failedChecks++;
    console.error(`  ✗ FAIL [${msg}]: Got ${actual}, expected ${expected}, diff ${diff}`);
  }
}

function checkArrayEqual(actual: string[], expected: string[], msg: string) {
  totalChecks++;
  const match =
    actual.length === expected.length &&
    actual.every((item, idx) => item === expected[idx]);
  if (match) {
    passedChecks++;
  } else {
    failedChecks++;
    console.error(`  ✗ FAIL [${msg}]: Got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
}

console.log('================================================================');
console.log('CROSS-PLATFORM TORSO INCLINATION PARITY: TypeScript vs Python');
console.log('================================================================');

// 1. Static Scenarios
console.log('\n--- Evaluating 13 Static Scenarios ---');
for (const [name, scenario] of Object.entries<any>(testData.scenarios)) {
  const landmarks: Landmark[] = scenario.landmarks;
  const expected = scenario.expected;

  const actual = measureTorsoInclination(landmarks, frameWidth, frameHeight);

  checkClose(actual.rawAngle, expected.raw_angle, 1e-4, `${name} - rawAngle`);
  checkEqual(actual.cameraView, expected.camera_view, `${name} - cameraView`);
  checkEqual(actual.isReliable, expected.is_reliable, `${name} - isReliable`);
  checkEqual(actual.source, expected.source, `${name} - source`);
  checkArrayEqual(actual.reasons, expected.reasons, `${name} - reasons`);

  if (expected.shoulder_px) {
    checkEqual(actual.shoulderPx?.[0], expected.shoulder_px[0], `${name} - shoulderPx[0]`);
    checkEqual(actual.shoulderPx?.[1], expected.shoulder_px[1], `${name} - shoulderPx[1]`);
  } else {
    checkEqual(actual.shoulderPx, null, `${name} - shoulderPx null`);
  }

  if (expected.hip_px) {
    checkEqual(actual.hipPx?.[0], expected.hip_px[0], `${name} - hipPx[0]`);
    checkEqual(actual.hipPx?.[1], expected.hip_px[1], `${name} - hipPx[1]`);
  } else {
    checkEqual(actual.hipPx, null, `${name} - hipPx null`);
  }

  const statusStr = actual.isReliable ? 'RELIABLE' : `UNRELIABLE (${actual.reasons.join(', ')})`;
  const angleStr = actual.rawAngle !== null ? `${actual.rawAngle.toFixed(2)}°` : 'None';
  console.log(`  ${name.padEnd(28)} | View: ${actual.cameraView.padEnd(14)} | Angle: ${angleStr.padEnd(8)} | Status: ${statusStr}`);
}

// 2. Dynamic Sequence with Temporal Smoothing
console.log('\n--- Evaluating 16 Sequential Frames with Temporal Smoothing (alpha=0.45) ---');
const smoother = new AngleSmoother(0.45);

for (const frame of testData.sequence) {
  const landmarks: Landmark[] = frame.landmarks;
  const expected = frame.expected;

  const actual = measureTorsoInclination(landmarks, frameWidth, frameHeight, smoother);

  checkClose(actual.rawAngle, expected.raw_angle, 1e-4, `Frame ${frame.frame_idx} - rawAngle`);
  checkClose(actual.smoothedAngle, expected.smoothed_angle, 1e-4, `Frame ${frame.frame_idx} - smoothedAngle`);
  checkEqual(actual.cameraView, expected.camera_view, `Frame ${frame.frame_idx} - cameraView`);
  checkEqual(actual.isReliable, expected.is_reliable, `Frame ${frame.frame_idx} - isReliable`);
  checkEqual(actual.source, expected.source, `Frame ${frame.frame_idx} - source`);

  const rawStr = actual.rawAngle !== null ? `${actual.rawAngle.toFixed(1)}°` : 'None';
  const smoothStr = actual.smoothedAngle !== null ? `${actual.smoothedAngle.toFixed(1)}°` : 'None';
  console.log(`  Frame ${String(frame.frame_idx).padStart(2)} | Input: ${String(frame.lean_input).padStart(4)}° | Raw: ${rawStr.padStart(6)} | Smoothed: ${smoothStr.padStart(6)} | Reliable: ${actual.isReliable}`);
}

console.log('\n================================================================');
console.log(`PARITY RESULTS: ${passedChecks} / ${totalChecks} checks passed!`);
if (failedChecks === 0) {
  console.log('>>> 100% TORSO INCLINATION & VIEWPOINT PARITY CONFIRMED <<<');
} else {
  console.error(`>>> ${failedChecks} CHECKS FAILED <<<`);
  process.exit(1);
}
console.log('================================================================\n');
