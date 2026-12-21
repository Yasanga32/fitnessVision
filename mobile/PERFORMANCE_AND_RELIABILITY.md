# Performance, Reliability & Production Optimization (STEP 7.11)

## 1. Bottlenecks & Reliability Risks Identified in Audit

1. **Fatal React Rules-of-Hooks violation in `PoseSkeletonOverlay.tsx`**: `useMemo` was invoked *after* an early `return null` when `landmarks` was empty, which would crash AI Trainer on-device as soon as a person entered frame. In addition, `[11, 12, ...].includes(idx)` allocated 33 arrays per frame (~990 allocations/sec at 30 FPS).
2. **Per-frame object churn in `usePoseTracker.ts`**:
   - `setFrameDimensions({ width, height })` created a new object on every frame (~30 Hz), breaking `useMemo` stability in `useJointAngles` and `useExerciseTracker`.
   - `timestampsRef.current = timestampsRef.current.filter(...)` allocated a new array on every frame.
   - Non-authoritative HUD diagnostic `setState` calls (`poseFps`, `inferenceTimeMs`, `pipelineLatencyMs`, `droppedFramesCount`) fired on every single frame even when the dev HUD was hidden.
   - Missing duplicate/backward native timestamp rejection guard.
3. **Per-frame array allocations in `useExerciseTracker.ts`**: `availableExercises` and `allExercises` called `listAvailableExercises()` / `listAllExercises()` on every render.
4. **Missing cross-tracker duplicate frame guard in `ExerciseTrackerManager`**: Positive duplicate or backward timestamps within the same tracker generation were not uniformly rejected before entering exercise trackers.
5. **Transient read-error overwrite risk in `WorkoutRepository.saveCompletedWorkout`**: A transient storage read exception could fall back to `[]` and overwrite existing local history when saving a new workout.
6. **Application size & build exclusions**: `mobile/assets/models/` bundles both `pose_landmarker_lite.task` (5.5 MB) and `pose_landmarker_full.task` (9.0 MB) — 14.5 MB total — while `App.tsx` defaults to `lite`. Also added `mobile/.easignore` to exclude `__tests__/` and local engineering `.md` files from EAS cloud builds.

## 2. Optimizations & Reliability Fixes Implemented

- **`PoseSkeletonOverlay.tsx` & `PoseAngleLabelsOverlay.tsx`**: Moved `useMemo` unconditionally before early `return null`, replaced per-joint array `.includes()` with module-level `MAJOR_JOINT_INDICES` `Set`, and wrapped both overlays in `React.memo`.
- **`usePoseTracker.ts`**: Deduplicated `frameDimensions` via `lastDimsRef`, switched rolling FPS windowing to in-place `shift()` with a 180-entry safety cap, throttled non-authoritative HUD state updates to 4 Hz (`250ms`) while keeping authoritative `landmarks`/`isTracking` immediate, added native timestamp duplicate guard, and ensured watchdog timer cleanup on reset/unmount.
- **`useExerciseTracker.ts` & `exerciseManager.ts`**: Memoized `availableExercises`/`allExercises`, added monotonic positive-timestamp duplicate-frame rejection in `ExerciseTrackerManager.update()` (resetting on exercise/side/session changes), and exposed `getDuplicateFramesRejected()`.
- **`workoutRepository.ts`**: Aborts `saveCompletedWorkout` if `loadWorkoutHistory` fails with a transient I/O error (non-corruption), preventing silent overwrite of existing workout history.
- **`src/diagnostics/performanceDiagnostics.ts`**: Lightweight, O(1)-bounded ring-buffer diagnostics collector strictly disabled (no-op) in production builds (`__DEV__ !== true`), recording zero raw frames or user PII.
- **`mobile/.easignore`**: Excludes `__tests__/`, local engineering `.md` files, and `.env` artifacts from EAS builds.

## 3. Synthetic JavaScript Benchmark Results

> **Environment**: Node.js `v22.21.1` on `win32/x64` (`npm run bench`).
> **Important**: These are **deterministic JavaScript/synthetic benchmarks**, NOT physical Android/iOS camera FPS, GPU delegate latency, battery drain, or native memory measurements.

| Benchmark Workload | Measured Duration | Throughput / Payload |
|---|---:|---|
| All 10 exercise trackers (1,800 frames × 10 = 18,000 frames) | **62.2 ms** | 0.0035 ms/frame (~289k synthetic fps) |
| Analytics aggregation (500 completed workouts) | **8.46 ms** | Summary + PRs + Consistency |
| Recommendation engine (500 completed workouts) | **1.75 ms** | Recovery + Ranking + 7-day Plan |
| Gamification 15 achievements rebuild (500 workouts) | **0.15 ms** | Full deterministic evaluation |
| Notification schedule planning (500 workouts) | **0.25 ms** | Quiet-hours & recovery aware |
| Storage serialize + validate + hydrate (500 workouts) | **3.15 ms** | 517.3 KB JSON payload, 500 entries |

## 4. Application Size & Bundled Assets Audit

Measured local asset sizes in `mobile/assets/`:
- `pose_landmarker_lite.task`: **5,642.3 KB (~5.5 MB)** (active default in `App.tsx`)
- `pose_landmarker_full.task`: **9,177.9 KB (~9.0 MB)** (present in `assets/models/`, optional high-accuracy model; retained per policy — consider excluding from production APK/AAB if unused to save ~9 MB)
- App icons & splash PNGs: **~500 KB** combined.
- Python ML environment (`doc/exercise_recognition/.venv/`) and training datasets live outside `mobile/` and are not bundled into the mobile app.
- **Actual APK / AAB / IPA binary sizes**: Pending native release build in STEP 8.

## 5. Native Dependency & Release Compatibility Summary

- **Expo SDK `~52.0.49` / React Native `0.76.6` (`newArchEnabled: true`)**:
  - `react-native-vision-camera@^4.6.3` + `react-native-worklets-core@^1.3.3` + `react-native-mediapipe-posedetection@^0.4.0`: Require native prebuild / EAS Development Build (incompatible with Expo Go).
  - `@react-native-async-storage/async-storage@1.23.1`, `expo-secure-store@~14.0.1`, `expo-speech@~13.0.1`, `expo-file-system@~18.0.12`, `expo-sharing@~13.0.1`, `expo-notifications@~0.29.14`: All Expo SDK 52–compatible versions.
  - `react-native-purchases@^8.9.0`: Selected specifically for RN 0.76.6 compatibility (v12.x requires RN `>= 0.88.0`). Requires native build for Google Play / App Store billing.
- **Store Target Compatibility**: Android API target level (`targetSdkVersion`) and iOS Xcode/SDK minimum versions must be verified against Google Play and Apple App Store requirements during STEP 8 native release builds.
