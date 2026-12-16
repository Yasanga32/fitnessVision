# fitnessVision — Exercise Selection & Dynamic Dashboard Architecture (STEP 6.1.4)

This document describes the interactive exercise selector, dynamic exercise-specific dashboard, arm/side configuration controls, lifecycle/telemetry safeguards, and remaining physical-device UI verification requirements.

---

## 1. Component Architecture

```
App.tsx (Camera + PoseSkeletonOverlay + PoseAngleLabelsOverlay + Performance HUD)
  ├─ ExerciseSelector (src/components/ExerciseSelector.tsx)
  │    └─ Options generated from ExerciseRegistry via buildExerciseSelectorOptions()
  └─ ExerciseDashboardOverlay (src/components/ExerciseDashboardOverlay.tsx)
       ├─ Squat ──────▶ SquatDashboardOverlay (existing torso + CSV/JSON telemetry preserved)
       ├─ Bicep Curl ─▶ Shared Dashboard Card + SideSelectorControl (Left/Right Arm, SINGLE-ARM)
       ├─ Push-Up ────▶ Shared Dashboard Card + SideSelectorControl (Left/Right Side, FLOOR)
       └─ Unsupported ▶ Neutral fallback card (0 reps + unavailable reason)
```

All view-model routing, reliability messaging, stale-measurement masking, and telemetry switch safeguards live in the pure framework-agnostic module [exerciseDashboardPresentation.ts](file:///c:/Users/zenvook/Desktop/fitnessVision/mobile/src/utils/exerciseDashboardPresentation.ts).

---

## 2. Exercise Selection Workflow & Session Behavior

- **Default Exercise**: `Squat` (`ExerciseId.SQUAT`).
- **Registry-Driven Options**: `ExerciseSelector` renders buttons directly from `useExerciseTracker().allExercises`. Any unimplemented placeholder registered in `ExerciseRegistry` is automatically disabled (`accessibilityState.disabled = true`).
- **Session Reset on Switch**: Switching to a different exercise creates a fresh tracker session (`0` reps, `UNKNOWN` stage) and flushes upstream joint EMA smoothing (`onResetSharedSmoothing: resetSmoother`). The selector explicitly displays *"Switching exercises starts a new session"* because workout history persistence is deferred until STEP 6.1.5+.
- **Idempotent Re-Selection**: Tapping the already-active exercise with unchanged configuration does **not** reset the tracker or clear completed repetitions.
- **Camera Continuity**: Switching exercises or anatomical arms/sides never unmounts or remounts `<Camera />`.

---

## 3. Exercise-Specific Dashboard Fields

| Exercise | Primary Fields | Arm / Side Control | Diagnostics (`DEBUG` toggle) |
| :--- | :--- | :--- | :--- |
| **Squat** | Stage (`STANDING`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`), Reps, Torso Inclination, Depth Torso Angle, View Badge, Knee/Hip Angles | None (bilateral / best-side) | Raw vs. smoothed torso angle, `R` ratio, landmark confidences, pixel dimensions, opt-in CSV/JSON telemetry recorder & export |
| **Bicep Curl** | Stage (`EXTENDED`, `CURLING`, `CONTRACTED`, `LOWERING`, `UNKNOWN`), Reps, Active Elbow Angle, `SIDE VIEW` guidance, Tracking Status | `Left Arm` / `Right Arm` (`SINGLE-ARM` badge; bilateral/alternating not exposed) | Selected arm & mode, separate Left/Right elbow angles & reliability, camera view, reliability level & diagnostic reason |
| **Push-Up** | Stage (`TOP`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`), Reps, Active Elbow Angle, Position Eligibility Pill (`Tracking available` / `Position not recognized` / `Cannot assess position`), Selected-Side Hip & Knee Angles | `Left Side` / `Right Side` (`FLOOR` badge) | Side & raw eligibility status, Left/Right elbows, Hip/Knee angles, 2D `Sh-Hip` & `Sh-Ank` body-line angles, experimental 2D hip offset (`px` & `%`), camera view |

---

## 4. Arm / Side Controls & Reset Policies

- Exposed cleanly via `useExerciseTracker().setActiveSide(side)` (backed by `ExerciseTrackerManager.setActiveSide(side)` without exposing mutable tracker internals to UI components).
- Changing arm/side aborts any incomplete repetition, flushes upstream smoothing and stage/position history, and **preserves previously completed repetitions**.
- Passing a changed `selectedArm` / `selectedSide` in `selectExercise(sameId, { trackerOptions })` applies the side change rather than being silently ignored by idempotency.
- **Camera Switch / App Backgrounding**: Calls `resetPose()`, `resetSmoother()`, and `resetInProgressRep()` (aborts incomplete cycles while preserving completed reps).
- **Dashboard `RESET` Button**: Calls `resetReps()` to reset repetition count to `0`.

---

## 5. Squat Telemetry Preservation

- `prepareTelemetryForExerciseSwitch(...)` explicitly calls `recorder.stopRecording()` whenever the user switches away from `Squat` while torso telemetry recording is active.
- Previously recorded squat observations remain stored in memory and exportable via CSV/JSON upon returning to `Squat`, while `isSquatActive` gating in `App.tsx` guarantees non-squat frames never contaminate squat telemetry.

---

## 6. Known Limitations & Required Physical Android Verification

- **No Workout History / Persistence**: Rep counts are session-only and reset when switching exercises.
- **No Automated RN Component Rendering Tests**: Presentation logic is unit-tested in Node 22; native touch handling, overlay layout/safe-area spacing across screen sizes, `Share.share` export sheet, and live camera continuity require physical Android verification.
- **Required Physical Android UI Checks (Deferred)**:
  - Verify `ExerciseSelector`, `SideSelectorControl`, and `ExerciseDashboardOverlay` do not obscure the athlete in portrait 9:16 preview across small and large phones.
  - Verify rapid taps between Squat, Bicep Curl, and Push-Up keep `<Camera />` running smoothly without flicker or remounting.
  - Verify switching away from Squat during active `REC` stops recording cleanly and preserves exported CSV/JSON rows.
