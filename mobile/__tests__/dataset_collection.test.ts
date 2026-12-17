/**
 * Deterministic Automated Test Suite for STEP 6.2.1:
 * Automatic Exercise Recognition Dataset Collection Infrastructure.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DATASET_MANIFEST_STORAGE_KEY,
  DATASET_SCHEMA_VERSION,
  DatasetFrameTrackingStatus,
  DatasetRecordingStatus,
  ExerciseRecognitionLabel,
} from '../src/types/dataset.ts';
import {
  DATASET_SELF_CONTAINED_FORMAT,
  DatasetRepository,
  InMemoryDatasetFileStore,
  PoseSequenceRecorder,
  assertSafeDatasetRelativePath,
  buildDatasetExportBundle,
  buildDatasetReadinessOverview,
  buildSelfContainedDatasetExport,
  createExpoDatasetFileStore,
  createSyntheticDatasetFixtures,
  evaluateDatasetQuality,
  preprocessDatasetSequence,
  registerPersistentDatasetFileStore,
  resolveResearchModeStatus,
  validateDatasetSequenceSchema,
  type DatasetFileShareProvider,
  type DatasetFileStore,
  type ExpoFileSystemLike,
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

// ---------------------------------------------------------------------------
// 4. Durable Expo FileSystem Adapter, Reconciliation, Export, Aspect-Ratio & Deletion
// ---------------------------------------------------------------------------

async function testDurableExpoFileStoreAndCoordinateAudit(): Promise<void> {
  console.log('\n--- 4. Durable Expo FileSystem Adapter & Coordinate Integrity Audit ---');

  // Mock Expo FileSystem backed by a Map (simulates persistent app documentDirectory)
  const files = new Map<string, string>();
  const dirs = new Set<string>(['file:///app/docs/']);
  let failNextMove = false;

  const mockFs: ExpoFileSystemLike = {
    documentDirectory: 'file:///app/docs/',
    getInfoAsync: async (uri: string) => ({
      exists: files.has(uri) || dirs.has(uri),
      isDirectory: dirs.has(uri),
    }),
    makeDirectoryAsync: async (uri: string) => {
      dirs.add(uri);
    },
    writeAsStringAsync: async (uri: string, contents: string) => {
      files.set(uri, contents);
    },
    readAsStringAsync: async (uri: string) => {
      if (!files.has(uri)) throw new Error(`File not found: ${uri}`);
      return files.get(uri)!;
    },
    readDirectoryAsync: async (dirUri: string) => {
      const prefix = dirUri.endsWith('/') ? dirUri : `${dirUri}/`;
      const names: string[] = [];
      for (const key of files.keys()) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (!rest.includes('/')) names.push(rest);
        }
      }
      return names;
    },
    moveAsync: async ({ from, to }) => {
      if (failNextMove) {
        failNextMove = false;
        throw new Error('Simulated interrupted moveAsync');
      }
      const data = files.get(from);
      if (data === undefined) throw new Error(`Source missing: ${from}`);
      files.set(to, data);
      files.delete(from);
    },
    deleteAsync: async (uri: string) => {
      files.delete(uri);
    },
  };

  // 1. Safe path validation prevents directory traversal
  let traversalThrew = false;
  try {
    assertSafeDatasetRelativePath('../secrets.json');
  } catch {
    traversalThrew = true;
  }
  assert(traversalThrew, 'assertSafeDatasetRelativePath blocks directory traversal');

  // 2. ExpoDatasetFileStore registration & cross-repository persistence
  const expoStore = createExpoDatasetFileStore(mockFs);
  assertEqual(expoStore.backendName, 'expo-file-system', 'Backend name is expo-file-system');
  assertEqual(expoStore.isPersistent, true, 'Expo store accurately reports isPersistent=true');
  registerPersistentDatasetFileStore(expoStore);

  const manifestKv = new InMemoryKeyValueStorage();
  await manifestKv.setItem(WORKOUT_HISTORY_STORAGE_KEY, '{"workouts":1}');
  const repoA = new DatasetRepository({ manifestStorage: manifestKv, maxRecordings: 2 });
  assertEqual(repoA.getStorageInfo().isDurableFileStore, true, 'Repo A uses durable Expo file store');

  const fixtures = createSyntheticDatasetFixtures();
  // Inject a stray interrupted .tmp file to verify cleanup on listFiles
  files.set(
    'file:///app/docs/fitnessVision_dataset/recordings/interrupted.json.tmp.99',
    'partial',
  );

  // 3. Interrupted write cleans up temp file, does NOT commit manifest, and retry succeeds
  failNextMove = true;
  const failedSave = await repoA.saveRecording(fixtures.squat);
  assert(!failedSave.ok, 'Interrupted write returns ok=false');
  const manifestAfterFail = await repoA.loadManifest();
  assertEqual(manifestAfterFail.manifest.totalRecordings, 0, 'Interrupted write did not commit manifest');

  const retrySave = await repoA.saveRecording(fixtures.squat);
  assert(retrySave.ok && !retrySave.alreadyExists, 'Retry after interrupted write succeeds');

  // 4. Reload through newly constructed Repo B
  const repoB = new DatasetRepository({ manifestStorage: manifestKv, maxRecordings: 2 });
  const reloaded = await repoB.loadRecording(fixtures.squat.recordingId);
  assert(reloaded.ok && reloaded.sequence?.recordingId === fixtures.squat.recordingId, 'Repo B reloads persisted file');

  // 5. Unsafe recordingId rejected
  const unsafeSeq = { ...fixtures.pushUp, recordingId: '../escape' };
  const unsafeRes = await repoB.saveRecording(unsafeSeq);
  assert(!unsafeRes.ok, 'Unsafe recordingId rejected by repository');

  // 6. Storage limit enforced (maxRecordings = 2)
  await repoB.saveRecording(fixtures.bicepCurl);
  const overLimit = await repoB.saveRecording(fixtures.pushUp);
  assert(!overLimit.ok, 'Storage limit (maxRecordings=2) enforced');

  // 7. Startup manifest reconciliation prunes orphaned entry & cleans stray .tmp without deleting valid files
  files.delete('file:///app/docs/fitnessVision_dataset/recordings/synth_rec_curl_1.json');
  const reconciled = await repoB.reconcileStartupManifest();
  assertEqual(reconciled.orphanedRecordingIds.length, 1, 'Reconciliation detected 1 orphaned manifest entry');
  assertEqual(reconciled.orphanedRecordingIds[0], 'synth_rec_curl_1', 'Orphaned ID matches missing file');
  assertEqual(reconciled.manifest.totalRecordings, 1, 'Valid squat recording preserved in manifest');
  assert(
    !files.has('file:///app/docs/fitnessVision_dataset/recordings/interrupted.json.tmp.99'),
    'Stray .tmp file cleaned up during reconciliation',
  );

  // 8. File-based export bundle writes manifest, data dictionary, CSV, and recording JSON
  const bundle = buildDatasetExportBundle(reconciled.manifest, [fixtures.squat]);
  const exportRes = await repoB.writeExportBundle(bundle, 'exports');
  assert(exportRes.ok && exportRes.writtenFiles.length === 4, 'File-based export wrote 4 files');
  assert(
    files.has('file:///app/docs/fitnessVision_dataset/exports/manifest.json'),
    'Exported manifest.json written to filesystem',
  );

  // 9. Participant-scoped deletion removes only target participant without touching others or workout history
  await repoB.saveRecording(fixtures.pushUp); // SYNTH_P03
  const delP01 = await repoB.deleteParticipantRecordings('SYNTH_P01');
  assertEqual(delP01.ok, true, 'Participant deletion succeeded');
  assertEqual(delP01.deletedCount, 1, 'Deleted 1 recording for SYNTH_P01');
  const afterDelP01 = await repoB.loadManifest();
  assertEqual(afterDelP01.manifest.totalRecordings, 1, 'SYNTH_P03 recording preserved');
  assertEqual(afterDelP01.manifest.recordings[0].participantId, 'SYNTH_P03', 'Remaining participant is SYNTH_P03');
  assertEqual(
    await manifestKv.getItem(WORKOUT_HISTORY_STORAGE_KEY),
    '{"workouts":1}',
    'Workout history preserved after participant deletion',
  );

  // 10. Coordinate Integrity Audit: Negative Z preserved & Portrait vs Landscape aspect-ratio consistency!
  const makeAspectTestSeq = (width: number, height: number) => {
    // Physical points in pixels:
    // Hip midpoint at (300, 400), Shoulder midpoint at (300, 200) -> torso length = 200px
    // Left wrist at (400, 200) -> +100px right of anchor, -200px above anchor -> normalized (+0.5, -1.0)
    // Negative Z = -0.15 (in normalized X units -> -0.15 * width / 200)
    const lms = Array.from({ length: 33 }, (_, idx) => ({
      index: idx,
      x: 300 / width,
      y: 400 / height,
      z: -0.15,
      visibility: 0.95,
      presence: 0.95,
    }));
    lms[11] = { index: 11, x: 260 / width, y: 200 / height, z: -0.1, visibility: 0.95, presence: 0.95 };
    lms[12] = { index: 12, x: 340 / width, y: 200 / height, z: -0.1, visibility: 0.95, presence: 0.95 };
    lms[23] = { index: 23, x: 270 / width, y: 400 / height, z: -0.05, visibility: 0.95, presence: 0.95 };
    lms[24] = { index: 24, x: 330 / width, y: 400 / height, z: -0.05, visibility: 0.95, presence: 0.95 };
    lms[15] = { index: 15, x: 400 / width, y: 200 / height, z: -0.25, visibility: 0.95, presence: 0.95 };
    return {
      ...fixtures.squat,
      frames: [
        {
          frameIndex: 0,
          timestampMs: 0,
          frameWidth: width,
          frameHeight: height,
          trackingStatus: DatasetFrameTrackingStatus.TRACKING,
          landmarks: lms,
          jointAngles: [],
        },
      ],
    };
  };

  const portraitPrep = preprocessDatasetSequence(makeAspectTestSeq(720, 1280));
  const landscapePrep = preprocessDatasetSequence(makeAspectTestSeq(1280, 720));

  assertEqual(
    portraitPrep.frames[0].coordinateSpaceUsed,
    'pixel_aspect_corrected',
    'Portrait uses pixel_aspect_corrected space',
  );
  assert(
    Math.abs((portraitPrep.frames[0].normalizedLandmarks[15].x ?? 99) - 0.5) < 1e-6,
    'Portrait wrist normalized X is exactly +0.5',
  );
  assert(
    Math.abs((landscapePrep.frames[0].normalizedLandmarks[15].x ?? 99) - 0.5) < 1e-6,
    'Landscape wrist normalized X is identically +0.5',
  );
  assert(
    Math.abs((portraitPrep.frames[0].normalizedLandmarks[15].y ?? 99) - -1.0) < 1e-6,
    'Portrait wrist normalized Y is exactly -1.0',
  );
  assert(
    Math.abs((landscapePrep.frames[0].normalizedLandmarks[15].y ?? 99) - -1.0) < 1e-6,
    'Landscape wrist normalized Y is identically -1.0',
  );
  assert(
    (portraitPrep.frames[0].normalizedLandmarks[15].z ?? 0) < 0,
    'Negative relative Z coordinate preserved (not clipped)',
  );

  // Clean up global file store registration
  registerPersistentDatasetFileStore(null);
}

// ---------------------------------------------------------------------------
// 5. Scoped Export, Python Round-Trip, Share Mocks, Coverage & Research Mode
// ---------------------------------------------------------------------------

async function testScopedExportPythonRoundTripCoverageAndGate(): Promise<void> {
  console.log('\n--- 5. Scoped Export, Python Round-Trip, Share Mocks & Research Gate ---');
  const fixtures = createSyntheticDatasetFixtures();
  const kv = new InMemoryKeyValueStorage();
  const fileStore = new InMemoryDatasetFileStore();
  const repo = new DatasetRepository({ manifestStorage: kv, fileStore });

  await repo.saveRecording(fixtures.squat); // SYNTH_P01
  await repo.saveRecording(fixtures.bicepCurl); // SYNTH_P02
  await repo.saveRecording(fixtures.pushUp); // SYNTH_P03

  const manifest = (await repo.loadManifest()).manifest;
  const allSeqs = [fixtures.squat, fixtures.bicepCurl, fixtures.pushUp];

  // 1. Single recording export
  const singleExp = buildSelfContainedDatasetExport(manifest, allSeqs, {
    kind: 'single_recording',
    recordingId: fixtures.squat.recordingId,
  });
  assertEqual(singleExp.exportFormat, DATASET_SELF_CONTAINED_FORMAT, 'Single export uses bundle v1 format');
  assertEqual(singleExp.recordings.length, 1, 'Single export contains exactly 1 recording');
  assertEqual(singleExp.manifest.totalRecordings, 1, 'Single export manifest matches count 1');

  // 2. Participant-specific export
  const partExp = buildSelfContainedDatasetExport(manifest, allSeqs, {
    kind: 'participant',
    participantId: 'SYNTH_P02',
  });
  assertEqual(partExp.recordings.length, 1, 'Participant export contains only SYNTH_P02');
  assertEqual(partExp.recordings[0].participantId, 'SYNTH_P02', 'Participant ID matches SYNTH_P02');

  // 3. Full dataset export + Python round-trip verification via validate_dataset.py
  const fullExp = buildSelfContainedDatasetExport(manifest, allSeqs, {
    kind: 'full_dataset',
  });
  assertEqual(fullExp.recordings.length, 3, 'Full export contains all 3 recordings');

  const tmpFile = path.join(os.tmpdir(), `fv_roundtrip_${Date.now()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(fullExp, null, 2), 'utf8');
  try {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const pyDir = path.resolve(__dirname, '../../doc/exercise_recognition');
    const pyScript = [
      'import json, sys',
      'from pathlib import Path',
      `sys.path.insert(0, ${JSON.stringify(pyDir)})`,
      'from dataset_loader import load_and_validate_dataset',
      `res = load_and_validate_dataset(Path(${JSON.stringify(tmpFile)}), allow_synthetic=True)`,
      'print(json.dumps({"ok": res.ok, "count": len(res.recordings), "error": res.error}))',
    ].join('\n');
    const stdout = execFileSync('python', ['-B', '-c', pyScript], { encoding: 'utf8' });
    const parsed = JSON.parse(stdout);
    assertEqual(parsed.ok, true, 'Python dataset_loader ingests self-contained JSON export cleanly');
    assertEqual(parsed.count, 3, 'Python round-trip preserves all 3 exported recordings');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }

  // 4. App-managed export cleanup when participant is deleted
  await repo.writeSelfContainedExportFile(JSON.stringify(fullExp), 'full.json', 'exports');
  const exportsBefore = await fileStore.listFiles('exports');
  assertEqual(exportsBefore.length, 1, 'Export file created under exports/');
  await repo.deleteParticipantRecordings('SYNTH_P01');
  const exportsAfter = await fileStore.listFiles('exports');
  assertEqual(exportsAfter.length, 0, 'Deleting participant purges app-managed export copies');

  // 5. Mock DatasetFileShareProvider outcomes (sheet_presented, unavailable, cancelled, error)
  const mockShare = (status: 'sheet_presented' | 'unavailable' | 'cancelled' | 'error'): DatasetFileShareProvider => ({
    providerName: 'mock-share',
    isAvailable: async () => status !== 'unavailable',
    shareFile: async () => ({
      ok: status === 'sheet_presented',
      status,
      message: `Mock ${status}`,
    }),
  });
  const okShare = await mockShare('sheet_presented').shareFile('file:///a.json');
  assert(okShare.ok && okShare.status === 'sheet_presented', 'Share provider returns sheet_presented');
  const unavailShare = await mockShare('unavailable').shareFile('file:///a.json');
  assert(!unavailShare.ok && unavailShare.status === 'unavailable', 'Unavailable sharing handled');
  const cancelShare = await mockShare('cancelled').shareFile('file:///a.json');
  assert(!cancelShare.ok && cancelShare.status === 'cancelled', 'Cancelled sharing handled');
  const errShare = await mockShare('error').shareFile('file:///a.json');
  assert(!errShare.ok && errShare.status === 'error', 'Sharing error handled');

  // 6. Collection readiness overview strictly separates real vs synthetic recordings
  const overview = buildDatasetReadinessOverview(manifest, { storageLimit: 50 });
  assertEqual(overview.syntheticRecordingsCount, 3, 'Overview counts 3 synthetic fixtures separately');
  assertEqual(overview.realRecordingsCount, 0, 'Overview never presents synthetic fixtures as real data');
  assertEqual(overview.meetsMinimumSplitParticipants, false, '0 real participants does not meet 3-participant minimum');
  assert(overview.missingCategories.includes('label:unknown'), 'Missing unknown label flagged');

  // 7. Research Mode production build isolation
  const prodDefault = resolveResearchModeStatus({ isDev: false, explicitResearchFlag: undefined });
  assertEqual(prodDefault.enabled, false, 'Research Mode disabled by default in production builds');
  const devBuild = resolveResearchModeStatus({ isDev: true, explicitResearchFlag: undefined });
  assertEqual(devBuild.enabled, true, 'Research Mode enabled in development builds');
  const authResearch = resolveResearchModeStatus({ isDev: false, explicitResearchFlag: 'true' });
  assertEqual(authResearch.enabled, true, 'Research Mode enabled when explicitly authorized');
  const forcedOff = resolveResearchModeStatus({ isDev: true, explicitResearchFlag: 'false' });
  assertEqual(forcedOff.enabled, false, 'Explicit false disables Research Mode even in dev');
}

async function main(): Promise<void> {
  console.log('====================================================');
  console.log('STEP 6.2.1 — Dataset Collection Infrastructure Tests');
  console.log('====================================================');

  testRecorderLifecycleAndSafety();
  testQualityPreprocessingAndFixtures();
  await testRepositoryExportAndIsolation();
  await testDurableExpoFileStoreAndCoordinateAudit();
  await testScopedExportPythonRoundTripCoverageAndGate();

  console.log('\n====================================================');
  console.log(`Dataset Collection Tests Summary: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
