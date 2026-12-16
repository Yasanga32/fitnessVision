# Workout Session Management, Sets, Rest Timers & Local History (STEP 6.1.5)

This document describes the workout session management layer built above the existing modular multi-exercise tracking engine (`ExerciseRegistry`, `ExerciseTrackerManager`, `useExerciseTracker`).

---

## 1. Architecture Overview

The workout session layer is strictly decoupled from pose inference, joint-angle calculation, and movement-stage state machines:

- **Domain Contracts**: `mobile/src/types/workout.ts`
  - `WORKOUT_SCHEMA_VERSION = 1`
  - `WorkoutSession`, `WorkoutExercise`, `WorkoutSet`, `WorkoutSummary`, `WorkoutHistoryEntry`, `RestTimerState`, `WorkoutDurationBreakdown`, `WorkoutSessionEvent`
- **Deadline-Based Rest Timer**: `mobile/src/workouts/restTimer.ts` & `mobile/src/hooks/useRestTimer.ts`
- **Workout Session State Machine**: `mobile/src/workouts/workoutSessionManager.ts`
- **Versioned Local Persistence**: `mobile/src/workouts/workoutStorage.ts` & `mobile/src/workouts/workoutRepository.ts`
- **React Integration Hook**: `mobile/src/hooks/useWorkoutSession.ts`
- **Mobile UI Components**:
  - `mobile/src/components/WorkoutSetupModal.tsx`
  - `mobile/src/components/WorkoutActiveBanner.tsx`
  - `mobile/src/components/WorkoutSummaryModal.tsx`
  - `mobile/src/components/WorkoutHistoryModal.tsx`
  - `mobile/src/components/UnfinishedWorkoutBanner.tsx`

Free-tracking mode remains fully operational whenever no managed workout is active (`session === null`).

---

## 2. Workout Lifecycle State Machine

Explicit states:
- `IDLE`: Workout created, editable before starting.
- `READY`: Workout started; waiting for user to explicitly start the next set, switch to another exercise, or finish.
- `ACTIVE_SET`: Actively recording AI-tracked repetitions for the current set.
- `RESTING`: Deadline-based rest countdown active between sets.
- `PAUSED`: Workout paused by user or interrupted by app backgrounding / crash recovery.
- `COMPLETED`: Workout finished; immutable `WorkoutSummary` generated idempotently.
- `CANCELLED`: Workout discarded.

Key safety invariants:
- Invalid transitions are rejected without mutating state.
- The same registered exercise (e.g. Left Bicep Curl and Right Bicep Curl) can appear multiple times in a workout with unique `instanceId`s.
- Exercise switching and anatomical side switching are blocked during `ACTIVE_SET`; the user must complete or cancel the active set first.
- Reaching `targetReps` displays a visual indicator but **never** auto-completes the set.
- Completing a rest timer transitions to `READY` and **never** auto-starts the next set.

---

## 3. AI Repetition Event Integration & Deduplication

`ExerciseTrackerManager` maintains a monotonically increasing `trackerGeneration` counter incremented on tracker creation, `resetReps()`, `resetSession()`, and `setActiveSide()` changes.

When a set starts (`startSet(freshTrackerGeneration)`):
1. Shared smoothing and the live tracker are reset so no stale stage history leaks into the new set.
2. The active set binds to `(exerciseId, expectedTrackerGeneration, lastObservedTrackerReps = 0)`.
3. On each frame (`ingestTrackerOutput(output, trackerGeneration, { isStale })`):
   - Rejected if `status !== ACTIVE_SET`, `isStale === true`, `output.lifecycleStatus === 'UNSUPPORTED'`, `output.exerciseId !== activeExercise.exerciseId`, or `trackerGeneration !== expectedTrackerGeneration`.
   - Computes `delta = Math.floor(output.repetition.reps) - lastObservedTrackerReps`.
   - `delta > 0`: increments `activeSet.actualReps` and `session.totalReps` by `delta`.
   - `delta === 0`: ignored (prevents duplicate React renders with `repJustCompleted: true` from double-counting).
   - `delta < 0`: re-baselines `lastObservedTrackerReps` without erasing recorded set reps or creating artificial reps.

> **Disclaimer**: AI-counted repetitions represent completed configured movement cycles only — not form-validated repetitions, calorie estimates, or safety guarantees.

---

## 4. Duration Breakdown & App Backgrounding Policy

`WorkoutDurationBreakdown` tracks four explicit metrics (all timestamp-based, never double-counted on foregrounding):

| Metric | Definition |
| :--- | :--- |
| `totalElapsedMs` | Net elapsed workout time from `startedAtMs` to `finishedAtMs`/now, **excluding** `pausedDurationMs` and **including** active sets, rest, and ready transitions. |
| `activeSetDurationMs` | Cumulative time spent in `ACTIVE_SET` (excludes rest and pauses). |
| `restDurationMs` | Cumulative time spent in `RESTING` (excludes pauses). |
| `pausedDurationMs` | Cumulative time spent in `PAUSED`. |

