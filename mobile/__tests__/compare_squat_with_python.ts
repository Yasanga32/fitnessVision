/**
 * Cross-Platform Parity Verification for Squat Stage Detection & Repetition Counting.
 * Compares React Native TypeScript outputs against Python `doc/squat_stage.py` & `doc/squat_counter.py`
 * across 306 frames of realistic squat sequences.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  SquatStage,
  SquatStageDetector,
} from '../src/utils/squatStage.ts';
import type { SquatStageResult } from '../src/utils/squatStage.ts';
import {
  SquatRepCounter,
} from '../src/utils/squatCounter.ts';
import type { SquatCounterResult } from '../src/utils/squatCounter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const jsonPath = path.join(__dirname, 'expected_squat_results.json');
const testFrames = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

const detector = new SquatStageDetector();
const counter = new SquatRepCounter();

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

console.log('================================================================');
console.log('CROSS-PLATFORM SQUAT PARITY: TypeScript vs Python Implementation');
console.log('================================================================');
console.log(`Processing ${testFrames.length} timestamped movement frames...\n`);

let lastReportedRep = 0;

for (let idx = 0; idx < testFrames.length; idx++) {
  const { input, expected } = testFrames[idx];
  const t = input.timestamp_sec;

  const stageRes = detector.update(
    input.left_knee,
    input.right_knee,
    input.left_hip,
    input.right_hip,
    t
  );
  const counterRes = counter.update(stageRes);

  const frameLabel = `Frame ${idx} (t=${t.toFixed(3)}s)`;

  // 1. Stage matches
  checkEqual(stageRes.stage, expected.stage, `${frameLabel} stage`);

  // 2. Knee & Hip angles match
  checkClose(stageRes.kneeAngle, expected.knee_angle, 1e-3, `${frameLabel} knee angle`);
  checkClose(stageRes.hipAngle, expected.hip_angle, 1e-3, `${frameLabel} hip angle`);

  // 3. Velocities match
  checkClose(stageRes.kneeVelocity, expected.knee_velocity, 1e-3, `${frameLabel} knee velocity`);
  checkClose(stageRes.hipVelocity, expected.hip_velocity, 1e-3, `${frameLabel} hip velocity`);

  // 4. Source matches
  checkEqual(stageRes.source, expected.source, `${frameLabel} source`);

  // 5. Rep count matches
  checkEqual(counterRes.reps, expected.reps, `${frameLabel} reps`);

  // 6. Active counting state matches
  checkEqual(counterRes.isCounting, expected.is_counting, `${frameLabel} isCounting`);

  // 7. Rep completed flag matches
  checkEqual(counterRes.repCompleted, expected.rep_completed, `${frameLabel} repCompleted`);

  if (counterRes.reps > lastReportedRep) {
    console.log(`  🎉 REP ${counterRes.reps} COMPLETED at t=${t.toFixed(3)}s (Stage: ${stageRes.stage}, Source: ${stageRes.source})`);
    lastReportedRep = counterRes.reps;
  }
}

console.log('\n================================================================');
console.log(`VERIFICATION RESULT: ${passedChecks} / ${totalChecks} checks passed across ${testFrames.length} frames!`);
if (failedChecks === 0) {
  console.log('>>> 100% SQUAT STATE MACHINE & COUNTER PARITY CONFIRMED <<<');
} else {
  console.error(`>>> FAILED ${failedChecks} checks <<<`);
  process.exit(1);
}
console.log('================================================================');
