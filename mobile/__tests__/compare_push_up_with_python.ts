/**
 * Cross-Platform Parity Verification for Push-Up Stage Detection & Repetition Counting
 * (STEP 6.1.3).
 *
 * Compares TypeScript `PushUpStageDetector` and `PushUpRepCounter` against
 * Python `doc/push_up_stage.py` & `doc/push_up_counter.py` across 605 deterministic
 * events (including position-eligibility gating) and verifies independently
 * specified ground-truth repetition counts.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AnatomicalSide } from '../src/types/exercise.ts';
import { PushUpEligibilityStatus } from '../src/utils/pushUpPosition.ts';
import { PushUpStageDetector } from '../src/utils/pushUpStage.ts';
import { PushUpRepCounter } from '../src/utils/pushUpCounter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const jsonPath = path.join(__dirname, 'expected_push_up_results.json');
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

console.log('================================================================');
console.log('CROSS-PLATFORM PUSH-UP PARITY: TypeScript vs Python Reference');
console.log('================================================================');

for (const [scenarioName, scenario] of Object.entries<any>(fixtureData)) {
  const initialSide: AnatomicalSide =
    scenario.initial_side === 'RIGHT'
      ? AnatomicalSide.RIGHT
      : AnatomicalSide.LEFT;

  const detector = new PushUpStageDetector(undefined, initialSide);
  const counter = new PushUpRepCounter(initialSide);

  console.log(
    `\n--- Scenario: ${scenarioName} (${scenario.records.length} events, initialSide=${initialSide}) ---`
  );

  let lastReportedRep = 0;
  let preResetReps: number | null = null;

  for (let idx = 0; idx < scenario.records.length; idx++) {
    const { input, expected } = scenario.records[idx];
    const label = `${scenarioName}#${idx}`;

    if (input.action === 'set_side') {
      const targetSide: AnatomicalSide =
        input.side === 'RIGHT' ? AnatomicalSide.RIGHT : AnatomicalSide.LEFT;
      const dChanged = detector.setSelectedSide(targetSide);
      const cChanged = counter.setSelectedSide(targetSide);

      checkEqual(dChanged, expected.detector_changed, `${label} detector_changed`);
      checkEqual(cChanged, expected.counter_changed, `${label} counter_changed`);
      checkEqual(detector.selectedSide, expected.selected_side, `${label} selectedSide`);
      checkEqual(detector.stage, expected.stage, `${label} stage`);
      checkEqual(counter.reps, expected.reps, `${label} reps`);
      checkEqual(counter.repState, expected.rep_state, `${label} repState`);
      checkEqual(counter.isCounting, expected.is_counting, `${label} isCounting`);
      checkEqual(counter.isReady, expected.is_ready, `${label} isReady`);
      console.log(
        `  🔄 Switched side -> ${targetSide} (preserved reps=${counter.reps})`
      );
    } else if (input.action === 'reset') {
      preResetReps = counter.reps;
      detector.reset();
      counter.reset();

      checkEqual(detector.selectedSide, expected.selected_side, `${label} selectedSide`);
      checkEqual(detector.stage, expected.stage, `${label} stage`);
      checkEqual(counter.reps, expected.reps, `${label} reps`);
      checkEqual(counter.repState, expected.rep_state, `${label} repState`);
      checkEqual(counter.isCounting, expected.is_counting, `${label} isCounting`);
      checkEqual(counter.isReady, expected.is_ready, `${label} isReady`);
      lastReportedRep = 0;
      console.log('  🧹 Explicit reset executed (reps=0)');
    } else {
      const lVal = decodeNum(input.left_elbow);
      const rVal = decodeNum(input.right_elbow);
      const ts = decodeNum(input.timestamp_sec) as number;
      const elig = input.position_eligibility as PushUpEligibilityStatus;

      const sr = detector.update(lVal, rVal, ts, elig);
      const cr = counter.update(sr);

      checkEqual(sr.stage, expected.stage, `${label} stage`);
      checkEqual(sr.selectedSide, expected.selected_side, `${label} selectedSide`);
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
        sr.positionEligibility,
        expected.position_eligibility,
        `${label} positionEligibility`
      );
      checkEqual(
        sr.isPositionEligible,
        expected.is_position_eligible,
        `${label} isPositionEligible`
      );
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

      if (cr.reps > lastReportedRep) {
        console.log(
          `  🎉 REP ${cr.reps} COMPLETED at t=${ts.toFixed(3)}s (Side: ${sr.selectedSide}, Stage: ${sr.stage})`
        );
        lastReportedRep = cr.reps;
      }
    }
  }

  // Independent ground-truth rep count verification
  if (
    scenario.independent_expected_pre_reset_reps !== null &&
    scenario.independent_expected_pre_reset_reps !== undefined
  ) {
    checkEqual(
      preResetReps,
      scenario.independent_expected_pre_reset_reps,
      `${scenarioName} independent expected pre-reset reps`
    );
  }
  checkEqual(
    counter.reps,
    scenario.independent_expected_final_reps,
    `${scenarioName} independent expected final reps`
  );
}

console.log('\n================================================================');
console.log(
  `VERIFICATION RESULT: ${passedChecks} / ${totalChecks} checks passed!`
);
if (failedChecks === 0) {
  console.log(
    '>>> 100% PUSH-UP STATE MACHINE, ELIGIBILITY GATE & COUNTER PARITY CONFIRMED <<<'
  );
} else {
  console.error(`>>> FAILED ${failedChecks} checks <<<`);
  process.exit(1);
}
console.log('================================================================');
