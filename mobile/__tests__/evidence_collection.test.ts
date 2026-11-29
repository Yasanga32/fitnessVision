/**
 * Automated Tests for Physical-Device Evidence Collection & Evaluation (STEP 5.3).
 *
 * Validates:
 * 1. Opt-in TorsoObservationRecorder lifecycle (start, record, stop, count, clear).
 * 2. CSV and JSON export formatting, column alignment, and escaping.
 * 3. CSV and JSON re-parsing fidelity into structured observations.
 * 4. Ground-truth reference annotation pairing with timestamp tolerance.
 * 5. Conditional metric computation: MAE/RMSE calculated ONLY when reference measurements exist.
 */

import {
  TorsoObservationRecorder,
  exportObservationsAsCSV,
  exportObservationsAsJSON,
  computeValidationSummary,
} from '../src/utils/torsoValidation.ts';
import type { TorsoObservation } from '../src/utils/torsoValidation.ts';
import {
  parseObservationsFromCSV,
  parseObservationsFromJSON,
  pairObservationsWithReference,
} from './evaluate_reference_measurements.ts';
import type { ReferenceAnnotation } from './evaluate_reference_measurements.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';
import type { TorsoInclinationResult } from '../src/utils/torsoInclination.ts';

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

console.log('=== TEST SUITE 1: TorsoObservationRecorder Lifecycle ===');

{
  const recorder = new TorsoObservationRecorder();
  assert(!recorder.isRecording(), 'Initially not recording');
  assert(recorder.getObservationCount() === 0, 'Initial observation count is 0');

  recorder.startRecording('side_view_test_01', 'SIDE');
  assert(recorder.isRecording(), 'Recording starts when requested');

  const mockTorso1: TorsoInclinationResult = {
    rawAngle: 2.5,
    smoothedAngle: 2.5,
    cameraView: CameraView.SIDE,
    isReliable: true,
    reasons: [],
    source: 'both',
    shoulderPx: [360, 400],
    hipPx: [360, 720],
    ratio: 0.18,
    shoulderWidthPx: 58,
    torsoLengthPx: 320,
    confidences: { lShVis: 0.95, rShVis: 0.95, lHipVis: 0.95, rHipVis: 0.95, avgConfidence: 0.95 },
  };

  const obs1 = recorder.recordFrame('STANDING', mockTorso1, 'front', null, 'Standing upright');
  assert(obs1 !== null, 'Recorded first frame');
  assert(recorder.getObservationCount() === 1, 'Observation count is 1');
  assert(obs1!.cameraPosition === 'front', 'Recorded front camera position');
  assert(obs1!.measuredRawAngle === 2.5, 'Recorded raw angle 2.5°');

  const mockTorso2: TorsoInclinationResult = {
    rawAngle: 34.0,
    smoothedAngle: 32.5,
    cameraView: CameraView.SIDE,
    isReliable: true,
    reasons: [],
    source: 'both',
    shoulderPx: [460, 520],
    hipPx: [360, 720],
    ratio: 0.19,
    shoulderWidthPx: 60,
    torsoLengthPx: 316,
    confidences: { lShVis: 0.92, rShVis: 0.91, lHipVis: 0.94, rHipVis: 0.93, avgConfidence: 0.925 },
  };

  recorder.recordFrame('BOTTOM', mockTorso2, 'front', null, 'Deep squat bottom');
  assert(recorder.getObservationCount() === 2, 'Observation count is 2');

  const stopped = recorder.stopRecording();
  assert(!recorder.isRecording(), 'Recording stops cleanly');
  assert(stopped.length === 2, 'Returns all recorded observations on stop');

  // Ignored when stopped
  const ignored = recorder.recordFrame('STANDING', mockTorso1);
  assert(ignored === null, 'Does not record when stopped');
  assert(recorder.getObservationCount() === 2, 'Count remains 2 when stopped');

  recorder.clear();
  assert(recorder.getObservationCount() === 0, 'Clear resets observation list');
}

