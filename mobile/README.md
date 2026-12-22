# fitnessVision Mobile — Real-World Torso Inclination Validation & Evidence Collection (STEP 5.3)

React Native + TypeScript mobile application running Google's **MediaPipe Pose Landmarker**, **2D Joint Angle Calculations**, **Squat Movement State Machine**, **Repetition Counter**, **2D Torso Inclination Measurement**, and **Physical-Device Telemetry & Evidence Collection** completely on-device using **React Native VisionCamera v4** frame processors and **New Architecture** TurboModules.

---

## 📱 System Pipeline Overview

```mermaid
flowchart TD
    A[Camera Frame] -->|C++ Worklet| B[MediaPipe Landmarker]
    B -->|33 2D Landmarks| C[usePoseTracker]
    C -->|Projected Coords| D[PoseSkeletonOverlay]
    C -->|Normalized LMs| E[useJointAngles]
    E -->|Angle Math + EMA| F[PoseAngleLabelsOverlay]
    E -->|Reliable Angles| G[useSquatTracker]
    C -->|LMs + Frame Dims| G
    G -->|State Machine| H[SquatStageDetector]
    G -->|2D Lean + View Diagnostics| K[TorsoInclination]
    H -->|Stage Updates| I[SquatRepCounter]
    I -->|Reps & Active State| J[SquatDashboardOverlay]
    H -->|Current Stage| J
    K -->|Torso Angle + View Badge| J
    K -->|Debug Metrics & Ratio| L[TorsoDebugCard]
```

