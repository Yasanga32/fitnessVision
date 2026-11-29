# fitnessVision Mobile — On-Device MediaPipe Pose Tracking (STEP 4.2)

React Native + TypeScript mobile application running Google's **MediaPipe Pose Landmarker** completely on-device using **React Native VisionCamera v4** frame processors and **New Architecture** TurboModules.

---

## 📱 Features

- **100% On-Device Pose Estimation**:
  - Runs MediaPipe Tasks Pose Landmarker directly on the Android hardware (CPU/GPU) without a cloud server or Python backend.
  - Detects a single person's **33 body landmarks** in real time from live camera frames.
- **Real-Time Skeleton Vector Overlay**:
  - Smooth 2D skeletal rendering using `react-native-svg`.
  - Renders 35 anatomical bones (cyan) and 33 joints (green with white borders).
  - Landmark visibility and presence filtering (`>= 0.5`) to eliminate hallucinated joints.
  - Major joints (shoulders, elbows, wrists, hips, knees, ankles) are visually highlighted for fitness monitoring.
- **Coordinate & Aspect Ratio Alignment**:
  - Mathematically maps normalized `[0, 1]` landmark coordinates to the phone screen using `cover` resize mode.
  - Automatically mirrors horizontal coordinates for the front-facing selfie camera.
  - Sensor orientation compensation for portrait and landscape views.
- **Performance HUD & Metrics**:
  - Displays real-time **Pose Inference FPS** (rolling 1-second window).
  - Displays **Inference Latency** in milliseconds (e.g. `18 ms`).
  - Active tracking status pill (`POSE TRACKING ACTIVE` vs `SEARCHING FOR PERSON...`).
- **Interruption & Tracking Loss Handling**:
  - Automatic 600ms watchdog clears stale skeleton overlays when the user steps out of frame.
  - Resets tracking state when toggling cameras or backgrounding the application.
  - Preserves front/back camera switching and camera permission workflows.

---

## 🏗️ Architecture & Modules

```
mobile/
├── assets/
│   └── models/
│       ├── pose_landmarker_lite.task   # MediaPipe Lite pose model (~9 MB, optimized for mobile)
│       └── pose_landmarker_full.task   # MediaPipe Full pose model (~15 MB, high precision)
├── src/
│   ├── components/
│   │   └── PoseSkeletonOverlay.tsx     # SVG skeleton overlay with coordinate projection & filtering
│   ├── constants/
│   │   └── poseConnections.ts          # 33 MediaPipe landmark indices and 35 bone connections
│   └── hooks/
│       └── usePoseTracker.ts           # MediaPipe hook wrapper, rolling FPS, watchdog, latency
├── App.tsx                             # Root UI with VisionCamera, HUD metrics, and camera switcher
├── app.json                            # Expo config with New Architecture and MediaPipe asset plugin
├── babel.config.js                     # Babel configuration with react-native-worklets-core plugin
└── package.json                        # Dependencies (VisionCamera, MediaPipe, Worklets, SVG)
```

---

## ⚙️ Native Android Configuration Changes

To achieve 15–30+ FPS real-time on-device ML pose estimation without UI frame drops, the following native configurations are set:

1. **New Architecture Enabled (`app.json`)**:
   ```json
   {
     "expo": {
       "newArchEnabled": true
     }
   }
   ```
   *Enables React Native TurboModules and JSI (JavaScript Interface) required by `react-native-mediapipe-posedetection` for zero-copy memory transfers between the camera hardware and the ML engine.*

2. **Model Asset Bundling Plugin (`app.json`)**:
   ```json
   "plugins": [
     [
       "react-native-mediapipe-posedetection",
       { "assetsPaths": ["./assets/models/"] }
     ]
   ]
   ```
   *Automatically bundles `pose_landmarker_lite.task` into `android/app/src/main/assets/` during `npx expo prebuild` so MediaPipe can access the model directly from Android asset storage.*

3. **Babel Worklets Plugin (`babel.config.js`)**:
   ```javascript
   module.exports = function (api) {
     api.cache(true);
     return {
       presets: ['babel-preset-expo'],
       plugins: [['react-native-worklets-core/plugin']],
     };
   };
   ```
   *Compiles VisionCamera frame processor worklets to run ML detection on a high-priority background native thread.*

---

## 🛠️ Prerequisites

1. **Node.js** (v18+ or v20+) and **npm**
2. **Physical Android Device**:
   - Running Android 8.0+ (API 26+)
   - Developer Options and USB Debugging enabled (`Settings > Developer options > USB debugging`)
   - USB cable connected to development PC
3. **Android SDK & ADB**:
   - Installed via Android Studio (`platform-tools` in PATH).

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
*Your phone should be listed with `device` status.*

### Step 3: Run the Development Build
```bash
npx expo run:android
```
What this does:
1. Executes `expo prebuild`, copying `pose_landmarker_lite.task` to `android/app/src/main/assets/`.
2. Compiles the native APK with C++ TurboModules and GPU delegates via Gradle.
3. Automatically installs the APK on your connected Android phone.
4. Starts the Metro bundler.

---

## ☁️ Alternative: Build APK with EAS (Cloud Build)

If you don't have Android Studio or Gradle installed locally:

```bash
# 1. Install EAS CLI
npm install -g eas-cli

# 2. Login to Expo
eas login

# 3. Build debug APK in the cloud
eas build --platform android --profile development
```

Download the resulting `.apk` onto your Android phone, install it, and start Metro:
```bash
npx expo start --dev-client
```

---

## 🧪 Testing Verification Checklist

1. **Permission Check**: Launch app. Grant camera permission when prompted.
2. **Pose Detection**:
   - Stand back so your upper body or full body is visible in the camera frame.
   - The status pill should turn green: `POSE TRACKING ACTIVE`.
   - The cyan skeleton connections and green joint dots should track your body movements smoothly.
3. **Visibility & Presence Check**:
   - Move an arm behind your back or step partially out of frame.
   - Occluded joints with visibility < 0.5 disappear automatically without drawing distorted lines across the screen.
4. **Camera Mirroring & Switching**:
   - On the front camera, lifting your physical right hand moves the right side of the screen (mirror mode).
   - Tap `🔄 Switch to Back Camera`. Point it at a friend or mirror. Verification confirms tracking works equally well on the rear camera.
5. **Performance Testing**:
   - Verify the HUD shows `Pose FPS` (typically 20–30 FPS on modern Android devices) and `Latency` (typically 15–35 ms with GPU delegate).