console.log('\n=== TEST SUITE 2: CSV & JSON Export Formatting and Re-Parsing ===');

{
  const mockObservations: TorsoObservation[] = [
    {
      frameId: 1,
      timestampSec: 0.033,
      cameraPosition: 'front',
      stage: 'STANDING',
      measuredRawAngle: 1.25,
      measuredSmoothedAngle: 1.25,
      referenceAngle: null,
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
      ratio: 0.175,
      notes: 'Clean baseline',
    },
    {
      frameId: 2,
      timestampSec: 0.066,
      cameraPosition: 'front',
      stage: 'DESCENDING',
      measuredRawAngle: 14.50,
      measuredSmoothedAngle: 11.20,
      referenceAngle: null,
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
      ratio: 0.180,
    },
    {
      frameId: 3,
      timestampSec: 0.099,
      cameraPosition: 'front',
      stage: 'STANDING',
      measuredRawAngle: null,
      measuredSmoothedAngle: null,
      referenceAngle: null,
      inferredView: CameraView.FRONT,
      actualView: 'FRONT',
      isReliable: false,
      reasons: ['frontal view: sagittal inclination cannot be measured in 2D'],
      ratio: 0.720,
      notes: 'Front view rejected',
    },
  ];

  // 1. CSV Export & Parsing
  const csvStr = exportObservationsAsCSV(mockObservations);
  assert(csvStr.includes('frame_id,timestamp_sec,camera_position'), 'CSV contains standard header row');
  assert(csvStr.includes('1,0.033,front,STANDING,1.25,1.25'), 'CSV formats frame 1 columns correctly');
  assert(csvStr.includes('frontal view'), 'CSV preserves rejection reasons');

  const parsedFromCSV = parseObservationsFromCSV(csvStr);
  assert(parsedFromCSV.length === 3, 'CSV re-parses exactly 3 observations');
  assert(parsedFromCSV[0].frameId === '1', 'Parsed frame 1 ID matches');
  assert(parsedFromCSV[0].measuredRawAngle === 1.25, 'Parsed frame 1 raw angle matches');
  assert(parsedFromCSV[2].isReliable === false, 'Parsed frame 3 reliability matches');
  assert(parsedFromCSV[2].inferredView === 'FRONT', 'Parsed frame 3 inferred view matches');

  // 2. JSON Export & Parsing
  const jsonStr = exportObservationsAsJSON(mockObservations, { sessionName: 'bench_01' });
  assert(jsonStr.includes('"session_name": "bench_01"'), 'JSON contains session metadata');
  assert(jsonStr.includes('"total_frames": 3'), 'JSON contains total frames metadata');

  const parsedFromJSON = parseObservationsFromJSON(jsonStr);
  assert(parsedFromJSON.length === 3, 'JSON re-parses exactly 3 observations');
  assert(parsedFromJSON[1].stage === 'DESCENDING', 'Parsed frame 2 stage matches');
  assert(parsedFromJSON[1].measuredSmoothedAngle === 11.20, 'Parsed frame 2 smoothed angle matches');
}

console.log('\n=== TEST SUITE 3: Ground-Truth Annotation Pairing & Timestamp Tolerance ===');