1. **Hardware Capture**: VisionCamera v4 delivers native camera frames to the worklet frame processor.
2. **On-Device ML**: MediaPipe Tasks Pose Landmarker runs locally via GPU delegate (zero-copy TurboModule).
3. **Skeleton Rendering**: Vector SVG renders 35 anatomical connections and 33 joints with $\ge 0.5$ visibility filtering, portrait aspect-ratio scaling, and front-camera mirroring.
4. **2D Joint Angle Math**: Pre-scales coordinates to Euclidean pixel space $(x \cdot W, y \cdot H)$ to eliminate aspect-ratio skewing; calculates 6 angles (`L/R Elbow`, `L/R Knee`, `L/R Hip`).
5. **5-Point Reliability Diagnostics**: Rejects measurements on low confidence, out-of-frame extrapolation, left/right vertex overlap ($< 5\%$), side-view far-side occlusion ($< 6\%$), or foreshortening ($< 3\%$).
6. **Temporal Angle Smoothing**: Per-joint Exponential Moving Average ($\alpha = 0.45$) with zero-lag reset on tracking loss.
7. **Squat State Machine**: Classifies stages (`STANDING`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`) using a $10^\circ$ hysteresis band, velocity lookback ($100\text{ms}$), and $0.10\text{s}$ debounce.
8. **Repetition Counter**: Strict sequential validator counting exactly one rep upon complete return from `ASCENDING` into `STANDING`.
9. **Torso Inclination Measurement (STEP 5.1)**:
   - Measures the 2D inclination angle (in degrees, $0^\circ = \text{vertical upright}$) of the shoulder-to-hip torso vector relative to the upward vertical axis $\mathbf{u} = (0, -1)$.
   - Classifies camera view into `SIDE` ($90^\circ$), `THREE_QUARTER` ($45^\circ$), `FRONT` ($0^\circ$), or `UNKNOWN` based on the anatomical shoulder-to-torso ratio ($W_{\text{shoulder}} / L_{\text{torso}}$).
   - Conservatively rejects monocular 2D frontal views (`isReliable: false`) because sagittal forward lean occurs along the camera optical axis ($Z$) and cannot be measured in 2D projection.
   - Automatically tracks peak torso inclination at squat depth (`BOTTOM`).
10. **Interactive Dashboard**: Displays live stage, repetition count, cycle status, torso inclination with camera viewpoint badge, depth torso angle, performance diagnostics, and an instant **Reset Reps** button.

---

## 📐 Mathematical Formulation: 2D Torso Inclination

### Coordinate System & Upward Vertical Axis
In image sensor coordinates, $X$ increases to the right and $Y$ increases downward ($Y=0$ is the top edge):
- Normalized landmark coordinates $\mathbf{p} = (x, y)$ are pre-scaled to pixel coordinates:
  $$\mathbf{P}_{\text{px}} = \big(x \cdot W_{\text{frame}},\; y \cdot H_{\text{frame}}\big)$$
- The upward vertical unit vector pointing against gravity is:
  $$\mathbf{u} = \begin{pmatrix} 0 \\ -1 \end{pmatrix}$$
- The torso vector pointing from hip to shoulder is:
  $$\mathbf{v} = \mathbf{P}_{\text{shoulder}} - \mathbf{P}_{\text{hip}} = \begin{pmatrix} S_x - H_x \\ S_y - H_y \end{pmatrix}$$
- The dot product between $\mathbf{v}$ and $\mathbf{u}$ is:
  $$\mathbf{v} \cdot \mathbf{u} = 0 \cdot (S_x - H_x) + (-1) \cdot (S_y - H_y) = H_y - S_y$$
- The torso inclination angle $\theta \in [0^\circ, 180^\circ]$ is calculated as:
  $$\cos(\theta) = \frac{H_y - S_y}{\sqrt{(S_x - H_x)^2 + (S_y - H_y)^2}}$$
  $$\theta = \arccos\big(\operatorname{clamp}(\cos(\theta), -1.0, 1.0)\big) \cdot \frac{180^\circ}{\pi}$$
  - **$0^\circ$**: Perfectly upright torso ($S_x = H_x, S_y < H_y$).
  - **$45^\circ$**: Forward torso lean of $45^\circ$.
  - **$90^\circ$**: Horizontal torso parallel to ground ($S_y = H_y$).

### Viewpoint Classification & Conservative Frontal Rejection
Monocular 2D camera geometry cannot measure 3D sagittal motion when the athlete faces the camera head-on ($0^\circ$ front view), because forward leaning moves primarily along the $Z$-axis (towards the sensor), appearing only as limb foreshortening. To prevent misleading measurements:
1. When both left and right landmarks are reliable, the shoulder-width to torso-length ratio $R$ is calculated:
   $$R = \frac{\|\mathbf{P}_{\text{left\_shoulder}} - \mathbf{P}_{\text{right\_shoulder}}\|}{\|\mathbf{P}_{\text{shoulder\_mid}} - \mathbf{P}_{\text{hip\_mid}}\|}$$
2. The viewpoint is classified into three distinct regimes:
   - **$R < 0.28$ (`SIDE` view, $\approx 90^\circ$)**: Forward lean occurs directly in the image sensor plane $\implies$ **RELIABLE**.
   - **$0.28 \le R < 0.65$ (`THREE_QUARTER` view, $\approx 45^\circ$)**: Projected forward lean is clearly visible in 2D $\implies$ **RELIABLE**.
   - **$R \ge 0.65$ (`FRONT` view, $\approx 0^\circ$)**: Forward lean is foreshortened along $Z$ and cannot be interpreted in 2D $\implies$ **UNRELIABLE** (`isReliable: false`, marked as `N/A (Front)` on UI).

---

## 🧪 Automated Pipeline Test Results

All automated test suites pass with **100% mathematical and behavioral equivalence** against the Python AI prototype:

| Test Suite | File | Tests Run | Result | Notes |
| :--- | :--- | :---: | :---: | :--- |
| **Python Squat Counter** | `doc/test_squat_counter.py` | 9 | **PASS** | Original Python reference tests remain 100% intact |
| **Mobile Angle Unit Tests** | `mobile/__tests__/angles.test.ts` | 45 | **PASS** | $90^\circ, 180^\circ, 45^\circ, 0^\circ$, boundaries, visibility, 5 reliability rules, EMA |
| **Angle Cross-Platform Parity** | `mobile/__tests__/cross_platform_comparison.ts` | 107 | **PASS** | Validates angles, pixel coords, and reliability flags against Python ($\Delta \le 0.0001^\circ$) |
| **Mobile Squat Unit Tests** | `mobile/__tests__/squat.test.ts` | 112 | **PASS** | Valid reps, idempotency, partial rep rejection, skipped transitions, tracking loss |
| **Squat Parity Verification** | `mobile/__tests__/compare_squat_with_python.ts` | 2,754 | **PASS** | 306 time-stamped frames matching stage, velocity, source, reps, and flags 1:1 |
| **Mobile Torso Inclination Unit Tests** | `mobile/__tests__/torso.test.ts` | 35 | **PASS** | Pure math, upright ($0^\circ$), lean ($45^\circ, 90^\circ$), view detection, frontal rejection, EMA |
| **Torso Parity Verification** | `mobile/__tests__/compare_torso_with_python.ts` | 193 | **PASS** | 13 static scenarios + 16 dynamic frames matching angle, view, source, and reliability ($\Delta \le 0.0001^\circ$) |
| **Torso Validation & Edge-Case Tests** | `mobile/__tests__/torso_validation.test.ts` | 35 | **PASS** | Squat stage stability, pitch tilt, broad/narrow shoulders, threshold boundary jitter, MAE/RMSE |
| **Evidence Collection & Export Tests** | `mobile/__tests__/evidence_collection.test.ts` | 40 | **PASS** | Recorder lifecycle, CSV/JSON roundtrip, $\pm 66\text{ms}$ pairing, conditional MAE/RMSE |
| **Total Automated Assertions** | — | **3,330** | **100% PASS** | Zero failures across all 9 suites |

### Running the Complete Automated Test Suite
```bash
# In the mobile directory:
npm test
```
Or run individual test modules:
```bash
npm run test:torso    # Runs torso unit tests, Python parity verification, and validation edge cases
npm run test:squat    # Runs squat unit tests and Python parity verification
npm run test:batch1   # Runs Batch 1 home-workout tracker tests (Plank, Glute Bridge, Lunge)
npm run test:batch2   # Runs Batch 2 home-workout tracker tests (Calf Raise, Jumping Jack)
npm run test:batch3   # Runs Batch 3 home-workout tracker tests (Shoulder Press, Lateral Raise)
```

### Supported Home-Workout Exercises (STEP 6.3.2 — 10-Exercise Library Complete)
All 10 selectable exercises share the single on-device MediaPipe Pose pipeline and are registered in `ExerciseRegistry`:
1. **Squat** (`squat`, `REPETITIONS`) — knee/hip cycle counting + 2D torso inclination & opt-in telemetry.
2. **Bicep Curl** (`bicep_curl`, `REPETITIONS`) — explicit single-arm left/right elbow tracking.
3. **Push-Up** (`push_up`, `REPETITIONS`) — standard floor push-up position gate + elbow cycle counting.
4. **Forearm Plank** (`plank`, `HOLD_DURATION`) — timestamp-based hold duration timer with gap-safe pause; never treats seconds as repetitions.
5. **Glute Bridge** (`glute_bridge`, `REPETITIONS`) — supine position gate + hip-angle cycle counting.
6. **Stationary Lunge** (`lunge`, `REPETITIONS`) — stationary split-stance lunge with explicit lead-leg selection and `UNSUPPORTED_VARIATION` vs `CANNOT_ASSESS` distinction.
7. **Calf Raise** (`calf_raise`, `REPETITIONS`) — side-view standing calf raise using foot-relative heel elevation (`heelLiftPx / footLengthPx`) with explicit foot-landmark availability checks.
8. **Jumping Jack** (`jumping_jack`, `REPETITIONS`) — front-view bilateral jumping jack requiring coordinated arm elevation and stance-width opening/closing (rejects arm-only and leg-only movements).
9. **Shoulder Press** (`shoulder_press`, `REPETITIONS`) — explicit single-arm standing dumbbell shoulder press using shared elbow angle, upper-arm elevation, and wrist height relative to torso.
10. **Lateral Raise** (`lateral_raise`, `REPETITIONS`) — explicit single-arm standing dumbbell lateral raise in front view using upper-arm abduction relative to torso and soft/straight elbow validation.

> All Batch 1–3 movement and position thresholds are explicitly **provisional engineering defaults** pending physical Android validation. Pose tracking cannot verify dumbbell presence, weight, grip, joint loading, or exercise safety, and no unvalidated biomechanical corrective coaching is enabled.

---

## 📊 Dashboard UI & Real-World Diagnostics

The updated mobile squat dashboard displays:
- **Top Row**: Live `SQUAT STAGE` (`STANDING`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`) with status color dot, `REPETITIONS` count, and `RESET` button.
- **Middle Row (Technique Measurement)**:
  - `TORSO INCLINATION`: Displays current smoothed angle in degrees (e.g. `24°`).
  - View Badge: Displays camera viewpoint pill (`SIDE VIEW` in green, `45° VIEW` in cyan, `FRONT VIEW` in amber warning).
  - Front View Handling: In front view, displays `N/A (Front)` with amber badge indicating sagittal lean is uninterpretable in 2D.
  - Depth Torso Angle: Displays peak inclination captured at squat bottom (e.g. `(Depth: 38°)`).
  - **`DEBUG` Toggle Button (STEP 5.2)**: Toggles an expanded diagnostics card directly in the app:
    - **`ANGLES`**: Raw angle (e.g. `24.3°`) vs. Smoothed angle (e.g. `23.8°`).
    - **`VIEW & RATIO`**: Inferred viewpoint and numerical ratio $R = W/L$ (e.g. `SIDE (R=0.19, src: both)`).
    - **`CONFIDENCE`**: Landmark visibilities for left/right shoulders and hips (`Sh: 96%/94% | Hip: 95%/93%`).
    - **`DIMENSIONS`**: Shoulder width and torso length in Euclidean image pixels (`W: 65px | L: 342px`).
    - **`DIAGNOSTIC`**: Active suppression reason if unreliable (e.g. `⚠️ frontal view: sagittal inclination cannot be measured in 2D`).
    - **`RECORDER & EXPORT` (STEP 5.3)**:
      - `[START REC]` / `[STOP REC (N frames)]`: Opt-in per-frame telemetry recorder (zero raw video stored).
      - `[EXPORT CSV]`: Exports all observations as a standard comma-separated table via native Android share sheet.
      - `[EXPORT JSON]`: Exports all observations with session metadata as formatted JSON.
