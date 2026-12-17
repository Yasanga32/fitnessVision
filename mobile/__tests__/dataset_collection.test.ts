/**
 * Deterministic Automated Test Suite for STEP 6.2.1:
 * Automatic Exercise Recognition Dataset Collection Infrastructure.
 */

import {
  DATASET_MANIFEST_STORAGE_KEY,
  DATASET_SCHEMA_VERSION,
  DatasetFrameTrackingStatus,
  DatasetRecordingStatus,
  ExerciseRecognitionLabel,
} from '../src/types/dataset.ts';
import {
  DatasetRepository,
  InMemoryDatasetFileStore,
  PoseSequenceRecorder,
  buildDatasetExportBundle,
  createSyntheticDatasetFixtures,
  evaluateDatasetQuality,
  preprocessDatasetSequence,
  validateDatasetSequenceSchema,
  type DatasetFileStore,
} from '../src/dataset/index.ts';
import { AnatomicalSide } from '../src/types/exercise.ts';
import type { Landmark } from '../src/types/pose.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import { WORKOUT_HISTORY_STORAGE_KEY } from '../src/workouts/workoutRepository.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual === expected) {
    passed += 1;
  } else {
    failed += 1;
    console.error(
      `FAIL: ${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`,
    );
  }
}

function makeLandmarks(injectNaN = false): Landmark[] {
  const lms: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    let x = 0.5 + (i % 2 === 0 ? 0.05 : -0.05);
    let y = 0.2 + (i / 33) * 0.6;
    if (i === 11 || i === 12) y = 0.3;
    if (i === 23 || i === 24) y = 0.55;
    if (injectNaN && i === 13) x = Number.NaN;
    lms.push({ x, y, z: 0, visibility: 0.95, presence: 0.95 });
  }
  return lms;
}

const VALID_CONSENT = {
  consented: true,
  isAdultConfirmed: true,
  consentedAtIso: '2026-01-01T00:00:00.000Z',
  consentVersion: '1.0',
};

// ---------------------------------------------------------------------------
// 1. Consent, Label Validation, Sampling, Timestamps, Duration & Lifecycle
// ---------------------------------------------------------------------------

