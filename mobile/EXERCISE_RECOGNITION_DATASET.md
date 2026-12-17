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
- **Feature Preprocessing** (`mobile/src/dataset/featurePreprocessing.ts`): Non-destructive, **aspect-ratio-corrected** preprocessing:
  1. Projects normalized `(x, y, z)` to common Euclidean pixel units using frame dimensions `(W, H)`:
     - $x_{\text{px}} = x \cdot W$, $y_{\text{px}} = y \cdot H$, $z_{\text{px}} = z \cdot W$ (MediaPipe relative depth shares X scale; negative Z preserved and NOT interpreted as meters).
  2. Centers around body anchor $A$ (`hip_midpoint`, fallback `shoulder_midpoint`).
  3. Applies a single **isotropic** scalar scale $S$ (`torso_length`, fallback `shoulder_width`) equally to X, Y, and Z: $(x_{\text{px}} - A_x)/S$, $(y_{\text{px}} - A_y)/S$, $z_{\text{px}}/S$, guaranteeing identical normalized geometry across portrait and landscape aspect ratios.
  4. Emits explicit binary missing-value masks (`33` landmarks + `6` joint angles) and timestamp-based angular velocities without mutating original landmarks.

---

## 3. Consent, Privacy & Durable Local Storage (STEP 6.2.1a)
- **Installed Native Filesystem Dependency**: `expo-file-system@18.0.12` (Expo SDK `52.0.49` / React Native `0.76.6` compatible).
- **Opt-In & Disabled by Default**: Requires explicit adult participant confirmation and opt-in consent before recording; blocked during active managed workouts.
- **Pseudonymous (Not Anonymous)**: Uses operator codes (`P001`, `S001`); collects zero raw video, images, audio, GPS, or device identifiers; never uploads automatically. Note that OS-level cloud backups (e.g. Android Auto Backup / iCloud Backup) may include app `documentDirectory` files depending on device settings unless explicitly excluded in native release builds.
- **Durable File Storage Architecture** (`mobile/src/dataset/expoDatasetFileStore.ts`, `registerNativeDatasetStorage.ts`, `datasetRepository.ts`):
  - Initialized in `mobile/index.ts` and `mobile/App.tsx` before repository hydration.
  - Stores recording JSON payloads in application-private persistent `FileSystem.documentDirectory + 'fitnessVision_dataset/recordings/<recordingId>.json'` (never `cacheDirectory` and never inside AsyncStorage).
  - Writes atomically via temp file + `moveAsync`, validates safe paths to prevent directory traversal, and cleans up stray `.tmp` files.
  - Startup `reconcileStartupManifest()` prunes orphaned manifest entries without deleting valid files on disk.
  - Supports deleting individual recordings, deleting all local recordings for a specific `participantId`, or clearing the entire dataset without touching ordinary workout history or voice settings.
- **Native File Export & Sharing (STEP 6.2.3a)**: Uses `expo-sharing@13.0.1` to share self-contained versioned JSON dataset files (`fitnessVision.dataset.bundle.v1`) for one recording, one participant, or the complete dataset after explicit sensitive-data confirmation (while preserving directory-based exports). Deleting any recording or participant automatically purges app-managed copies under `exports/` (copies already transferred outside the app cannot be deleted by the app).
- **Research Mode Production Isolation**: Controlled by `mobile/src/dataset/researchModeConfig.ts` — disabled by default in production builds (`__DEV__ === false`) at both UI and hook layers unless `EXPO_PUBLIC_ENABLE_RESEARCH_MODE="true"`.
- **Native Rebuild Required**: Because `expo-file-system@18.0.12` and `expo-sharing@13.0.1` add native Android/iOS module code, rebuild development-client binaries (`npx expo run:android` / `npx expo run:ios` / EAS development build) before hardware persistence and file-sharing testing.

---

## 4. Python Dataset Utilities & Real-World Collection Protocol
Located under `doc/exercise_recognition/` (standard-library Python only):
- `validate_dataset.py` — Schema & timestamp monotonicity validation.
- `inspect_dataset.py` — Label/participant distributions & missing-landmark statistics.
- `split_dataset.py` — Deterministic subject-separated `train`/`val`/`test` split planner (keeps all recordings per `participantId` in one partition, excludes synthetic/corrupted recordings by default, and reports insufficient participants `< 3`).
- `tests/test_dataset_utilities.py` — Automated verification tests.
- `TRAINING_PIPELINE.md` — Offline Python feature engineering, temporal windowing, Random Forest baseline, and lightweight 1D Temporal CNN training/evaluation pipeline (STEP 6.2.2).

### Planned Real-World Collection Protocol (Deferred)
- Recruit multiple consenting adult participants across separate sessions, camera angles (`SIDE`, `THREE_QUARTER`, `FRONT`), movement speeds, clothing/backgrounds, natural tracking interruptions, and representative `unknown` movements.
- Conduct independent annotation review before training; evaluate strictly on held-out participants without assuming any fixed sample count guarantees accuracy.

## Future Taxonomy Expansion (STEP 6.3.1 / 6.3.1c / 6.3.2 — 10-Exercise Home Workout Library)

Seven additional selectable home-workout exercises are now implemented in the mobile tracker engine alongside Squat, Bicep Curl, and Push-Up:
- **Forearm Plank** (`plank`, `HOLD_DURATION` mode — timestamp-based hold duration, stages `READY`, `HOLDING`, `INTERRUPTED`, `UNKNOWN`)
- **Glute Bridge** (`glute_bridge`, `REPETITIONS` mode — stages `LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED`)
- **Stationary Split-Stance Lunge** (`lunge`, `REPETITIONS` mode — explicit lead-leg selection, stages `TOP -> DESCENDING -> BOTTOM -> ASCENDING -> TOP`)
- **Standing Calf Raise** (`calf_raise`, `REPETITIONS` mode — side-view foot-relative heel elevation, stages `LOWERED -> RISING -> RAISED -> LOWERING -> LOWERED`)
- **Standard Jumping Jack** (`jumping_jack`, `REPETITIONS` mode — front-view coordinated bilateral arms & legs, stages `CLOSED -> OPENING -> OPEN -> CLOSING -> CLOSED`; unsupported variations such as step jacks, half jacks, seated jacks, and one-arm jacks are excluded)
- **Standing Dumbbell Shoulder Press** (`shoulder_press`, `REPETITIONS` mode — explicit single-arm left/right selection, stages `LOWERED -> PRESSING -> EXTENDED -> LOWERING -> LOWERED`)
- **Standing Dumbbell Lateral Raise** (`lateral_raise`, `REPETITIONS` mode — explicit single-arm left/right selection in front view, stages `LOWERED -> RAISING -> RAISED -> LOWERING -> LOWERED`)

**Backward-compatibility guarantee:**
- The existing four-label ML dataset schema and Python training pipeline (`squat`, `bicep_curl`, `push_up`, `unknown`) remain **unchanged and backward-compatible**.
- No production classifier currently recognizes `plank`, `glute_bridge`, `lunge`, `calf_raise`, `jumping_jack`, `shoulder_press`, or `lateral_raise`, and no model has been retrained on synthetic fixtures.
- Future expansion of automatic recognition to include the full 10-exercise library will require a versioned dataset taxonomy bump, real multi-participant consenting-adult recordings across required camera views, and held-out participant evaluation before any production deployment.
