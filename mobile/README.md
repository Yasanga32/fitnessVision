# fitnessVision Mobile — On-Device Pose Tracking & Joint Angles (STEP 4.3)

React Native + TypeScript mobile application running Google's **MediaPipe Pose Landmarker** and real-time **2D Joint Angle Calculations & Smoothing** completely on-device using **React Native VisionCamera v4** frame processors and **New Architecture** TurboModules.

---

## 📱 Features

- **100% On-Device Pose & Angle Estimation**:
  - Runs MediaPipe Tasks Pose Landmarker directly on Android hardware (GPU delegate) without Python backend or cloud servers.
  - Detects 33 body landmarks and calculates **Left/Right Elbow, Knee, and Hip Angles** in real time.
- **Euclidean Pixel Space Angle Math**:
  - Pre-scales normalized coordinates `[0, 1]` by camera frame dimensions `(x * frameWidth, y * frameHeight)` to prevent aspect-ratio skewing.
  - Dot product vector angle calculation: $\theta = \arccos\left(\frac{\mathbf{BA} \cdot \mathbf{BC}}{|\mathbf{BA}| |\mathbf{BC}|}\right)$.
- **5-Point Landmark Reliability Diagnostics**:
  1. All 3 joint landmarks meet `minVisibility >= 0.5` and `minPresence >= 0.5`.
  2. All 3 landmarks reside within the visible camera frame.
  3. Left and right joint vertices do not overlap in 2D space ($< 5\%$ width).
  4. Side-profile far-side occlusion detection (flags hidden far-side limbs when proximal joints collapse).
  5. Severe foreshortening rejection ($< 3\%$ limb length).
- **Temporal Angle Smoothing (EMA)**:
  - Per-joint Exponential Moving Average with $\alpha = 0.45$ (smooths jitter with $< 1.2$ frames latency).
  - Immediate reset on tracking loss or low reliability to prevent stale measurements from carrying over.
- **Screen-Projected Angle Badges**:
  - Dynamically renders styled angle labels beside their corresponding joint vertices.
  - Matches VisionCamera `cover` resize mode and front-camera selfie mirroring.
  - Screen boundary clamping prevents labels from clipping outside the viewport.
- **Performance HUD & Metrics**:
  - Live Pose Inference FPS, Latency (ms), and active angles count (`Active: 6/6`).
  - Active tracking status pill (`TRACKING (6/6 ANGLES)` vs `SEARCHING FOR PERSON...`).
- **Resilient Lifecycle**:
  - Clears pose and smoother state on camera toggling or when backgrounding the app.

---

## 🏗️ Architecture & Modules

```
mobile/
├── assets/
│   └── models/
│       ├── pose_landmarker_lite.task     # MediaPipe Lite pose model (~9 MB, mobile-optimized)
│       └── pose_landmarker_full.task     # MediaPipe Full pose model (~15 MB, high precision)
├── src/
│   ├── components/
│   │   ├── PoseSkeletonOverlay.tsx       # SVG vector skeleton overlay (bones + joints)
│   │   └── PoseAngleLabelsOverlay.tsx    # Clamped, mirrored 2D angle badges overlay
│   ├── constants/
│   │   └── poseConnections.ts            # MediaPipe 33 landmark indices and 35 bone connections
│   ├── hooks/
│   │   ├── usePoseTracker.ts             # MediaPipe frame processor hook, rolling FPS, watchdog
│   │   └── useJointAngles.ts             # Joint angles calculation & temporal smoothing hook
│   ├── types/
│   │   └── pose.ts                       # Landmark and Dims type interfaces
│   └── utils/
│       ├── angles.ts                     # 2D angle math & 5-point reliability diagnostics
│       └── smoothing.ts                  # Per-joint Exponential Moving Average (EMA) smoother
├── __tests__/
│   ├── angles.test.ts                    # Unit tests for angle math, edge cases, and smoother
│   ├── cross_platform_comparison.py      # Generates ground-truth test data from Python prototype
│   ├── cross_platform_comparison.ts      # Validates 100% equivalence between TS and Python
│   └── expected_python_results.json      # Golden test fixtures exported from Python
├── App.tsx                               # Root UI with VisionCamera, HUD, and angle overlays
├── app.json                              # Expo config with New Architecture and MediaPipe plugin
├── babel.config.js                       # Worklets Babel plugin for frame processor
└── package.json                          # Project configuration and test scripts
```

---

## 🧪 Unit Testing & Cross-Platform Verification

The mobile implementation was rigorously tested and verified for **100% mathematical and behavioral equivalence** against the Python prototype (`doc/angles.py` and `doc/smoothing.py`).

### Run Unit Tests
```bash
node --experimental-strip-types mobile/__tests__/angles.test.ts
```
*Tests 45 assertions covering right/straight/acute/zero angles, boundary conditions, low visibility, landmark absence, 5 reliability rules, and smoother lifecycle.*

### Run Cross-Platform Parity Verification
```bash
# 1. Export ground-truth results from Python AI prototype
python mobile/__tests__/cross_platform_comparison.py

# 2. Run TypeScript parity verification
node --experimental-strip-types mobile/__tests__/cross_platform_comparison.ts
```
*Verifies 107 checks across standing, squat bottom, side-profile occluded poses, and multi-frame dynamic squat sequences. All angles match to within $\le 0.0001^\circ$ and all reliability flags match identically.*

---

## ⚙️ Native Android Configuration

1. **New Architecture Enabled (`app.json`)**:
   `"newArchEnabled": true` — enables high-throughput C++ TurboModules and JSI frame processing.
2. **MediaPipe Asset Bundling (`app.json`)**:
   `react-native-mediapipe-posedetection` config plugin automatically copies models to `android/app/src/main/assets/`.
3. **Worklets Compiler Plugin (`babel.config.js`)**:
   `['react-native-worklets-core/plugin']` — compiles frame processor worklets.

---

## 🚀 Running on a Physical Android Phone

### Step 1: Install Dependencies
```bash
cd mobile
npm install
```

### Step 2: Verify Connected Phone
```bash
adb devices
```
*Ensure USB debugging is enabled on your device.*

### Step 3: Run the Development Build
```bash
npx expo run:android
```

### Alternative: Cloud Build with EAS (No Local Android Studio)
```bash
npm install -g eas-cli
eas login
eas build --platform android --profile development
```
Install the generated `.apk` onto your phone, then start Metro:
```bash
npx expo start --dev-client
```

---

## 📋 Testing Verification Checklist

1. **Permission**: Grant camera permission on the first launch.
2. **Pose & Skeleton**: Stand so your full body is visible. Green joints and cyan bones follow your limbs.
3. **Angle Badges**:
   - `L-Elb` / `R-Elb`: Bend your elbows from straight ($180^\circ$) to a right angle ($90^\circ$). Observe smooth continuous updates near the elbows.
   - `L-Hip` / `R-Hip`: Perform a slight squat or bend at the hips; observe hip angle decreasing smoothly from $\approx 175^\circ$ to $\approx 90^\circ$.
   - `L-Knee` / `R-Knee`: Squat down; observe knee angle decreasing smoothly from $\approx 178^\circ$ to $\approx 85^\circ$.
4. **Mirroring & Front/Back Switching**:
   - On the front camera, lifting your physical right arm updates the badge on screen right.
   - Tap `🔄 Switch Camera` to verify rear camera tracking.
5. **Occlusion & Reliability**:
   - Turn sideways or move an arm behind your back.
   - Occluded far-side angles and labels are cleanly hidden, and their smoothed values are reset immediately to prevent stale readings.