- **Bottom Row**: Active cycle pill (`REP IN PROGRESS` / `READY TO SQUAT`) and underlying joint angle metrics (`Knee: 110° | Hip: 95°`).
- **HUD Card**: Pose FPS, Inference Latency, Pipeline Latency, Frame Drops, and Staleness watchdog.

---

## 📈 Evidence Collection & Reference Evaluation Workflow (STEP 5.3)

### 1. Opt-In Telemetry Logging (Privacy-Preserving)
- Telemetry recording is **100% opt-in** and strictly logs scalar and enum data points (`timestamp_sec`, `camera_position`, `stage`, `measured_raw_angle`, `measured_smoothed_angle`, `inferred_view`, `actual_view`, `is_reliable`, `ratio`, `reasons`).
- **No camera pixels or video streams are ever persisted to disk or transmitted.**

### 2. Exporting Observations
1. In the app, tap `DEBUG` to expand the diagnostic card.
2. Tap `[START REC]` (indicated with a live red recording indicator).
3. Perform the test movement sequence.
4. Tap `[STOP REC]`.
5. Tap `[EXPORT CSV]` or `[EXPORT JSON]` to share the file or capture it directly via `adb logcat`:
   ```bash
   adb logcat -s ReactNativeJS:V | grep TORSO_OBSERVATION_EXPORT
   ```

