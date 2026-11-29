# fitnessVision Mobile — On-Device AI Pipeline Validation & Testing (STEP 4.5)

React Native + TypeScript mobile application running Google's **MediaPipe Pose Landmarker**, **2D Joint Angle Calculations**, **Squat Movement State Machine**, and **Repetition Counter** completely on-device using **React Native VisionCamera v4** frame processors and **New Architecture** TurboModules.

---

## 📱 System Pipeline Overview

```mermaid
flowchart LR
    A[Camera Frame] -->|C++ Worklet| B[MediaPipe Landmarker]
    B -->|33 Landmarks| C[usePoseTracker]
    C -->|Projected Coords| D[PoseSkeletonOverlay]
    C -->|Normalized LMs| E[useJointAngles]
    E -->|Angle Math + EMA| F[PoseAngleLabelsOverlay]
    E -->|Reliable Angles| G[useSquatTracker]
    G -->|State Machine| H[SquatStageDetector]
    H -->|Stage Updates| I[SquatRepCounter]
    I -->|Reps & State| J[SquatDashboardOverlay]
```

1. **Hardware Capture**: VisionCamera v4 delivers native frames to the worklet frame processor.
2. **On-Device ML**: MediaPipe Tasks Pose Landmarker runs locally via GPU delegate (zero-copy TurboModule).
3. **Skeleton Rendering**: Vector SVG renders 35 anatomical connections and 33 joints with $\ge 0.5$ visibility filtering, portrait aspect-ratio scaling, and front-camera mirroring.
4. **2D Joint Angle Math**: Pre-scales coordinates to Euclidean pixel space $(x \cdot W, y \cdot H)$ to eliminate aspect-ratio skewing; calculates 6 angles (`L/R Elbow`, `L/R Knee`, `L/R Hip`).
5. **5-Point Reliability Diagnostics**: Rejects measurements on low confidence, out-of-frame extrapolation, left/right vertex overlap ($< 5\%$), side-view far-side occlusion ($< 6\%$), or foreshortening ($< 3\%$).
6. **Temporal Angle Smoothing**: Per-joint Exponential Moving Average ($\alpha = 0.45$) with zero-lag reset on tracking loss.
7. **Squat State Machine**: Classifies stages (`STANDING`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`) using a $10^\circ$ hysteresis band, velocity lookback ($100\text{ms}$), and $0.10\text{s}$ debounce.
8. **Repetition Counter**: Strict sequential validator counting exactly one rep upon complete return from `ASCENDING` into `STANDING`.
9. **Interactive Dashboard**: Displays live stage, repetition count, cycle status, performance diagnostics, and an instant **Reset Reps** button.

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
| **Total Automated Assertions** | — | **3,027** | **100% PASS** | Zero failures across all suites |

### Running the Automated Tests
```bash
# In the mobile directory:
node --experimental-strip-types __tests__/angles.test.ts
node --experimental-strip-types __tests__/cross_platform_comparison.ts
node --experimental-strip-types __tests__/squat.test.ts
node --experimental-strip-types __tests__/compare_squat_with_python.ts
```

---

## 📊 Lightweight Pipeline Diagnostics

The mobile interface includes a live performance diagnostics HUD displaying real-time system metrics:

- **`POSE FPS`**: Real-time rolling frame rate of on-device pose inference (measured over a 1000ms window; target: 20–30 FPS).
- **`INFERENCE`**: Native C++/GPU inference execution time in milliseconds (typically 15–35 ms).
- **`PIPELINE`**: JavaScript processing time for joint angles, reliability filtering, smoothing, and state machine updates (typically $< 1.5\text{ ms}$).
- **`DROPS`**: Cumulative count of dropped or delayed frame intervals ($\Delta t > 66\text{ ms}$).
- **`STALE`**: Visual status warning if no new frame is processed within $300\text{ ms}$.

---

## 📱 Physical-Device Testing Protocol

> [!IMPORTANT]
> Automated tests confirm algorithmic parity against the Python reference, but **do not guarantee physical camera performance**. The following checklist must be validated on an actual physical Android phone (`npx expo run:android`).

### 1. Front View ($0^\circ$ Facing Camera)
- [ ] **Full Body In Frame**: Stand $2.0 - 2.5\text{ m}$ away so head, hips, knees, and ankles are clearly visible.
- [ ] **Initial Stage**: Verify status shows `SQUAT STAGE: STANDING` in green and `READY TO SQUAT`.
- [ ] **Descent**: Squat down smoothly; verify stage switches to `DESCENDING` (cyan) and `REP IN PROGRESS`.
- [ ] **Bottom**: Lower until knees flex past $115^\circ$; verify stage switches to `BOTTOM` (yellow).
- [ ] **Ascent**: Rise upward; verify stage switches to `ASCENDING` (lime).
- [ ] **Completion**: Return to full upright standing; verify stage returns to `STANDING` and **REPETITIONS increments by 1**.
- [ ] **Continuous Reps**: Perform 3 consecutive squats without pausing; verify reps count $1 \to 2 \to 3$ without skipped or duplicate counts.

### 2. Side-Profile View ($90^\circ$ Lateral View)
- [ ] **Turn Sideways**: Turn $90^\circ$ so one side of your body faces the camera.
- [ ] **Far-Side Occlusion**: Verify that the occluded far-side limb joints are rejected by the 5-point reliability diagnostics (`far-side occluded` / `low visibility`).
- [ ] **Single-Side Tracking**: Verify the dashboard shows `source: left` or `source: right` and successfully completes rep counts using the near side.

### 3. Three-Quarter View ($45^\circ$ Diagonal View)
- [ ] **Angle Positioning**: Stand at a $45^\circ$ angle relative to the phone camera.
- [ ] **Both Limbs Tracked**: Verify both knees and hips maintain sufficient visibility ($\ge 0.5$) and do not falsely trigger vertex overlap.
- [ ] **Rep Counting**: Verify full squats count accurately from the $45^\circ$ perspective.

### 4. Movement Variations & Partial Reps
- [ ] **Partial Squats (Shallow Dip)**: Squat down to roughly $135^\circ$ (knee exit threshold) and return to standing without reaching $115^\circ$; verify rep count **does NOT increment**.
- [ ] **Slow Controlled Rep**: Squat down very slowly ($> 2.5\text{ s}$ descent); verify `slowTransitionMarginDeg` ($8^\circ$) maintains tracking without dropping to `UNKNOWN`.
- [ ] **Quick Pause at Bottom**: Hold the bottom position for 2 seconds; verify the counter stays in `BOTTOM` without jumping or flickering.

### 5. Interruption, Reset & Lifecycle Handling
- [ ] **Step Out of Frame**: Step out of camera view while in `DESCENDING`; verify stage drops to `UNKNOWN` within $600\text{ ms}$ and the in-progress rep is safely aborted.
- [ ] **Camera Toggle**: Tap `🔄 Switch Camera`; verify tracking pauses, in-progress movement resets, but previously completed reps remain intact.
- [ ] **Reset Button**: Tap **RESET** on the dashboard; verify the repetition count immediately resets to 0.
- [ ] **App Backgrounding**: Minimize the app during a workout and reopen it; verify camera resumes cleanly without frozen frames or stale overlays.

---

## ⚠️ Documented Limitations & Operational Boundaries

1. **2D Monocular Foreshortening**:
   - In pure 2D monocular vision, limbs pointing directly toward or away from the camera appear compressed in screen space. The 5-point reliability diagnostics safely reject severely foreshortened limbs ($< 3\%$ width), but tracking accuracy is highest when limbs move parallel to the camera sensor plane.
2. **Extreme Baggy Clothing**:
   - Loose or oversized sweatpants can obscure knee and hip joints, lowering MediaPipe's landmark detection confidence below the $0.5$ threshold. Form-fitting athletic wear provides optimal landmark stability.
3. **Low-Light Sensor Noise**:
   - In dim environments, camera sensor noise increases landmark jitter and reduces detection confidence. The pipeline's EMA smoothing ($\alpha = 0.45$) mitigates high-frequency noise, but adequate lighting is required for consistent landmark tracking.
4. **No Technique Safety Feedback**:
   - The current pipeline strictly verifies kinematic range-of-motion phase transitions (`STANDING -> DESCENDING -> BOTTOM -> ASCENDING -> STANDING`). It does **not** evaluate knee valgus (knees caving in), lumbar flexion (rounded back), or depth safety. Repetition counts reflect completed movement cycles, not exercise safety.
