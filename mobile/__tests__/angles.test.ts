/**
 * Unit tests for Mobile Joint Angle Calculation and Temporal Smoothing.
 * Tests pure math functions, edge cases, invalid inputs, and smoothing states.
 */

import {
  calculateAngle,
  isLandmarkInFrame,
  getJointAngle,
  evaluateJointReliability,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  LEFT_KNEE_JOINT,
  RIGHT_KNEE_JOINT,
  LEFT_HIP_JOINT,
  RIGHT_HIP_JOINT,
} from '../src/utils/angles.ts';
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
    console.error(`  ✗ FAIL: ${msg} (got ${actual}, expected ${expected}, diff ${diff})`);
  }
}

console.log('=== TEST SUITE 1: calculateAngle() Math & Edge Cases ===');

// 1. Right Angle (90 degrees)
const rightAngle = calculateAngle([0, 100], [0, 0], [100, 0]);
assertClose(rightAngle, 90.0, 1e-4, 'Right angle returns 90.0°');

// 2. Straight Line (180 degrees)
const straightAngle = calculateAngle([-100, 0], [0, 0], [100, 0]);
assertClose(straightAngle, 180.0, 1e-4, 'Straight angle returns 180.0°');

// 3. Acute Angle (45 degrees)
const acuteAngle = calculateAngle([100, 100], [0, 0], [100, 0]);
assertClose(acuteAngle, 45.0, 1e-4, 'Acute angle returns 45.0°');

// 4. Overlapping Ray (0 degrees)
const zeroAngle = calculateAngle([100, 0], [0, 0], [100, 0]);
assertClose(zeroAngle, 0.0, 1e-4, 'Coincident rays return 0.0°');

// 5. Zero-length segments (coincident points)
const degA = calculateAngle([0, 0], [0, 0], [100, 0]);
assert(degA === 0.0, 'Zero-length segment BA returns 0.0 without crash/NaN');
const degB = calculateAngle([100, 0], [0, 0], [0, 0]);
assert(degB === 0.0, 'Zero-length segment BC returns 0.0 without crash/NaN');

// 6. Scale invariance
const scaledA = calculateAngle([0, 50], [0, 0], [50, 0]);
assertClose(scaledA, rightAngle, 1e-4, 'Scaling segments preserves angle exactly');

// 7. Translation invariance
const transA = calculateAngle([150, 250], [150, 150], [250, 150]);
assertClose(transA, 90.0, 1e-4, 'Translating points preserves angle exactly');

console.log('\n=== TEST SUITE 2: isLandmarkInFrame() Boundary & Margin Checks ===');

assert(isLandmarkInFrame({ x: 0.5, y: 0.5 }), 'Center point (0.5, 0.5) is in frame');
assert(isLandmarkInFrame({ x: 0.0, y: 0.0 }), 'Corner (0.0, 0.0) is in frame');
assert(isLandmarkInFrame({ x: 1.0, y: 1.0 }), 'Corner (1.0, 1.0) is in frame');
assert(!isLandmarkInFrame({ x: -0.05, y: 0.5 }), 'Negative X is out of frame');
assert(!isLandmarkInFrame({ x: 1.05, y: 0.5 }), 'X > 1.0 is out of frame');
assert(!isLandmarkInFrame({ x: 0.5, y: -0.05 }), 'Negative Y is out of frame');
assert(!isLandmarkInFrame({ x: 0.5, y: 1.05 }), 'Y > 1.0 is out of frame');
assert(isLandmarkInFrame({ x: -0.05, y: 0.5 }, 0.1), 'With 0.1 margin, -0.05 is in frame');

console.log('\n=== TEST SUITE 3: getJointAngle() Landmark Validation ===');