### 3. Evaluating Against Ground Truth
Run the Python reference evaluation tool to pair observations with manual video annotations (e.g. Kinovea) or physical inclinometer data:
```bash
python doc/evaluate_reference_measurements.py observations.csv --reference reference_annotations.json
```
> [!NOTE]
> In accordance with Requirement 8, **MAE and RMSE are strictly null when no reference measurements are supplied**. They are only computed on reliable frames with verified ground-truth values.

---

## 📋 Real-World Validation Protocol & Stress Test Cases

For the comprehensive validation protocol, threshold analysis, goniometer/video annotation guidelines, and matrix of 12 real-world stress test cases, see:
👉 [TORSO_VALIDATION_PROTOCOL.md](./TORSO_VALIDATION_PROTOCOL.md)

For the modular multi-exercise push-up position-eligibility gate, stage machine, provisional thresholds, and 2D limitations (STEP 6.1.3), see:
👉 [PUSH_UP_TRACKING.md](./PUSH_UP_TRACKING.md)

For the interactive exercise selector, dynamic dashboard architecture, and telemetry switching behavior (STEP 6.1.4), see:
👉 [EXERCISE_DASHBOARD.md](./EXERCISE_DASHBOARD.md)

For the 10-exercise measurement profiles, repetition performance analyzer, structured feedback rule catalog, and corrective activation policy (STEP 6.3.3), see:
👉 [EXERCISE_MEASUREMENT_AND_FEEDBACK.md](./EXERCISE_MEASUREMENT_AND_FEEDBACK.md)