**App Backgrounding Policy**:
- During `ACTIVE_SET`: immediately pauses the workout (`reason: 'background'`), aborts in-progress pose tracking, clears tracker binding so hidden camera outputs cannot advance the set, preserves all recorded reps, and requires explicit user resume (which re-initializes a fresh tracker generation).
- During `RESTING`: rest timer continues running against its absolute `deadlineMs` and reconciles on foregrounding. Backward device-clock jumps are clamped so remaining rest time never artificially grows.

---

## 5. Local Persistence, Durable Native Storage & Crash Recovery (STEP 6.1.5a)

### Installed Native Persistence Dependency
- **Package**: `@react-native-async-storage/async-storage@1.23.1` (Expo SDK `52.0.49` / React Native `0.76.6` compatible, installed via `npx expo install @react-native-async-storage/async-storage`).

### Native Storage Initialization Sequence
- `mobile/src/workouts/asyncStorageAdapter.ts` implements `AsyncStorageWorkoutAdapter` (`backendName: 'async-storage'`, `isPersistent: true`) against the injectable `KeyValueStorage` interface without ever calling `AsyncStorage.clear()`.
- `mobile/src/workouts/registerNativeWorkoutStorage.ts` exposes idempotent `initializeNativeWorkoutStorage()`, invoked in `mobile/index.ts` (before `registerRootComponent(App)`) and guarded at module load in `mobile/App.tsx`:
  - **Android & iOS**: registers `AsyncStorageWorkoutAdapter` via `registerPersistentWorkoutStorage()`.
  - **Web**: preserves `web-local-storage`.
  - **Node 22 tests / fallback**: keeps `InMemoryKeyValueStorage` (`isPersistent: false`) without importing native React Native modules.
- `useWorkoutSession` waits for `repository.reconcileStartupState()` to complete (`isHydrated === true`) before allowing a new workout to start, preventing an unread recovery snapshot from being overwritten.

### Versioned Storage Keys (Schema `v1`)
- `fitnessVision.workoutHistory.v1`: `{ schemaVersion: 1, updatedAtMs, entries: WorkoutHistoryEntry[] }`
- `fitnessVision.unfinishedWorkout.v1`: `{ schemaVersion: 1, savedAtMs, session: WorkoutSession }`

### Reliability, Reconciliation & Error Handling
- **Zero biometric/media storage**: Never stores raw video, images, continuous pose landmarks, credentials, auth tokens, or opt-in squat torso telemetry. `TorsoObservationRecorder` remains separate and stops when switching away from Squat.
- **Serialized async writes**: An internal promise queue prevents slower earlier writes from overwriting newer state.
- **Idempotent completion & retry**: `saveCompletedWorkout()` writes completed history **before** removing `fitnessVision.unfinishedWorkout.v1`. If the write fails, the unfinished snapshot is preserved, the UI surfaces `"Save failed"` with a **Retry Save** button, and never shows a false save confirmation.
- **Interrupted finalization reconciliation**: If the app crashes after writing completed history but before deleting the unfinished snapshot, `reconcileStartupState()` detects the matching `workoutId` on next startup, clears the stale unfinished snapshot, and keeps the completed history intact.
- **Corruption isolation**: Malformed JSON or unsupported schema versions return structured errors; a corrupt unfinished snapshot never destroys valid completed history.
- **Crash recovery**: An interrupted `ACTIVE_SET` snapshot is restored as `PAUSED` with `expectedTrackerGeneration = null`. Resuming initializes a fresh tracker (`reps = 0`) so pre-restart repetitions are never double-counted.
- **Migration Strategy**: `migrateWorkoutHistoryEnvelope()` inspects `schemaVersion` before hydration and provides the single upgrade path for future `v2+` schemas.

---

## 6. Native Development Build Rebuild & Deferred Physical-Device Checklist

### Required Native Rebuild
Because `@react-native-async-storage/async-storage@1.23.1` includes native Android/iOS module code, **existing development-client binaries must be rebuilt** before testing durable persistence on a physical device:
- Android: `npx expo run:android` (or `eas build --platform android --profile development`)
- iOS: `npx expo run:ios` (or `eas build --platform ios --profile development`)

### Physical-Device Process-Kill & Restart Verification Checklist (Deferred)
- [ ] Complete a multi-set workout on a physical Android device, confirm `"Workout saved locally"`, force-kill the app from Android recents, relaunch, and verify the workout appears in Local Workout History.
- [ ] Start a workout set, record >= 2 reps, force-kill the app mid-set, relaunch, verify the Unfinished Workout Recovery banner appears, tap **Resume Workout**, verify the set opens `PAUSED` with prior reps preserved, resume and complete 1 more rep without double-counting.
- [ ] Start a rest timer, force-kill the app, relaunch after the deadline expires, and verify recovery reconciles directly to `READY`.
- [ ] Delete a completed workout from history, relaunch, and verify deletion persists without affecting unrelated app state.
- [ ] Verify camera preview remains live and uninterrupted across workout setup, active sets, rest, summary, and history modals.
