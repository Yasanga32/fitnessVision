# fitnessVision — Standard Floor Push-Up Tracking Specification (STEP 6.1.3)

This document defines the supported scope, 2D position-eligibility gate, movement-stage state machine, strict repetition-counting semantics, observational diagnostics, and known 2D monocular limitations for the `push_up` exercise module.

> [!IMPORTANT]
> All angle, orientation, and timing thresholds below are **provisional experimental engineering parameters** for movement-phase segmentation. Physical Android device testing and ground-truth reference validation are currently deferred; no camera view is claimed physically validated, and a counted repetition does **not** establish correct technique, spinal alignment, or injury safety.

---

## 1. Supported Variant & Explicitly Excluded Variations

- **Supported Variant**:
  - **Standard floor push-ups** in an explicitly user-selected `push_up` mode, tracked from a single configured anatomical body side (`LEFT` or `RIGHT`, default `LEFT`) in a preferred lateral (`SIDE`) camera view.
- **Explicitly Excluded Variations** (reserved for future development):
  - Knee push-ups
  - Incline push-ups
  - Decline push-ups
  - Diamond / close-grip push-ups
  - One-arm push-ups
  - Explosive or clap push-ups
- *Boundary Note*: Monocular 2D projection cannot guarantee automatic distinction between standard floor push-ups and every unsupported variation across arbitrary camera tilts or clothing.

---

## 2. Preliminary 2D Position Eligibility Gate (`src/utils/pushUpPosition.ts`)

Before elbow flexion/extension can advance push-up movement stages, `PushUpPositionGate` evaluates the selected side's 6 MediaPipe landmarks (`LEFT`: `11, 13, 15, 23, 25, 27`; `RIGHT`: `12, 14, 16, 24, 26, 28`) in Euclidean frame-scaled pixel coordinates `(x * W, y * H)`:

- **`CANNOT_ASSESS`**:
  - Pose missing (`< 33` landmarks), invalid frame dimensions, or any selected-side landmark (`shoulder`, `elbow`, `wrist`, `hip`, `knee`, `ankle`) has non-finite coordinates, `visibility < 0.5`, `presence < 0.5`, or lies outside the visible frame.
  - Camera viewpoint is `FRONT` / head-on (`shoulderWidth / torsoLength >= 0.55`) or the projected torso/body line is severely foreshortened (`shoulderToHipLengthPx < 0.10 * min(W, H)` or `shoulderToAnkleLengthPx < 0.22 * min(W, H)`).
  - First eligible frame prior to temporal entry stabilization (`minConsecutiveEligibleFrames = 2`).
- **`NOT_ELIGIBLE`**:
  - Projected `hip -> shoulder` inclination from upward vertical `(0, -1)` falls outside `[48.0°, 125.0°]` (`0°` = upright standing, `90°` = horizontal). Rejects standing elbow flexion and upright seated curls.
  - Projected `ankle -> shoulder` inclination from upward vertical falls outside `[52.0°, 118.0°]`. Rejects standing, seated, steep incline, and steep decline postures.
  - Gross folded lower-body posture: 2D projected hip angle `< 115.0°` or knee angle `< 115.0°` (rejects seated/tucked postures while intentionally permitting mild hip sag, hip pike, or soft knees so movement counting remains separate from technique assessment).
  - Non-prone wrist support: wrist positioned above shoulder in image Y by more than `0.12 * shoulderToAnkleLengthPx` (rejects supine arm raises) or wrist-to-shoulder distance `> 0.75 * shoulderToAnkleLengthPx`.
- **`ELIGIBLE`**:
  - All selected-side landmarks pass visibility/frame/view checks and satisfy gross floor-plank bounds for at least `2` consecutive frames.
  - Dropping to `NOT_ELIGIBLE` or `CANNOT_ASSESS` takes effect **immediately** (0-frame exit delay) so an active incomplete repetition is aborted right away.

---

## 3. Movement Stages & Provisional Thresholds (`src/utils/pushUpStage.ts`)

`PushUpStageDetector` consumes the selected side's already-smoothed elbow angle (`L-Elb` or `R-Elb`, upstream EMA `alpha = 0.45`) without applying a second EMA filter:

