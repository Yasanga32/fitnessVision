# Intelligent Camera Positioning & Workout Readiness (STEP 6.3.4)

## Overview

`CameraReadinessEngine` (`src/camera/cameraReadinessEngine.ts`) provides real-time pre-exercise camera setup guidance and in-workout recovery checks across all **10 implemented exercises**, reusing the existing MediaPipe Pose Landmarker pipeline without duplicating inference.

## Readiness States

1. `NO_PERSON_DETECTED` — No valid pose detected in frame.
2. `REQUIRED_LANDMARKS_MISSING` — One or more required landmarks for the active exercise (and selected side) are occluded, out of frame, or below visibility/presence thresholds.
3. `BODY_FRAMING_INSUFFICIENT` — Required landmarks appear too small (`< minRequiredSpanRatio`) or too close to the frame border (`< minEdgeMarginRatio`).
4. `CAMERA_VIEW_UNSUITABLE` — Detected camera viewpoint does not match the exercise's acceptable views (only evaluated when `detectedCameraView !== UNKNOWN`).
5. `TRACKING_UNSTABLE` — Stale frames, mismatched `trackerGeneration`, or lost tracking.
6. `STABILIZING` — All positioning checks passed; holding steady for `stabilizationDurationMs`.
7. `READY` — Camera setup stable and ready to begin tracking.

## Provisional Default Thresholds

- `minVisibility`: `0.50`, `minPresence`: `0.50`
- `stabilizationDurationMs`: `800ms`
- `stateChangeDebounceMs`: `300ms` (hysteresis against single-frame flicker)
- `maxStaleGapMs`: `750ms`
- Framing span ratios: `0.14–0.92` for `UPPER_BODY` exercises (`bicep_curl`, `shoulder_press`, `lateral_raise` — full-body framing is **not** required); `0.20–0.95` for full-body, floor, and foot-profile exercises; `minEdgeMarginRatio`: `0.02`.

## Limitations

- Camera readiness assesses 2D landmark visibility, projected framing, and approximate camera viewpoint only.
- It does **not** infer exact physical camera distance, height, or tilt angle, and does **not** guarantee correct or safe exercise technique.
- Repetitions and plank hold duration are paused during pre-exercise setup, countdown, and unrecovered tracking interruptions; ordinary workout rest periods do not require camera readiness.
