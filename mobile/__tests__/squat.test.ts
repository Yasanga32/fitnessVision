/**
 * Automated Unit Tests for Mobile Squat Movement Detection & Repetition Counting.
 * Tests complete repetitions, partial movements, skipped transitions, duplicate states,
 * conservative tracking loss handling, and detector debounce behavior.
 */

import {
  SquatStage,
  SquatStageDetector,
} from '../src/utils/squatStage.ts';
import type { SquatStageResult } from '../src/utils/squatStage.ts';
import {
  RepState,
  SquatRepCounter,
} from '../src/utils/squatCounter.ts';
import type { SquatCounterResult } from '../src/utils/squatCounter.ts';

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

console.log('=== TEST SUITE 1: SquatRepCounter State Progression & Rules ===');

// Test 1: Valid single repetition
{
  const counter = new SquatRepCounter();
  const sequence = [
    SquatStage.STANDING,
    SquatStage.DESCENDING,
    SquatStage.BOTTOM,
    SquatStage.ASCENDING,
    SquatStage.STANDING,
  ];

  for (let i = 0; i < sequence.length - 1; i++) {
    const res = counter.update(sequence[i]);
    assert(res.reps === 0, `Pre-completion frame ${i} has 0 reps`);
    assert(!res.repCompleted, `Pre-completion frame ${i} has repCompleted=false`);
  }

  const finalRes = counter.update(sequence[sequence.length - 1]);
  assert(finalRes.reps === 1, 'Final STANDING frame increments rep count to 1');
  assert(finalRes.repCompleted, 'Final STANDING frame reports repCompleted=true');
  assert(counter.reps === 1, 'counter.reps property matches 1');
}

// Test 2: Valid multiple repetitions
{
  const counter = new SquatRepCounter();
  counter.update(SquatStage.STANDING);

  for (let rep = 1; rep <= 3; rep++) {
    counter.update(SquatStage.DESCENDING);
    counter.update(SquatStage.BOTTOM);
    counter.update(SquatStage.ASCENDING);
    const res = counter.update(SquatStage.STANDING);
    assert(res.reps === rep, `Rep ${rep} counted accurately`);
    assert(res.repCompleted, `Rep ${rep} flagged repCompleted=true on completion frame`);
  }
  assert(counter.reps === 3, 'Total 3 completed reps stored');
}

// Test 3: Repeated state updates (idempotency, no duplicate counts)
{
  const counter = new SquatRepCounter();
  for (let i = 0; i < 10; i++) counter.update(SquatStage.STANDING);
  assert(counter.reps === 0, '10 frames of STANDING do not increment');

  for (let i = 0; i < 15; i++) {
    const res = counter.update(SquatStage.DESCENDING);
    assert(res.isCounting, 'In-progress rep flags isCounting=true');
  }
  assert(counter.reps === 0, 'Repeated DESCENDING frames do not increment');

  for (let i = 0; i < 10; i++) counter.update(SquatStage.BOTTOM);
  for (let i = 0; i < 12; i++) counter.update(SquatStage.ASCENDING);

  // First frame in STANDING increments
  const completionRes = counter.update(SquatStage.STANDING);
  assert(completionRes.reps === 1, 'First frame back in STANDING increments to 1');
  assert(completionRes.repCompleted, 'repCompleted=true on exact transition');
  assert(!completionRes.isCounting, 'isCounting=false once returned to STANDING');

  // Subsequent frames in STANDING do not increment again
  for (let i = 0; i < 20; i++) {
    const postRes = counter.update(SquatStage.STANDING);
    assert(postRes.reps === 1, 'Repeated post-completion STANDING frames do not duplicate count');
    assert(!postRes.repCompleted, 'repCompleted=false on subsequent idle frames');
  }
}

// Test 4: Partial movement (reversing upward without reaching BOTTOM)
{
  const counter = new SquatRepCounter();
  counter.update(SquatStage.STANDING);
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.ASCENDING); // Did not reach BOTTOM!
  const res = counter.update(SquatStage.STANDING);
  assert(res.reps === 0, 'Partial squat without BOTTOM is rejected (0 reps)');
  assert(!res.repCompleted, 'No rep completed flag on partial movement');
  assert(!counter.isCounting, 'Counter returns to IDLE after partial attempt');
}

// Test 5: Skipped transitions
{
  const counterA = new SquatRepCounter();
  counterA.update(SquatStage.STANDING);
  counterA.update(SquatStage.BOTTOM); // Skipped DESCENDING!
  counterA.update(SquatStage.ASCENDING);
  const resA = counterA.update(SquatStage.STANDING);
  assert(resA.reps === 0, 'Skipping DESCENDING (STANDING -> BOTTOM) aborts rep');

  const counterB = new SquatRepCounter();
  counterB.update(SquatStage.STANDING);
  counterB.update(SquatStage.DESCENDING);
  counterB.update(SquatStage.STANDING); // Aborted before BOTTOM or ASCENDING
  assert(counterB.reps === 0, 'Direct return to STANDING from DESCENDING aborts rep');
}

// Test 6: Conservative tracking loss (UNKNOWN) handling
{
  const counter = new SquatRepCounter();
  counter.update(SquatStage.STANDING);
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.BOTTOM);

  // Pose occluded or tracking lost mid-movement
  const lossRes = counter.update(SquatStage.UNKNOWN);
  assert(lossRes.reps === 0, 'Tracking loss does not increment reps');
  assert(!lossRes.isCounting, 'UNKNOWN clears active counting state');
  assert(!counter.isCounting, 'rep_state resets to IDLE');

  // Resume movement after tracking loss without re-establishing full sequence
  counter.update(SquatStage.ASCENDING);
  const postLossRes = counter.update(SquatStage.STANDING);
  assert(postLossRes.reps === 0, 'Movement completed across UNKNOWN is conservative and NOT counted');
}

