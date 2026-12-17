/**
 * Cross-Platform Python/TypeScript Feature Preprocessing Parity Test (STEP 6.2.2, Task 15).
 *
 * Compares TypeScript `preprocessDatasetSequence` directly against Python
 * `doc/exercise_recognition/feature_preprocessing.py::preprocess_dataset_sequence`
 * on portrait (720x1280), landscape (1280x720), negative-Z, and missing-landmark
 * fixtures within strict numeric tolerance (<= 1e-6).
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { preprocessDatasetSequence } from '../src/dataset/featurePreprocessing.ts';
import {
  DATASET_SCHEMA_VERSION,
  DatasetFrameTrackingStatus,
  ExerciseRecognitionLabel,
  type DatasetSequence,
} from '../src/types/dataset.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_DIR = path.resolve(__dirname, '../../doc/exercise_recognition');

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string): void {
  if (cond) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL: ${msg}`);
  }
}

function assertClose(a: number | null, b: number | null, tol: number, msg: string): void {
  if (a === null && b === null) {
    passed += 1;
    return;
  }
  if (a !== null && b !== null && Math.abs(a - b) <= tol) {
    passed += 1;
    return;
  }
  failed += 1;
  console.error(`FAIL: ${msg} (TS=${String(a)}, Py=${String(b)}, tol=${tol})`);
}

function buildParityFixture(width: number, height: number, dropHipsOnFrame1: boolean): DatasetSequence {
  const makeLms = (dy: number, dropHips: boolean) =>
    Array.from({ length: 33 }, (_, idx) => {
      let x: number | null = 300 / width;
      let y: number | null = (400 + dy) / height;
      let z: number | null = -0.12;
      let vis: number | null = 0.95;

      if (idx === 11) { x = 260 / width; y = (200 + dy) / height; z = -0.10; }
      else if (idx === 12) { x = 340 / width; y = (200 + dy) / height; z = -0.09; }
      else if (idx === 15) { x = 410 / width; y = (230 + dy) / height; z = -0.25; }
      else if (idx === 23) {
        x = dropHips ? null : 270 / width;
        y = dropHips ? null : (400 + dy) / height;
        vis = dropHips ? 0.1 : 0.95;
      } else if (idx === 24) {
        x = dropHips ? null : 330 / width;
        y = dropHips ? null : (400 + dy) / height;
        vis = dropHips ? 0.1 : 0.95;
      }
      return { index: idx, x, y, z, visibility: vis, presence: 0.95 };
    });

  return {
    schemaVersion: DATASET_SCHEMA_VERSION,
    recordingId: `parity_${width}x${height}`,
    participantId: 'SYNTH_PARITY',
    sessionId: 'SYNTH_S_PARITY',
    label: ExerciseRecognitionLabel.SQUAT,
    unknownSubtype: null,
    exerciseVariant: 'bodyweight_squat',
    selectedSide: null,
    annotatedCameraView: CameraView.SIDE,
    coordinateConvention: {
      origin: 'top_left',
      xDirection: 'right',
      yDirection: 'down',
      normalizedRange: '0_to_1',
      isMirrored: true,
      cameraPosition: 'front',
    },
    targetSampleRateHz: 15,
    maxDurationSec: 30,
    recordedAtIso: '2026-01-01T00:00:00.000Z',
    isSynthetic: true,
    conditionTags: ['parity_fixture'],
    frames: [
      {
        frameIndex: 0,
        timestampMs: 0,
        frameWidth: width,
        frameHeight: height,
        trackingStatus: DatasetFrameTrackingStatus.TRACKING,
        landmarks: makeLms(0, false),
        jointAngles: [
          { key: 'L-Elb', rawAngleDeg: 150, smoothedAngleDeg: 150, isReliable: true },
          { key: 'R-Elb', rawAngleDeg: 152, smoothedAngleDeg: 152, isReliable: true },
          { key: 'L-Hip', rawAngleDeg: 170, smoothedAngleDeg: 170, isReliable: true },
          { key: 'R-Hip', rawAngleDeg: 170, smoothedAngleDeg: 170, isReliable: true },
          { key: 'L-Knee', rawAngleDeg: 175, smoothedAngleDeg: 175, isReliable: true },
          { key: 'R-Knee', rawAngleDeg: 175, smoothedAngleDeg: 175, isReliable: false },
        ],
      },
      {
        frameIndex: 1,
        timestampMs: 100,
        frameWidth: width,
        frameHeight: height,
        trackingStatus: DatasetFrameTrackingStatus.TRACKING,
        landmarks: makeLms(20, dropHipsOnFrame1),
        jointAngles: [
          { key: 'L-Elb', rawAngleDeg: 140, smoothedAngleDeg: 140, isReliable: true },
          { key: 'R-Elb', rawAngleDeg: 142, smoothedAngleDeg: 142, isReliable: true },
          { key: 'L-Hip', rawAngleDeg: 150, smoothedAngleDeg: 150, isReliable: true },
          { key: 'R-Hip', rawAngleDeg: 150, smoothedAngleDeg: 150, isReliable: true },
          { key: 'L-Knee', rawAngleDeg: 145, smoothedAngleDeg: 145, isReliable: true },
          { key: 'R-Knee', rawAngleDeg: 145, smoothedAngleDeg: 145, isReliable: true },
        ],
      },
    ],
    qualityReport: {
      totalFrames: 2,
      durationMs: 100,
      effectiveSampleRateHz: 10,
      missingFrameIntervalCount: 0,
      maxGapMs: 100,
      poseDetectionCoverage: 1,
      landmarkVisibilityCoverage: 1,
      missingMeasurementFrames: 0,
      invalidTimestampCount: 0,
      nonFiniteCoordinateCount: 0,
      trackingInterruptionCount: 0,
      annotatedCameraView: CameraView.SIDE,
      isContinuous: true,
      isCorrupted: false,
      isUsableForResearch: true,
      warnings: [],
    },
  };
}

function runPythonPreprocessing(sequence: DatasetSequence): any {
  const pyCode = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(PYTHON_DIR)})`,
    'from feature_preprocessing import preprocess_dataset_sequence',
    'seq = json.loads(sys.stdin.read())',
    'out = preprocess_dataset_sequence(seq)',
    'print(json.dumps(out))',
  ].join('\n');

  const stdout = execFileSync('python', ['-B', '-c', pyCode], {
    input: JSON.stringify(sequence),
    encoding: 'utf8',
  });
  return JSON.parse(stdout);
}

function verifyScenario(name: string, seq: DatasetSequence): void {
  const tsOut = preprocessDatasetSequence(seq);
  const pyOut = runPythonPreprocessing(seq);

  assert(tsOut.frames.length === pyOut.frames.length, `${name}: frame count matches`);
  for (let i = 0; i < tsOut.frames.length; i++) {
    const tf = tsOut.frames[i];
    const pf = pyOut.frames[i];
    assert(tf.coordinateSpaceUsed === pf.coordinateSpaceUsed, `${name}[${i}]: coordinateSpaceUsed matches`);
    assert(tf.anchorSource === pf.anchorSource, `${name}[${i}]: anchorSource matches`);
    assert(tf.scaleSource === pf.scaleSource, `${name}[${i}]: scaleSource matches`);
    assertClose(tf.scaleValue, pf.scaleValue, 1e-6, `${name}[${i}]: scaleValue matches`);

    for (let lmIdx = 0; lmIdx < 33; lmIdx++) {
      assert(tf.landmarkMask[lmIdx] === pf.landmarkMask[lmIdx], `${name}[${i}].mask[${lmIdx}] matches`);
      assertClose(tf.normalizedLandmarks[lmIdx].x, pf.normalizedLandmarks[lmIdx].x, 1e-6, `${name}[${i}].lm[${lmIdx}].x`);
      assertClose(tf.normalizedLandmarks[lmIdx].y, pf.normalizedLandmarks[lmIdx].y, 1e-6, `${name}[${i}].lm[${lmIdx}].y`);
      assertClose(tf.normalizedLandmarks[lmIdx].z, pf.normalizedLandmarks[lmIdx].z, 1e-6, `${name}[${i}].lm[${lmIdx}].z`);
    }

    for (let j = 0; j < 6; j++) {
      assert(tf.jointAngleMask[j] === pf.jointAngleMask[j], `${name}[${i}].angMask[${j}]`);
      assertClose(tf.jointAnglesDeg[j], pf.jointAnglesDeg[j], 1e-6, `${name}[${i}].ang[${j}]`);
      assertClose(tf.jointAngularVelocityDegPerSec[j], pf.jointAngularVelocityDegPerSec[j], 1e-6, `${name}[${i}].vel[${j}]`);
    }
  }
}

console.log('====================================================');
console.log('STEP 6.2.2 — Python vs TypeScript Feature Parity');
console.log('====================================================');

verifyScenario('portrait_720x1280', buildParityFixture(720, 1280, true));
verifyScenario('landscape_1280x720', buildParityFixture(1280, 720, false));

console.log('\n====================================================');
console.log(`Feature Preprocessing Parity Summary: ${passed} passed, ${failed} failed`);
console.log('====================================================');
if (failed > 0) {
  process.exit(1);
}
