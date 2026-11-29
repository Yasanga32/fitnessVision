/**
 * Cross-Platform Verification Test.
 *
 * Compares React Native TypeScript joint angle calculation, reliability diagnostics,
 * and temporal smoothing against the ground-truth Python AI prototype (`doc/angles.py`, `doc/smoothing.py`).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getJointAngle,
  evaluateJointReliability,
  TRACKED_JOINTS,
} from '../src/utils/angles.ts';
import { AngleSmoother } from '../src/utils/smoothing.ts';
import type { Landmark } from '../src/types/pose.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const jsonPath = path.join(__dirname, 'expected_python_results.json');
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

console.log('================================================================');
console.log('CROSS-PLATFORM VERIFICATION: TypeScript vs Python Implementation');
console.log('================================================================');
console.log(`Resolution: ${frameWidth} x ${frameHeight}\n`);

for (const [scenarioName, scenarioData] of Object.entries<any>(testData.scenarios)) {
  console.log(`--- Scenario: ${scenarioName.toUpperCase()} ---`);
  const landmarks: Landmark[] = scenarioData.landmarks;

  for (const jointDef of TRACKED_JOINTS) {
    const pyResult = scenarioData.joints[jointDef.key];

    const tsJointData = getJointAngle(
      landmarks,
      jointDef.joint,
      frameWidth,
      frameHeight,
      0.5
    );

    const tsReliability = evaluateJointReliability(
      landmarks,
      jointDef.joint,
      jointDef.oppositeJoint,
      frameWidth,
      frameHeight,
      0.5
    );

    // 1. Verify existence of joint data
    checkEqual(tsJointData !== null, pyResult.has_data, `${scenarioName} ${jointDef.key} hasData`);

    // 2. Verify raw angle calculation
    const tsAngle = tsJointData ? tsJointData.angle : null;
    checkClose(tsAngle, pyResult.raw_angle, 1e-4, `${scenarioName} ${jointDef.key} angle degrees`);

    // 3. Verify vertex pixel position
    if (tsJointData && pyResult.vertex_px) {
      checkEqual(tsJointData.vertexPx[0], pyResult.vertex_px[0], `${scenarioName} ${jointDef.key} vertex X`);
      checkEqual(tsJointData.vertexPx[1], pyResult.vertex_px[1], `${scenarioName} ${jointDef.key} vertex Y`);
    }

    // 4. Verify reliability flag
    checkEqual(tsReliability.isReliable, pyResult.is_reliable, `${scenarioName} ${jointDef.key} isReliable`);

    // 5. Verify reasons match
    const sortedTsReasons = [...tsReliability.reasons].sort();
    const sortedPyReasons = [...pyResult.reasons].sort();
    checkEqual(
      JSON.stringify(sortedTsReasons),
      JSON.stringify(sortedPyReasons),
      `${scenarioName} ${jointDef.key} reasons`
    );

    const angleStr = tsAngle !== null ? `${tsAngle.toFixed(2)}°` : 'None';
    const relStr = tsReliability.isReliable ? 'RELIABLE' : `UNRELIABLE (${tsReliability.reasons.join(', ')})`;
    console.log(`  ${jointDef.key.padEnd(7)} | TS: ${angleStr.padEnd(8)} | Py: ${(pyResult.raw_angle ? pyResult.raw_angle.toFixed(2) + '°' : 'None').padEnd(8)} | Status: ${relStr}`);
  }
  console.log('');
}

console.log('--- Temporal Smoothing Sequence Verification ---');
const tsSmoother = new AngleSmoother(0.45);
for (let i = 0; i < testData.smoothing_sequence.length; i++) {
  const item = testData.smoothing_sequence[i];
  const tsVal = tsSmoother.update('L-Knee', item.raw);
  checkClose(tsVal, item.smoothed, 1e-4, `Smoothing frame ${i + 1}`);
  console.log(`  Frame ${i + 1}: Raw=${item.raw}° -> TS Smoothed=${tsVal.toFixed(4)}° | Py Smoothed=${item.smoothed.toFixed(4)}° (Match ✓)`);
}

console.log('\n================================================================');
console.log(`VERIFICATION RESULT: ${passedChecks} / ${totalChecks} checks passed!`);
if (failedChecks === 0) {
  console.log('>>> 100% MATHEMATICAL & BEHAVIORAL EQUIVALENCE CONFIRMED <<<');
} else {
  console.error(`>>> FAILED ${failedChecks} checks <<<`);
  process.exit(1);
}
console.log('================================================================');
