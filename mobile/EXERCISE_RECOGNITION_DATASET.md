# Automatic Exercise Recognition Dataset Collection Infrastructure (STEP 6.2.1)

This document describes the opt-in research dataset collection, quality evaluation, feature preprocessing, export, and Python ingestion infrastructure built to support a future temporal ML exercise classifier. **No classifier is trained or deployed in this milestone.**

---

## 1. Architecture & Label Taxonomy
- **Schema Version**: `1.0.0` (`mobile/src/types/dataset.ts`).
- **Four Initial Operator Labels**: `squat`, `bicep_curl`, `push_up`, `unknown` (standing, sitting, walking, ordinary arm movement, transitions, or unsupported exercises).
- **Tracking Status Separation**: Each frame records `trackingStatus` (`TRACKING`, `NO_POSE`, `TRACKING_LOST`, `STALE`) independently of `label`. Absence of a detected person is never treated as proof of an `unknown` exercise.
- **Ground-Truth Integrity**: Labels must be selected manually by the collection operator — never auto-inferred from the heuristic exercise tracker.
- **Missing-Value Policy**: Missing landmarks and joint angles are preserved explicitly as JSON `null` (empty CSV cells) and never zero-filled.

---

## 2. Sampling, Quality Checks & Non-Destructive Preprocessing
- **Recorder** (`mobile/src/dataset/poseSequenceRecorder.ts`): Targets ~15 Hz sampling (`maxDurationSec = 30s`, bounded frame buffer), preserves actual monotonic timestamps, rejects duplicate/out-of-order timestamps, sanitizes non-finite values to `null`, invalidates on camera change, and cancels on app backgrounding or consent withdrawal.
- **Quality Evaluator** (`mobile/src/dataset/datasetQuality.ts`): Reports frame count, duration, effective sample rate, max gap, pose/landmark visibility coverage, and interruptions. Distinguishes structurally corrupted recordings from usable real-world recordings containing tracking difficulties.
- **Feature Preprocessing** (`mobile/src/dataset/featurePreprocessing.ts`): Non-destructive body-relative centering (hip midpoint anchor, shoulder midpoint fallback), isotropic scale normalization (torso length / shoulder width applied identically to X and Y), explicit binary missing-value masks (`33` landmarks + `6` joint angles), and timestamp-based angular velocities.

---

## 3. Consent, Privacy & Local Storage
- **Opt-In & Disabled by Default**: Requires explicit adult participant confirmation and opt-in consent before recording; blocked during active managed workouts.
- **Pseudonymous Only**: Uses operator codes (`P001`, `S001`); collects zero raw video, images, audio, GPS, or device identifiers; never uploads automatically.
- **Storage Architecture** (`mobile/src/dataset/datasetRepository.ts`): Stores only the compact manifest (`fitnessVision.datasetManifest.v1`) in `KeyValueStorage` while routing full recording files (`recordings/<recordingId>.json`) through `DatasetFileStore` (never storing unlimited landmark sequences in AsyncStorage). Currently defaults to `InMemoryDatasetFileStore` (`isDurableFileStore: false`); install `expo-file-system` (`npx expo install expo-file-system`) and register via `registerPersistentDatasetFileStore()` when durable on-device file persistence is approved.
- **Export** (`mobile/src/dataset/datasetExport.ts`): Explicit user action producing `manifest.json`, `data_dictionary.json`, `recordings/*.json`, and flattened CSV with sensitivity warning.

---

## 4. Python Dataset Utilities & Real-World Collection Protocol
Located under `doc/exercise_recognition/` (standard-library Python only):
- `validate_dataset.py` — Schema & timestamp monotonicity validation.
- `inspect_dataset.py` — Label/participant distributions & missing-landmark statistics.
- `split_dataset.py` — Deterministic subject-separated `train`/`val`/`test` split planner (keeps all recordings per `participantId` in one partition, excludes synthetic/corrupted recordings by default, and reports insufficient participants `< 3`).
- `tests/test_dataset_utilities.py` — Automated verification tests.

### Planned Real-World Collection Protocol (Deferred)
- Recruit multiple consenting adult participants across separate sessions, camera angles (`SIDE`, `THREE_QUARTER`, `FRONT`), movement speeds, clothing/backgrounds, natural tracking interruptions, and representative `unknown` movements.
- Conduct independent annotation review before training; evaluate strictly on held-out participants without assuming any fixed sample count guarantees accuracy.