{
  const recordedObs: TorsoObservation[] = [
    {
      frameId: 10,
      timestampSec: 1.000,
      cameraPosition: 'front',
      stage: 'STANDING',
      measuredRawAngle: 2.0,
      measuredSmoothedAngle: 2.0,
      referenceAngle: null,
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    {
      frameId: 25,
      timestampSec: 1.500,
      cameraPosition: 'front',
      stage: 'BOTTOM',
      measuredRawAngle: 36.5,
      measuredSmoothedAngle: 36.0,
      referenceAngle: null,
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    {
      frameId: 40,
      timestampSec: 2.000,
      cameraPosition: 'front',
      stage: 'STANDING',
      measuredRawAngle: 2.2,
      measuredSmoothedAngle: 2.1,
      referenceAngle: null,
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
  ];

  // Manual video annotations at t=1.020s and t=1.515s (within 66ms tolerance)
  const manualAnnotations: ReferenceAnnotation[] = [
    { timestampSec: 1.020, referenceAngle: 0.0, notes: 'Upright standing reference' },
    { timestampSec: 1.515, referenceAngle: 35.0, notes: 'Bottom depth reference' },
  ];

  const paired = pairObservationsWithReference(recordedObs, manualAnnotations, 0.066);

  assert(paired[0].referenceAngle === 0.0, 'Frame 10 matched manual reference angle (0.0°)');
  assert(paired[0].notes === 'Upright standing reference', 'Frame 10 received reference notes');

  assert(paired[1].referenceAngle === 35.0, 'Frame 25 matched bottom reference angle (35.0°)');
  assert(paired[1].notes === 'Bottom depth reference', 'Frame 25 received bottom notes');

  assert(paired[2].referenceAngle === null, 'Frame 40 without nearby reference remains null');
}

console.log('\n=== TEST SUITE 4: Conditional Metric Computation (Requirement 8) ===');

// Requirement 8: Calculate MAE, RMSE, and error metrics ONLY when reference measurements are supplied!
{
  // Scenario A: Observations without reference measurements
  const unannotatedObs: TorsoObservation[] = [
    {
      frameId: 1,
      timestampSec: 0.1,
      cameraPosition: 'front',
      stage: 'STANDING',
      measuredRawAngle: 3.0,
      measuredSmoothedAngle: 3.0,
      referenceAngle: null, // NO ground truth supplied
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    {
      frameId: 2,
      timestampSec: 0.2,
      cameraPosition: 'front',
      stage: 'BOTTOM',
      measuredRawAngle: 35.0,
      measuredSmoothedAngle: 34.8,
      referenceAngle: null, // NO ground truth supplied
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
  ];

  const summaryA = computeValidationSummary(unannotatedObs);
  assert(summaryA.totalObservations === 2, 'Total observations reported');
  assert(summaryA.comparedObservationsCount === 0, 'Compared count is 0 when no reference supplied');
  assert(summaryA.maeDeg === null, 'MAE is NULL when no reference measurements are supplied (Requirement 8)');
  assert(summaryA.rmseDeg === null, 'RMSE is NULL when no reference measurements are supplied (Requirement 8)');
  assert(summaryA.maxErrorDeg === null, 'Max error is NULL when no reference measurements are supplied');

  // Scenario B: Observations WITH actual reference measurements supplied
  const annotatedObs: TorsoObservation[] = [
    {
      frameId: 1,
      timestampSec: 0.1,
      cameraPosition: 'front',
      stage: 'STANDING',
      measuredRawAngle: 3.0,
      measuredSmoothedAngle: 3.0,
      referenceAngle: 1.0, // error = 2.0°
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
    {
      frameId: 2,
      timestampSec: 0.2,
      cameraPosition: 'front',
      stage: 'BOTTOM',
      measuredRawAngle: 35.0,
      measuredSmoothedAngle: 35.0,
      referenceAngle: 34.0, // error = 1.0°
      inferredView: CameraView.SIDE,
      actualView: 'SIDE',
      isReliable: true,
      reasons: [],
    },
  ];

  const summaryB = computeValidationSummary(annotatedObs);
  assert(summaryB.comparedObservationsCount === 2, 'Compared count is 2 when reference is supplied');
  assert(summaryB.maeDeg !== null, 'MAE is computed when reference measurements exist');
  // Expected MAE = (2.0 + 1.0) / 2 = 1.5°
  assertClose(summaryB.maeDeg!, 1.5, 1e-4, 'MAE calculated accurately (1.5°)');
  // Expected RMSE = sqrt((2^2 + 1^2)/2) = sqrt(2.5) = 1.581°
  assertClose(summaryB.rmseDeg!, Math.sqrt(2.5), 1e-3, 'RMSE calculated accurately (~1.581°)');
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