For the 10-exercise camera positioning profiles, readiness state machine, and provisional framing thresholds (STEP 6.3.4), see:
👉 [CAMERA_READINESS.md](./CAMERA_READINESS.md)

For the 6 guided home-workout program templates, unilateral block scheduling, and ingestion-level readiness gating (STEP 6.3.5), see:
👉 [GUIDED_WORKOUTS.md](./GUIDED_WORKOUTS.md)

For the end-to-end live workout performance analytics pipeline, durable persistence schema, and historical aggregation utilities (STEP 6.3.6), see:
👉 [WORKOUT_PERFORMANCE_ANALYTICS.md](./WORKOUT_PERFORMANCE_ANALYTICS.md)

For the commercial dark-charcoal/lime UI design system, 5-tab navigation, exercise library, and camera lifecycle isolation (STEP 7.1), see:
👉 [COMMERCIAL_UI_ARCHITECTURE.md](./COMMERCIAL_UI_ARCHITECTURE.md)

For the 6-screen first-launch onboarding flow, local `UserProfileRepository`, and Home/Workouts personalization (STEP 7.2), see:
👉 [USER_PROFILES_AND_ONBOARDING.md](./USER_PROFILES_AND_ONBOARDING.md)

For the offline-first Supabase authentication, SQL schema/RLS policies, and cloud sync architecture (STEP 7.3 / 7.3.1 — note: STEP 7.3.2 live backend & device verification is intentionally deferred), see:
👉 [AUTHENTICATION_AND_CLOUD_SYNC.md](./AUTHENTICATION_AND_CLOUD_SYNC.md), [SUPABASE_SETUP.md](./SUPABASE_SETUP.md), and [BACKEND_SECURITY_VERIFICATION.md](./BACKEND_SECURITY_VERIFICATION.md)

For the offline deterministic personalized recommendation engine, weekly training plan generator, progressive overload, and recovery heuristics (STEP 7.4), see:
👉 [PERSONALIZED_RECOMMENDATION_ENGINE.md](./PERSONALIZED_RECOMMENDATION_ENGINE.md)

For the offline advanced progress analytics, personal records, monthly activity calendar, plan adherence, and SVG charts (STEP 7.5), see:
👉 [ADVANCED_PROGRESS_ANALYTICS.md](./ADVANCED_PROGRESS_ANALYTICS.md)