- **Stages**: `TOP`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`.
- **Provisional Configuration (`DEFAULT_PUSH_UP_STAGE_CONFIG`)**:

| Parameter | Value | Purpose |
| :--- | :---: | :--- |
| `topEnterDeg` | `155.0°` | Minimum elbow angle to enter/confirm `TOP` plank arm extension |
| `topExitDeg` | `145.0°` | Elbow angle to exit `TOP` into `DESCENDING` (`10°` hysteresis) |
| `bottomEnterDeg` | `95.0°` | Maximum elbow angle to enter/confirm `BOTTOM` push-up depth |
| `bottomExitDeg` | `105.0°` | Elbow angle to exit `BOTTOM` into `ASCENDING` (`10°` hysteresis) |
| `minVelocityDegPerSec` | `10.0°/s` | Minimum angular velocity to classify active motion |
| `velocityWindowSec` | `0.10s` | Sliding lookback window for velocity estimation |
| `minStateDurationSec` | `0.10s` | Continuous debounce duration required to confirm a stage change |
| `slowTransitionMarginDeg` | `8.0°` | Extra margin (`<= 137°` / `>= 113°`) permitting very slow controlled reps |
| `maxFrameGapSec` | `0.50s` | Maximum frame interval before breaking continuity (`gap_reset`) |

---

## 4. Strict Repetition-Counting Semantics (`src/utils/pushUpCounter.ts`)

`PushUpRepCounter` increments `reps` by `+1` **only** upon completing the uninterrupted ordered sequence:

`TOP → DESCENDING → BOTTOM → ASCENDING → TOP`

- Requires establishing `TOP` (`isReady = true`) while `ELIGIBLE` before arming a cycle; starting at `BOTTOM` does not count.
- Partial descents (`TOP → DESCENDING → ASCENDING → TOP`), incomplete ascents (`ASCENDING → DESCENDING`), and skipped transitions (`TOP → BOTTOM`) abort the cycle (`0` count).
- Duplicate timestamps are idempotent no-ops; out-of-order timestamps, non-finite inputs, excessive frame gaps (`> 0.50s`), tracking loss (`UNKNOWN`), or position-eligibility drops immediately abort any incomplete repetition while **preserving previously completed repetitions**.

---

## 5. Selected-Side Behavior, Diagnostics & Lifecycle (`src/exercises/pushUpTracker.ts`)

- **Selected Anatomical Side**: Configurable `LEFT` (default) or `RIGHT`. Left and right elbow measurements remain strictly separate (never averaged). Occlusion of the non-selected far side does not invalidate a reliable near selected side, and an unreliable selected side is **never** automatically replaced by the opposite side. Calling `setSelectedSide(side)` mid-repetition aborts the incomplete cycle while preserving completed reps.
- **Observational Diagnostics (`PushUpMeasurements`)**:
  - `leftElbow`, `rightElbow`, `activeElbowAngle`, `elbowVelocity`, `selectedSide`
  - `selectedHipAngle`, `selectedKneeAngle` (reused directly from shared `useJointAngles`)
  - `shoulderToHipInclinationDeg`, `shoulderToAnkleInclinationDeg`
  - `hipDisplacementPx`, `hipDisplacementRatio` (experimental 2D perpendicular offset of the hip from the projected `shoulder -> ankle` line; strictly geometric, not a measure of spinal curvature, form quality, or injury risk)
  - `positionEligibility`, `cameraView`, `stageResult`, `counterResult`
- **Lifecycle Operations**:
  - `handleTrackingLoss()`, `resetInProgressRep()` (camera switch / app backgrounding), and `pause()` abort incomplete cycles and preserve completed `reps`.
  - `resetReps()` resets `reps` to `0`; `resetSession()` and exercise switching perform a full session reset (plus upstream shared smoother flush via `useExerciseTracker`).

---

## 6. Camera Positioning Assumptions, 2D Limitations & Future Steps

- **Camera Assumptions**: Assumes an upright camera frame (`+Y` pointing downward) placed roughly perpendicular to the athlete's sagittal plane (`SIDE` view) near floor/mat elevation so head-to-ankle landmarks stay inside the frame. Steep overhead, floor-tilted, or head-on/feet-on angles distort 2D body-line ratios and elbow projection.
- **2D Projection Limitations**: Monocular 2D coordinates cannot verify physical floor contact, out-of-plane elbow flare, 3D scapular/lumbar mechanics, or true gravitational alignment.
- **Required Future Physical Validation**: Execute physical Android device trials across varied floor lighting, camera heights, and clothing against synchronized lateral reference video annotations before treating thresholds as calibrated.
- **Future Dashboard Integration (STEP 6.1.4)**: [App.tsx](file:///c:/Users/zenvook/Desktop/fitnessVision/mobile/App.tsx) currently keeps `ExerciseId.SQUAT` as default and gates `SquatDashboardOverlay` + `TorsoObservationRecorder` on `isSquatExerciseOutput(exerciseOutput)` so push-up data can never render or export as squat/curl telemetry. STEP 6.1.4 will bind an exercise selector and dynamic exercise-aware dashboard to `useExerciseTracker` and `isPushUpExerciseOutput`.