function testRecorderLifecycleAndSafety(): void {
  console.log('\n--- 1. Recorder Consent, Lifecycle, Sampling & Safety ---');
  let now = 1_700_000_000_000;
  const recorder = new PoseSequenceRecorder({ clock: () => now });

  // Rejects start without adult consent
  const noConsent = recorder.startRecording({
    participantId: 'P001',
    sessionId: 'S001',
    label: ExerciseRecognitionLabel.SQUAT,
    annotatedCameraView: CameraView.SIDE,
    cameraPosition: 'front',
    isMirrored: true,
    consent: { consented: false, isAdultConfirmed: false, consentedAtIso: null, consentVersion: '1.0' },
  });
  assert(!noConsent.ok, 'Recording rejected without explicit consent');

  // Rejects invalid label
  const badLabel = recorder.startRecording({
    participantId: 'P001',
    sessionId: 'S001',
    label: 'jumping_jack' as any,
    annotatedCameraView: CameraView.SIDE,
    cameraPosition: 'front',
    isMirrored: true,
    consent: VALID_CONSENT,
  });
  assert(!badLabel.ok, 'Unsupported exercise label rejected');

  // Valid start at 15 Hz, max 5s
  const started = recorder.startRecording({
    participantId: 'P001',
    sessionId: 'S001',
    label: ExerciseRecognitionLabel.SQUAT,
    annotatedCameraView: CameraView.SIDE,
    cameraPosition: 'front',
    isMirrored: true,
    targetSampleRateHz: 15,
    maxDurationSec: 5,
    consent: VALID_CONSENT,
  });
  assert(started.ok, 'Recording started with valid consent and label');
  assertEqual(recorder.getStatus(), DatasetRecordingStatus.RECORDING, 'Status is RECORDING');

  // Frame 0 at t=1000ms
  recorder.appendFrame({
    timestampMs: 1000,
    landmarks: makeLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: true,
    isStale: false,
  });
  assertEqual(recorder.getFrameCount(), 1, 'Frame 0 accepted');

  // Duplicate timestamp rejected
  const dupTs = recorder.appendFrame({
    timestampMs: 1000,
    landmarks: makeLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: true,
    isStale: false,
  });
  assert(!dupTs.ok, 'Duplicate timestamp rejected');

  // Out-of-order timestamp rejected
  const backwardTs = recorder.appendFrame({
    timestampMs: 900,
    landmarks: makeLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: true,
    isStale: false,
  });
  assert(!backwardTs.ok, 'Out-of-order timestamp rejected');

  // Over-sampled frame (only +10ms < 66ms for 15Hz) skipped without error
  recorder.appendFrame({
    timestampMs: 1010,
    landmarks: makeLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: true,
    isStale: false,
  });
  assertEqual(recorder.getFrameCount(), 1, 'Over-sampled frame skipped cleanly');

  // Missing pose recorded explicitly as NO_POSE (not zero-filled)
  recorder.appendFrame({
    timestampMs: 1100,
    landmarks: null,
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: false,
    isStale: false,
  });
  assertEqual(recorder.getFrameCount(), 2, 'NO_POSE frame recorded');

  // Non-finite landmark coordinate sanitized to null (not zero-filled!)
  recorder.appendFrame({
    timestampMs: 1200,
    landmarks: makeLandmarks(true),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: true,
    isStale: false,
  });
  assertEqual(recorder.getDiagnostics().detectedNonFiniteCount, 1, 'Non-finite coordinate detected');

  // Exceeding max duration (5000ms) auto-stops recording into REVIEW
  const autoStop = recorder.appendFrame({
    timestampMs: 7000,
    landmarks: makeLandmarks(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [],
    isPersonDetected: true,
    isStale: false,
  });
  assertEqual(autoStop.autoStopped, true, 'Auto-stopped at maxDurationSec');
  assertEqual(recorder.getStatus(), DatasetRecordingStatus.REVIEW, 'Moved to REVIEW');
  const seq = recorder.getReviewSequence()!;
  assertEqual(seq.frames[1].trackingStatus, DatasetFrameTrackingStatus.NO_POSE, 'NO_POSE preserved');
  assertEqual(seq.frames[1].landmarks, null, 'Missing landmarks kept null');
  assertEqual(seq.frames[2].landmarks![13].x, null, 'NaN coordinate sanitized to null (not 0)');

  // Camera switch invalidates active recording
  recorder.reset();
  recorder.startRecording({
    participantId: 'P001',
    sessionId: 'S002',
    label: ExerciseRecognitionLabel.PUSH_UP,
    selectedSide: AnatomicalSide.LEFT,
    annotatedCameraView: CameraView.SIDE,
    cameraPosition: 'front',
    isMirrored: true,
    consent: VALID_CONSENT,
  });
  recorder.handleCameraChange();
  assertEqual(recorder.getStatus(), DatasetRecordingStatus.INVALIDATED, 'Camera switch invalidates recording');

  // App backgrounding cancels active recording
  recorder.reset();
  recorder.startRecording({
    participantId: 'P001',
    sessionId: 'S003',
    label: ExerciseRecognitionLabel.BICEP_CURL,
    selectedSide: AnatomicalSide.RIGHT,
    annotatedCameraView: CameraView.SIDE,
    cameraPosition: 'back',
    isMirrored: false,
    consent: VALID_CONSENT,
  });
  recorder.handleAppBackground();
  assertEqual(recorder.getStatus(), DatasetRecordingStatus.CANCELLED, 'App backgrounding cancels active recording');
}

// ---------------------------------------------------------------------------
// 2. Quality Evaluation, Feature Preprocessing & Synthetic Fixtures
// ---------------------------------------------------------------------------

function testQualityPreprocessingAndFixtures(): void {
  console.log('\n--- 2. Quality Evaluation, Feature Preprocessing & Fixtures ---');
  const fixtures = createSyntheticDatasetFixtures();

  // All synthetic fixtures explicitly marked isSynthetic = true
  for (const [name, seq] of Object.entries(fixtures)) {
    assertEqual(seq.isSynthetic, true, `Fixture '${name}' explicitly marked isSynthetic=true`);
    assert(validateDatasetSequenceSchema(seq).valid, `Fixture '${name}' satisfies schema v1.0.0`);
  }

  // Tracking loss fixture is usable with warnings (NOT marked corrupted)
  const lossQuality = evaluateDatasetQuality(fixtures.trackingLoss.frames, CameraView.SIDE);
  assertEqual(lossQuality.isCorrupted, false, 'Tracking loss fixture is NOT corrupted');
  assertEqual(lossQuality.isUsableForResearch, true, 'Tracking loss fixture remains usable for research');
  assert(lossQuality.trackingInterruptionCount >= 1, 'Tracking interruption counted');

  // Corrupt timestamp fixture IS marked corrupted
  const corruptQuality = evaluateDatasetQuality(fixtures.corruptTimestamps.frames, CameraView.SIDE);
  assertEqual(corruptQuality.isCorrupted, true, 'Corrupt timestamps marked corrupted');
  assertEqual(corruptQuality.isUsableForResearch, false, 'Corrupt timestamps marked unusable');

  // Feature preprocessing: isotropic scaling, missing masks, non-destructive
  const origFirstX = fixtures.squat.frames[0].landmarks![11].x;
  const prep = preprocessDatasetSequence(fixtures.squat);
  assertEqual(
    fixtures.squat.frames[0].landmarks![11].x,
    origFirstX,
    'Preprocessing does NOT mutate original landmark coordinates',
  );
  assertEqual(prep.frames[0].scaleValid, true, 'Valid squat frame produces valid isotropic scale');
  assertEqual(prep.frames[0].landmarkMask.length, 33, '33 landmark mask entries');
  assertEqual(prep.frames[0].jointAngleMask.length, 6, '6 joint angle mask entries');
  assertEqual(prep.frames[0].anchorSource, 'hip_midpoint', 'Hip midpoint anchor used');
  assertEqual(prep.frames[0].scaleSource, 'torso_length', 'Torso length isotropic scale used');

  // Missing-landmark fixture: masks missing hips explicitly as 0 and falls back to shoulder_midpoint
  const prepMissing = preprocessDatasetSequence(fixtures.missingLandmarks);
  assertEqual(prepMissing.frames[1].anchorSource, 'shoulder_midpoint', 'Falls back to shoulder midpoint when hips missing');
  assertEqual(prepMissing.frames[1].landmarkMask[23], 0, 'Missing left hip masked as 0');
}

// ---------------------------------------------------------------------------
// 3. Repository, Export, Corruption, Failure & Workout Isolation
// ---------------------------------------------------------------------------

async function testRepositoryExportAndIsolation(): Promise<void> {
  console.log('\n--- 3. Dataset Repository, Export & Workout Isolation ---');
  const kv = new InMemoryKeyValueStorage();
  await kv.setItem(WORKOUT_HISTORY_STORAGE_KEY, '{"workoutHistoryIntact":true}');
  const fileStore = new InMemoryDatasetFileStore();
  const repo = new DatasetRepository({ manifestStorage: kv, fileStore });

  assertEqual(repo.getStorageInfo().isDurableFileStore, false, 'In-memory file store accurately reports non-durable');

  const fixtures = createSyntheticDatasetFixtures();
  const save1 = await repo.saveRecording(fixtures.squat);
  assert(save1.ok && !save1.alreadyExists, 'Saved synthetic squat recording');

  // Duplicate recordingId handled idempotently
  const dupSave = await repo.saveRecording(fixtures.squat);
  assert(dupSave.ok && dupSave.alreadyExists === true, 'Duplicate recordingId prevented');

  // Save second recording & reload
  await repo.saveRecording(fixtures.bicepCurl);
  const manifestRes = await repo.loadManifest();
  assertEqual(manifestRes.manifest.totalRecordings, 2, 'Manifest tracks 2 recordings');

  const loadedSeq = await repo.loadRecording(fixtures.squat.recordingId);
  assert(loadedSeq.ok && loadedSeq.sequence?.recordingId === fixtures.squat.recordingId, 'Reloaded recording matches');

  // Export bundle consistency
  const bundle = buildDatasetExportBundle(manifestRes.manifest, [
    fixtures.squat,
    fixtures.bicepCurl,
  ]);
  assert(bundle.manifestJson.includes(DATASET_SCHEMA_VERSION), 'Export manifest includes schema version');
  assert(bundle.dataDictionaryJson.includes('top_left'), 'Data dictionary documents coordinate conventions');
  assert(
    Object.keys(bundle.recordingFiles).length === 2,
    'Export bundle includes both recording files',
  );
  assert(bundle.flattenedCsv.includes('synth_rec_squat_1'), 'Flattened CSV includes recording ID');

  // Delete single recording & delete all without touching workout history
  await repo.deleteRecording(fixtures.squat.recordingId);
  const afterOneDel = await repo.loadManifest();
  assertEqual(afterOneDel.manifest.totalRecordings, 1, '1 recording remains after single delete');

  await repo.deleteAllDatasetRecordings();
  const afterAllDel = await repo.loadManifest();
  assertEqual(afterAllDel.manifest.totalRecordings, 0, '0 recordings remain after deleteAll');
  assertEqual(
    await kv.getItem(WORKOUT_HISTORY_STORAGE_KEY),
    '{"workoutHistoryIntact":true}',
    'Ordinary workout history completely untouched by dataset deletion',
  );

  // Corrupt manifest & storage failure handling
  await kv.setItem(DATASET_MANIFEST_STORAGE_KEY, '{corrupt');
  const corruptManifest = await repo.loadManifest();
  assert(!corruptManifest.ok && corruptManifest.corruptDataDetected === true, 'Corrupt manifest handled safely');

  const failingFileStore: DatasetFileStore = {
    backendName: 'failing',
    isPersistent: false,
    writeFile: async () => {
      throw new Error('Disk full');
    },
    readFile: async () => {
      throw new Error('Read error');
    },
    deleteFile: async () => {
      throw new Error('Delete error');
    },
  };
  const failRepo = new DatasetRepository({
    manifestStorage: new InMemoryKeyValueStorage(),
    fileStore: failingFileStore,
  });
  const failWrite = await failRepo.saveRecording(fixtures.pushUp);
  assert(!failWrite.ok && Boolean(failWrite.error), 'File store write failure returns structured error');
}

async function main(): Promise<void> {
  console.log('====================================================');
  console.log('STEP 6.2.1 — Dataset Collection Infrastructure Tests');
  console.log('====================================================');

  testRecorderLifecycleAndSafety();
  testQualityPreprocessingAndFixtures();
  await testRepositoryExportAndIsolation();

  console.log('\n====================================================');
  console.log(`Dataset Collection Tests Summary: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