For the offline deterministic rule-based fitnessVision Coach, safety policy, daily/weekly reports, and live cues (STEP 7.6), see:
👉 [INTELLIGENT_FITNESS_COACH.md](./INTELLIGENT_FITNESS_COACH.md)

For the offline gamification system, XP/level rules, 15 achievements, weekly challenges, and milestone celebrations (STEP 7.7), see:
👉 [GAMIFICATION_AND_ACHIEVEMENTS.md](./GAMIFICATION_AND_ACHIEVEMENTS.md)

For the account-isolated local notifications, workout reminders, and historical weekly goal snapshots (STEP 7.8), see:
👉 [NOTIFICATIONS_AND_REMINDERS.md](./NOTIFICATIONS_AND_REMINDERS.md)

For the Free & fitnessVision PRO subscription architecture, RevenueCat v8.9.0 adapter, and offline entitlement policy (STEP 7.9), see:
👉 [SUBSCRIPTIONS_AND_PREMIUM.md](./SUBSCRIPTIONS_AND_PREMIUM.md)

---

## 📱 Physical-Device Testing Protocol

> [!IMPORTANT]
> Automated tests confirm algorithmic parity against the Python reference, but **do not guarantee physical camera performance**. The following checklist must be validated on an actual physical Android phone (`npx expo run:android`).

### 1. Side-Profile View ($90^\circ$ Lateral View — Recommended for Torso Lean)
- [ ] **Turn Sideways**: Turn $90^\circ$ so one side of your body faces the phone.
- [ ] **Viewpoint Badge**: Verify the dashboard displays `SIDE VIEW` in green.
- [ ] **Upright Standing**: Stand upright; verify `TORSO INCLINATION` displays approximately $0^\circ - 8^\circ$.
- [ ] **Descent & Bottom**: Perform a squat; verify the torso inclination angle increases smoothly as your hips push back.
- [ ] **Depth Capture**: Verify `(Depth: XX°)` captures and displays the peak inclination reached at `BOTTOM`.
- [ ] **Ascent & Rep**: Return to standing; verify rep count increments by 1.

### 2. Three-Quarter View ($45^\circ$ Diagonal View)
- [ ] **Angle Positioning**: Stand at a $45^\circ$ angle relative to the phone camera.
- [ ] **Viewpoint Badge**: Verify the dashboard displays `45° VIEW` in cyan.
- [ ] **Measurement**: Verify torso inclination is marked reliable and reflects projected torso inclination.

### 3. Front View ($0^\circ$ Facing Camera — Conservative Rejection)
- [ ] **Face Camera**: Stand directly facing the camera.
- [ ] **Viewpoint Badge**: Verify the dashboard displays `FRONT VIEW` in amber.
- [ ] **Conservative Rejection**: Verify `TORSO INCLINATION` displays `N/A (Front)`.
- [ ] **Squat Execution**: Perform a squat; verify rep counting still functions normally via knee/hip kinematics, while torso lean remains marked `N/A`.

### 4. Tracking Loss & Sensor Recovery
- [ ] **Step Out of Frame**: Step out of camera view while in `DESCENDING`; verify stage drops to `UNKNOWN` within $600\text{ ms}$ and the in-progress rep is safely aborted.
- [ ] **Camera Toggle**: Tap `🔄 Switch Camera`; verify tracking pauses, in-progress movement resets, but previously completed reps remain intact.
- [ ] **Reset Button**: Tap **RESET** on the dashboard; verify repetition count and depth torso angle immediately reset.
- [ ] **App Backgrounding**: Minimize the app during a workout and reopen it; verify camera resumes cleanly without frozen frames or stale overlays.

---

## ⚠️ Documented Limitations & Operational Boundaries

1. **2D Monocular Sagittal Blind Spot**:
   - Monocular 2D vision cannot reconstruct the $Z$-depth vector without multi-view geometry or depth sensors. Therefore, frontal view ($0^\circ$) torso inclination is conservatively rejected to prevent false posture indications.
