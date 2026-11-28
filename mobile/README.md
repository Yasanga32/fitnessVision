# fitnessVision Mobile — Camera Prototype (STEP 4.1)

React Native + TypeScript + Expo Development Client camera prototype using **React Native VisionCamera**.

---

## 📱 Features

- **Front-Camera Preview**: Default mirrored front-facing camera preview designed for fitness pose tracking.
- **Front/Back Camera Toggle**: Smooth switching between front and back camera sensors.
- **Permission Lifecycle Handling**:
  - Automatically requests `android.permission.CAMERA` on startup.
  - Graceful fallback screen with retry button if permission is denied.
  - Clear guidance if permissions are permanently denied in Android settings.
- **Device Availability Fallback**:
  - Displays user-friendly fallback if no camera hardware is detected (e.g. on unconfigured emulators).
- **Foreground/Background Management**:
  - Pauses camera session when the app enters the background to conserve battery and hardware resources.
- **Modern Minimal UI**:
  - Fullscreen camera preview with dark HUD overlay, camera indicator, and floating switch button.

---

## ⚠️ Important Native Module Note

`react-native-vision-camera` contains custom native C++/Android (Camera2/NDK) code and **cannot run inside the generic Expo Go app**. It requires an **Expo Development Build** (`expo-dev-client`), which bundles the native VisionCamera library into a custom development APK.

---

## 🛠️ Prerequisites

1. **Node.js** (v18+ or v20+) and **npm**
2. For testing on a physical Android device:
   - **Android phone** running Android 8.0+ (API 26+)
   - **USB Cable** with USB Debugging enabled (`Settings > Developer options > USB debugging`)
   - **Android SDK & ADB** (part of Android Studio or Android Commandline Tools)

---

## 🚀 Running on a Physical Android Phone

### Step 1: Install Dependencies
Open terminal in the `mobile` directory:
```bash
cd mobile
npm install
```

### Step 2: Connect Your Android Device
1. Connect your Android phone to your PC via USB.
2. Confirm the RSA debugging prompt on your phone screen.
3. Verify connection in terminal:
```bash
adb devices
```
*(Your phone should be listed with `device` status).*

### Step 3: Run the Development Build
Execute Expo's native run command:
```bash
npx expo run:android
```
What this does:
1. Generates the native Android project via Expo prebuild with `android.permission.CAMERA` and VisionCamera plugins.
2. Compiles the custom native development build APK using Gradle.
3. Automatically installs the APK onto your connected phone.
4. Starts the Metro development server.

---

## ☁️ Alternative: Build APK with EAS (No Local Android Studio)

If you don't have Android Studio installed locally, you can create a development build in the Expo cloud:

1. Install EAS CLI:
```bash
npm install -g eas-cli
```
2. Log in and configure:
```bash
eas login
eas build:configure
```
3. Trigger development build:
```bash
eas build --platform android --profile development
```
4. Download the generated `.apk` link directly onto your Android phone and install it.
5. Start Metro bundler on your PC:
```bash
npx expo start --dev-client
```
6. Open the installed **fitnessVision** app on your phone and tap your local computer or scan the QR code to connect.

---

## 🧪 How to Test

1. **Initial Launch & Permission Prompt:**
   - Launch the app. An Android system dialog will prompt: *"Allow fitnessVision to take pictures and record video?"*.
   - Tap **"While using the app"**.
2. **Front Camera Verification:**
   - The screen will transition to the fullscreen front-facing camera preview.
   - The top header will show: `fitnessVision | FRONT CAMERA` with a green indicator.
3. **Switch to Back Camera:**
   - Tap the bottom button: **`🔄 Switch to Back Camera`**.
   - The preview switches seamlessly to the rear camera sensor, and the header badge updates to `BACK CAMERA`.
4. **Switch Back to Front Camera:**
   - Tap the button again: **`🔄 Switch to Front Camera`**.
   - Preview returns to the front camera.
5. **Testing Permission Denied Fallback:**
   - Go to Android Settings > Apps > fitnessVision > Permissions > Camera > Deny.
   - Switch back to the app: verify the clean fallback screen appears with the **"Grant Camera Permission"** button and manual settings guide.