const pose = createDummyPose();
// Configure Left Arm: Shoulder (11) at (0.4, 0.2), Elbow (13) at (0.4, 0.4), Wrist (15) at (0.6, 0.4)
pose[11] = { x: 0.4, y: 0.2, z: 0.0, visibility: 0.9, presence: 0.9 };
pose[13] = { x: 0.4, y: 0.4, z: 0.0, visibility: 0.9, presence: 0.9 };
pose[15] = { x: 0.6, y: 0.4, z: 0.0, visibility: 0.9, presence: 0.9 };

const frameW = 640;
const frameH = 480;

const validElbow = getJointAngle(pose, LEFT_ELBOW_JOINT, frameW, frameH, 0.5);
assert(validElbow !== null, 'Valid landmarks compute non-null joint data');
if (validElbow) {
  assertClose(validElbow.angle, 90.0, 1e-2, 'Valid 90° elbow calculates 90.0°');
  assert(
    validElbow.vertexPx[0] === Math.trunc(0.4 * frameW) &&
      validElbow.vertexPx[1] === Math.trunc(0.4 * frameH),
    'Vertex pixel matches elbow position'
  );
}

// Low visibility landmark
pose[13].visibility = 0.3;
const lowVisElbow = getJointAngle(pose, LEFT_ELBOW_JOINT, frameW, frameH, 0.5);
assert(lowVisElbow === null, 'Visibility < 0.5 returns null');
pose[13].visibility = 0.9;

// Low presence landmark
pose[15].presence = 0.2;
const lowPresElbow = getJointAngle(pose, LEFT_ELBOW_JOINT, frameW, frameH, 0.5, 0.5);
assert(lowPresElbow === null, 'Presence < 0.5 returns null');
pose[15].presence = 0.9;

// Landmark out of frame
pose[11].y = 1.1;
const outFrameElbow = getJointAngle(pose, LEFT_ELBOW_JOINT, frameW, frameH, 0.5);
assert(outFrameElbow === null, 'Landmark outside frame returns null');
pose[11].y = 0.2;

// Incomplete pose array
const incompletePose = pose.slice(0, 20);
assert(getJointAngle(incompletePose, LEFT_ELBOW_JOINT, frameW, frameH) === null, 'Incomplete pose array returns null');

console.log('\n=== TEST SUITE 4: evaluateJointReliability() Diagnostic Rules ===');

// Setup standard front pose
const frontPose = createDummyPose();
// Left side:
frontPose[11] = { x: 0.6, y: 0.2, z: 0.0, visibility: 0.9 }; // L-Sh
frontPose[13] = { x: 0.7, y: 0.35, z: 0.0, visibility: 0.9 }; // L-Elb
frontPose[15] = { x: 0.7, y: 0.5, z: 0.0, visibility: 0.9 }; // L-Wr
// Right side:
frontPose[12] = { x: 0.4, y: 0.2, z: 0.0, visibility: 0.9 }; // R-Sh
frontPose[14] = { x: 0.3, y: 0.35, z: 0.0, visibility: 0.9 }; // R-Elb
frontPose[16] = { x: 0.3, y: 0.5, z: 0.0, visibility: 0.9 }; // R-Wr

const cleanRel = evaluateJointReliability(
  frontPose,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  frameW,
  frameH
);
assert(cleanRel.isReliable, 'Clean front pose is marked reliable');
assert(cleanRel.reasons.length === 0, 'Clean front pose has 0 failure reasons');

// 1. Low visibility on selected joint
frontPose[13].visibility = 0.4;
const lowVisRel = evaluateJointReliability(
  frontPose,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  frameW,
  frameH
);
assert(!lowVisRel.isReliable, 'Low visibility is marked unreliable');
assert(lowVisRel.reasons.includes('low visibility'), 'Reasons includes "low visibility"');
frontPose[13].visibility = 0.9;

// 2. Out of frame
frontPose[15].y = 1.05;
const outFrameRel = evaluateJointReliability(
  frontPose,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  frameW,
  frameH
);
assert(!outFrameRel.isReliable, 'Out of frame is marked unreliable');
assert(outFrameRel.reasons.includes('out of frame'), 'Reasons includes "out of frame"');
frontPose[15].y = 0.5;