2. **No Technique Safety Feedback**:
   - Torso inclination measurement reports the quantitative 2D angle of the torso relative to vertical. It does **not** evaluate whether a given torso angle is "good", "bad", or "injurious", as biomechanically appropriate torso inclination varies heavily by squat archetype (e.g. low-bar powerlifting squat vs. high-bar Olympic squat vs. front squat).
3. **Form-Fitting Attire**:
   - Loose clothing can alter the detected position of shoulder and hip joints. Consistent clothing yields the most stable measurements.

---

## 📚 Additional Documentation

- [Exercise Selection & Dynamic Dashboard (STEP 6.1.4)](./EXERCISE_DASHBOARD.md)
- [Workout Session Management, Sets, Rest Timers & Durable Local History (STEP 6.1.5 / 6.1.5a)](./WORKOUT_SESSION_MANAGEMENT.md) — uses `@react-native-async-storage/async-storage@1.23.1` on Android/iOS (requires native development-client rebuild before on-device persistence testing).
- [Generic Exercise Feedback Engine & Real-Time Visual Feedback (STEP 6.1.6)](./EXERCISE_FEEDBACK_ENGINE.md) — modular on-device tracking guidance, workout milestone feedback, and validation-gated framework for future technique rules.
- [Real-Time Voice Feedback Infrastructure (STEP 6.1.7)](./VOICE_FEEDBACK.md) — on-device TTS via `expo-speech@13.0.1` with priority queueing, repetition modes, rest announcements, and persistent voice settings (requires native development-client rebuild).
- [Exercise Recognition Dataset Collection Infrastructure (STEP 6.2.1 / 6.2.1a)](./EXERCISE_RECOGNITION_DATASET.md) — opt-in research pose sequence recorder, durable `expo-file-system@18.0.12` storage, aspect-ratio-corrected preprocessing, versioned file export, and Python validation/splitting utilities (requires native development-client rebuild).
- [Feature Engineering & ML Training Pipeline (STEP 6.2.2)](../doc/exercise_recognition/TRAINING_PIPELINE.md) — isolated Python ML environment (`numpy`, `scikit-learn`, `tensorflow`), temporal windowing, Random Forest baseline, lightweight 1D Temporal CNN, UNKNOWN/abstention evaluation, and Python/TypeScript feature parity.
- [Subscriptions & Premium Architecture (STEP 7.9)](./SUBSCRIPTIONS_AND_PREMIUM.md) — RevenueCat v8.9.0 adapter, bounded 72h offline entitlement verification, Free/Premium feature policy, and account-isolated subscription cache.
- [Commercial UI/UX Polish (STEP 7.10)](./COMMERCIAL_UI_POLISH.md) — design system primitives, demonstration asset manifest, categorized settings, accessibility & lifecycle protections, and production asset checklist.
- [Performance, Reliability & Production Optimization (STEP 7.11)](./PERFORMANCE_AND_RELIABILITY.md) — AI pipeline & React rendering optimizations, dev-only diagnostics, synthetic JS benchmarks (`npm run bench`), storage hardening, and app size audit.
- [Production Readiness Checklist (STEP 7.11 → STEP 8)](./PRODUCTION_READINESS_CHECKLIST.md) — explicit release gates distinguishing automated verification from deferred physical-device, live backend, and store billing checks.
- [Goal-Based Training Programs & Content Organization (STEP 7.10.1)](./GOAL_BASED_PROGRAMS.md) — 8 goal categories, editable 14/28-day schedules, interactive weekly Home calendar, daily workout previews, and account-scoped enrollment persistence.
- [Professional Icon System & Guided Workout Experience (STEP 7.10.2–7.10.3)](./ICON_SYSTEM_AND_JOURNEY.md) — centralized SVG vector icon system (`FitnessVisionIcon`), Program Detail & 14/28-day weekly journey screen, enhanced Daily Workout Preview, and reusable Exercise Detail screens.
