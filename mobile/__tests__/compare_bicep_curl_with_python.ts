/**
 * Cross-Platform Parity Verification for Bicep Curl Stage Detection & Repetition Counting
 * (STEP 6.1.2).
 *
 * Compares React Native TypeScript `BicepCurlStageDetector`, `BicepCurlRepCounter`,
 * and `BicepCurlExerciseTracker` against Python `doc/bicep_curl_stage.py` &
 * `doc/bicep_curl_counter.py` across 619 deterministic movement & lifecycle events.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ArmSide,
  BicepCurlStageDetector,
} from '../src/utils/bicepCurlStage.ts';
import { BicepCurlRepCounter } from '../src/utils/bicepCurlCounter.ts';
import { BicepCurlExerciseTracker } from '../src/exercises/bicepCurlTracker.ts';
import type { JointAngleMeasurement, JointKey } from '../src/utils/angles.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const jsonPath = path.join(__dirname, 'expected_bicep_curl_results.json');
const fixtureData = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

let totalChecks = 0;
let passedChecks = 0;
let failedChecks = 0;

function checkEqual<T>(actual: T, expected: T, msg: string): void {
  totalChecks++;
  if (actual === expected) {
    passedChecks++;
  } else {
    failedChecks++;
    console.error(`  ✗ FAIL [${msg}]: Got ${actual}, expected ${expected}`);
  }
}

function checkClose(
  actual: number | null,
  expected: number | null,
  tolerance: number,
  msg: string
): void {
  totalChecks++;
  if (actual === null && expected === null) {
    passedChecks++;
    return;
  }
  if (actual === null || expected === null) {
    failedChecks++;
    console.error(
      `  ✗ FAIL [${msg}]: Null mismatch. Got ${actual}, expected ${expected}`
    );
    return;
  }
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    passedChecks++;
  } else {
    failedChecks++;
    console.error(
      `  ✗ FAIL [${msg}]: Got ${actual}, expected ${expected}, diff ${diff}`
    );
  }
}

function decodeNum(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (val === 'NaN') return Number.NaN;
  if (val === 'Infinity') return Number.POSITIVE_INFINITY;
  if (val === '-Infinity') return Number.NEGATIVE_INFINITY;
  return Number(val);
}

function makeElbowMeasurement(
  key: 'L-Elb' | 'R-Elb',
  val: number | null
): JointAngleMeasurement | null {
  if (val === null) return null;
  return {
    key: key as JointKey,
    label: key,
    rawAngle: val,
    smoothedAngle: val,
    vertexPx: [360, 640],
    vertexNormalized: [0.5, 0.5],
    reliability: {
      isReliable: true,
      reasons: [],
      proximalDistPx: 120,
      vertexDistPx: 120,
      upperSegPx: 150,
      lowerSegPx: 150,
    },
    alignRight: key === 'L-Elb',
  };
}

console.log('================================================================');
console.log('CROSS-PLATFORM BICEP CURL PARITY: TypeScript vs Python Reference');
console.log('================================================================');

for (const [scenarioName, scenario] of Object.entries<any>(fixtureData)) {
  const initialArm: ArmSide =
    scenario.initial_arm === 'RIGHT' ? ArmSide.RIGHT : ArmSide.LEFT;

  const detector = new BicepCurlStageDetector(undefined, initialArm);
  const counter = new BicepCurlRepCounter(initialArm);
  const tracker = new BicepCurlExerciseTracker({ selectedArm: initialArm });

  console.log(
    `\n--- Scenario: ${scenarioName} (${scenario.records.length} events, initialArm=${initialArm}) ---`
  );

  let lastReportedRep = 0;

  for (let idx = 0; idx < scenario.records.length; idx++) {
    const { input, expected } = scenario.records[idx];
    const label = `${scenarioName}#${idx}`;

    if (input.action === 'set_arm') {
      const targetArm: ArmSide =
        input.arm === 'RIGHT' ? ArmSide.RIGHT : ArmSide.LEFT;
      const dChanged = detector.setSelectedArm(targetArm);
      const cChanged = counter.setSelectedArm(targetArm);
      const tChanged = tracker.setSelectedArm(targetArm);
      const snap = tracker.getSnapshot();

      checkEqual(dChanged, expected.detector_changed, `${label} detector_changed`);
      checkEqual(cChanged, expected.counter_changed, `${label} counter_changed`);
      checkEqual(tChanged, expected.detector_changed, `${label} tracker_changed`);
      checkEqual(detector.selectedArm, expected.selected_arm, `${label} selectedArm`);
      checkEqual(detector.stage, expected.stage, `${label} stage`);
      checkEqual(counter.reps, expected.reps, `${label} reps`);
      checkEqual(counter.repState, expected.rep_state, `${label} repState`);
      checkEqual(counter.isCounting, expected.is_counting, `${label} isCounting`);
      checkEqual(counter.isReady, expected.is_ready, `${label} isReady`);
      checkEqual(snap.repetition.reps, expected.reps, `${label} tracker reps`);
      checkEqual(
        snap.measurements.selectedArm,
        expected.selected_arm,
        `${label} tracker selectedArm`
      );
      console.log(
        `  🔄 Switched arm -> ${targetArm} (preserved reps=${counter.reps})`
      );
    } else if (input.action === 'reset') {
      detector.reset();
      counter.reset();
      tracker.resetSession();
      const snap = tracker.getSnapshot();

      checkEqual(detector.selectedArm, expected.selected_arm, `${label} selectedArm`);
      checkEqual(detector.stage, expected.stage, `${label} stage`);
      checkEqual(counter.reps, expected.reps, `${label} reps`);
      checkEqual(counter.repState, expected.rep_state, `${label} repState`);
      checkEqual(counter.isCounting, expected.is_counting, `${label} isCounting`);
      checkEqual(counter.isReady, expected.is_ready, `${label} isReady`);
      checkEqual(snap.repetition.reps, expected.reps, `${label} tracker reps`);
      lastReportedRep = 0;
      console.log('  🧹 Explicit reset executed (reps=0)');
    } else {
      const lVal = decodeNum(input.left_elbow);
      const rVal = decodeNum(input.right_elbow);
      const ts = decodeNum(input.timestamp_sec) as number;

      const sr = detector.update(lVal, rVal, ts);
      const cr = counter.update(sr);

      const jointAngles: JointAngleMeasurement[] = [];
      const lm = makeElbowMeasurement('L-Elb', lVal);
      const rm = makeElbowMeasurement('R-Elb', rVal);
      if (lm) jointAngles.push(lm);
      if (rm) jointAngles.push(rm);

      const tOut = tracker.update({
        landmarks: null,
        frameDimensions: { width: 720, height: 1280 },
        jointAngles,
        timestampSec: ts,
        isTracking: true,
      });

      checkEqual(sr.stage, expected.stage, `${label} stage`);
      checkEqual(sr.selectedArm, expected.selected_arm, `${label} selectedArm`);
      checkClose(
        sr.activeElbowAngle,
        expected.active_elbow_angle,
        1e-3,
        `${label} activeElbowAngle`
      );
      checkClose(
        sr.leftElbowAngle,
        expected.left_elbow_angle,
        1e-3,
        `${label} leftElbowAngle`
      );
      checkClose(
        sr.rightElbowAngle,
        expected.right_elbow_angle,
        1e-3,
        `${label} rightElbowAngle`
      );
      checkClose(
        sr.elbowVelocity,
        expected.elbow_velocity,
        1e-3,
        `${label} elbowVelocity`
      );
      checkEqual(sr.source, expected.source, `${label} source`);
      checkEqual(
        sr.isTimestampValid,
        expected.is_timestamp_valid,
        `${label} isTimestampValid`
      );
      checkEqual(
        sr.timestampDiscontinuity,
        expected.timestamp_discontinuity,
        `${label} timestampDiscontinuity`
      );

      checkEqual(cr.reps, expected.reps, `${label} reps`);
      checkEqual(cr.repState, expected.rep_state, `${label} repState`);
      checkEqual(cr.isCounting, expected.is_counting, `${label} isCounting`);
      checkEqual(cr.isReady, expected.is_ready, `${label} isReady`);
      checkEqual(
        cr.repCompleted,
        expected.rep_completed,
        `${label} repCompleted`
      );

      // Verify BicepCurlExerciseTracker wrapper matches 1:1
      checkEqual(tOut.stage.stage, expected.stage, `${label} tracker stage`);
      checkEqual(tOut.repetition.reps, expected.reps, `${label} tracker reps`);
      checkEqual(
        tOut.repetition.isInProgress,
        expected.is_counting,
        `${label} tracker isInProgress`
      );
      checkEqual(
        tOut.repetition.repJustCompleted,
        expected.rep_completed,
        `${label} tracker repJustCompleted`
      );

      if (cr.reps > lastReportedRep) {
        console.log(
          `  🎉 REP ${cr.reps} COMPLETED at t=${ts.toFixed(3)}s (Arm: ${sr.selectedArm}, Stage: ${sr.stage})`
        );
        lastReportedRep = cr.reps;
      }
    }
  }
}

console.log('\n================================================================');
console.log(
  `VERIFICATION RESULT: ${passedChecks} / ${totalChecks} checks passed!`
);
if (failedChecks === 0) {
  console.log(
    '>>> 100% BICEP CURL STATE MACHINE, COUNTER & TRACKER PARITY CONFIRMED <<<'
  );
} else {
  console.error(`>>> FAILED ${failedChecks} checks <<<`);
  process.exit(1);
}
console.log('================================================================');