// 3. Vertex overlap (L and R elbows too close in 2D)
frontPose[14].x = frontPose[13].x + 0.01;
frontPose[14].y = frontPose[13].y;
const overlapRel = evaluateJointReliability(
  frontPose,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  frameW,
  frameH
);
assert(!overlapRel.isReliable, 'Overlapping vertices marked unreliable');
assert(overlapRel.reasons.includes('L/R overlap'), 'Reasons includes "L/R overlap"');
frontPose[14].x = 0.3;

// 4. Side-profile far side occlusion
// Bring shoulders close together (proximal collapsed in 2D)
frontPose[11].x = 0.51;
frontPose[12].x = 0.50;
frontPose[13].z = 0.15; // Far side is deeper in Z
frontPose[14].z = 0.00;
const farSideRel = evaluateJointReliability(
  frontPose,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  frameW,
  frameH
);
assert(!farSideRel.isReliable, 'Far-side occluded joint marked unreliable');
assert(farSideRel.reasons.includes('far-side occluded'), 'Reasons includes "far-side occluded"');
frontPose[11].x = 0.6;
frontPose[12].x = 0.4;
frontPose[13].z = 0.0;

// 5. Severe Foreshortening (wrist very close to elbow)
frontPose[15].x = frontPose[13].x + 0.005;
frontPose[15].y = frontPose[13].y + 0.005;
const foreRel = evaluateJointReliability(
  frontPose,
  LEFT_ELBOW_JOINT,
  RIGHT_ELBOW_JOINT,
  frameW,
  frameH
);
assert(!foreRel.isReliable, 'Foreshortened segment marked unreliable');
assert(foreRel.reasons.includes('foreshortened'), 'Reasons includes "foreshortened"');

console.log('\n=== TEST SUITE 5: AngleSmoother (EMA & Reset Lifecycle) ===');

const smoother = new AngleSmoother(0.45);

// First update sets baseline without lag
const s1 = smoother.update('L-Elb', 90.0);
assertClose(s1, 90.0, 1e-4, 'First reading initializes smoothed angle directly to 90.0°');

// Second update: 0.45 * 100 + 0.55 * 90 = 94.5
const s2 = smoother.update('L-Elb', 100.0);
assertClose(s2, 94.5, 1e-4, 'Second reading smoothly updates with EMA to 94.5°');

// Third update: 0.45 * 110 + 0.55 * 94.5 = 49.5 + 51.975 = 101.475
const s3 = smoother.update('L-Elb', 110.0);
assertClose(s3, 101.475, 1e-4, 'Third reading smoothly updates with EMA to 101.475°');

// Independent joint tracking
const r1 = smoother.update('R-Elb', 120.0);
assertClose(r1, 120.0, 1e-4, 'Independent joint R-Elb initializes without affecting L-Elb');
assertClose(smoother.get('L-Elb')!, 101.475, 1e-4, 'L-Elb value retained independently');

// Reset single joint on tracking loss
smoother.reset('L-Elb');
assert(smoother.get('L-Elb') === null, 'Resetting L-Elb clears stored value to null');
assert(smoother.get('R-Elb') !== null, 'R-Elb still retained after resetting L-Elb');

// Post-reset reading re-initializes immediately without stale jump
const s4 = smoother.update('L-Elb', 80.0);
assertClose(s4, 80.0, 1e-4, 'Post-reset reading immediately reinitializes to 80.0°');

// Reset all
smoother.resetAll();
assert(smoother.get('L-Elb') === null, 'resetAll() clears L-Elb');
assert(smoother.get('R-Elb') === null, 'resetAll() clears R-Elb');

console.log(`\n========================================`);
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log(`========================================`);

if (failed > 0) {
  process.exit(1);
}