// Test 7: Reversal mid-ascent
{
  const counter = new SquatRepCounter();
  counter.update(SquatStage.STANDING);
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.BOTTOM);
  counter.update(SquatStage.ASCENDING);
  // User dips back down before finishing rep
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.BOTTOM);
  counter.update(SquatStage.ASCENDING);
  const res = counter.update(SquatStage.STANDING);
  // The first cycle was aborted by dipping back down, and the second cycle started from DESCENDING
  // without re-establishing STANDING readiness, so 0 reps are counted
  assert(res.reps === 0, 'Reversal mid-ascent without full reset is aborted safely');
}

// Test 8: Reset functionality
{
  const counter = new SquatRepCounter();
  counter.update(SquatStage.STANDING);
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.BOTTOM);
  counter.update(SquatStage.ASCENDING);
  counter.update(SquatStage.STANDING);
  assert(counter.reps === 1, '1 rep counted before reset');

  counter.reset();
  assert(counter.reps === 0, 'counter.reset() resets reps to 0');
  assert(!counter.isCounting, 'counter.reset() resets isCounting to false');
  assert(!counter.isReady, 'counter.reset() clears readiness until next confirmed STANDING');

  // Needs STANDING before a new rep can begin
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.BOTTOM);
  counter.update(SquatStage.ASCENDING);
  counter.update(SquatStage.STANDING);
  assert(counter.reps === 0, 'Post-reset rep requires starting from STANDING');

  counter.update(SquatStage.STANDING);
  counter.update(SquatStage.DESCENDING);
  counter.update(SquatStage.BOTTOM);
  counter.update(SquatStage.ASCENDING);
  counter.update(SquatStage.STANDING);
  assert(counter.reps === 1, 'Clean rep after reset and STANDING increments to 1');
}

// Test 9: Starting in non-standing state
{
  const counter = new SquatRepCounter();
  // App opens while user is already squatting at the bottom
  counter.update(SquatStage.BOTTOM);
  counter.update(SquatStage.ASCENDING);
  const res = counter.update(SquatStage.STANDING);
  assert(res.reps === 0, 'Rep starting at BOTTOM does not count');
}

console.log('\n=== TEST SUITE 2: SquatStageDetector Logic & Timing ===');

// Test 10: selectReliablePair side combination
{
  const [kneeBoth, hipBoth, srcBoth] = SquatStageDetector.selectReliablePair(160, 162, 150, 152);
  assertClose(kneeBoth!, 161.0, 1e-4, 'Averages knee angles when both sides reliable');
  assertClose(hipBoth!, 151.0, 1e-4, 'Averages hip angles when both sides reliable');
  assert(srcBoth === 'both', 'Source marked "both"');

  const [kneeL, hipL, srcL] = SquatStageDetector.selectReliablePair(160, null, 150, null);
  assertClose(kneeL!, 160.0, 1e-4, 'Uses left knee when only left side reliable');
  assert(srcL === 'left', 'Source marked "left"');

  const [kneeNone, hipNone, srcNone] = SquatStageDetector.selectReliablePair(160, null, null, 150);
  assert(kneeNone === null && hipNone === null, 'Mismatched sides return null');
  assert(srcNone === 'none', 'Source marked "none"');
}

// Test 11: Debounce timing (minStateDurationSec)
{
  const detector = new SquatStageDetector({ minStateDurationSec: 0.1 });
  // Initial frame at t=0.0 sets pending STANDING
  detector.update(170, 170, 165, 165, 0.0);
  assert(detector.stage === SquatStage.UNKNOWN, 'Initial frame is pending, stage remains UNKNOWN');

  // Second frame at t=0.10 confirms STANDING transition
  detector.update(170, 170, 165, 165, 0.10);
  assert(detector.stage === SquatStage.STANDING, 'Confirmed STANDING after minStateDurationSec');

  // Transient glitch below threshold for 0.04s at t=0.15 (less than 0.10s)
  detector.update(140, 140, 135, 135, 0.15);
  assert(detector.stage === SquatStage.STANDING, 'Glitch under 0.10s does not switch stage');

  // Still under 0.10s at t=0.20 (0.20 - 0.15 = 0.05 < 0.10)
  detector.update(140, 140, 135, 135, 0.20);
  assert(detector.stage === SquatStage.STANDING, 'Stage remains STANDING while debouncing');

  // Holds below threshold past 0.10s at t=0.26 (0.26 - 0.15 = 0.11 >= 0.10)
  detector.update(140, 140, 135, 135, 0.26);
  assert(detector.stage === SquatStage.DESCENDING, 'Holding past 0.10s confirms DESCENDING transition');
}

// Test 12: Tracking loss in detector
{
  const detector = new SquatStageDetector({ minStateDurationSec: 0.1 });
  detector.update(170, 170, 165, 165, 0.0);
  detector.update(170, 170, 165, 165, 0.10);
  assert(detector.stage === SquatStage.STANDING, 'Starts STANDING');

  // Camera loses tracking
  const lossRes = detector.update(null, null, null, null, 0.15);
  assert(lossRes.stage === SquatStage.UNKNOWN, 'Missing landmarks immediately yield UNKNOWN');
  assert(lossRes.kneeAngle === null, 'kneeAngle is null');
  assert(lossRes.kneeVelocity === 0.0, 'kneeVelocity resets to 0');
  assert(detector.stage === SquatStage.UNKNOWN, 'detector internal stage is UNKNOWN');
}

console.log(`\n========================================`);
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log(`========================================`);

if (failed > 0) {
  process.exit(1);
}
