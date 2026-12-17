# Exercise Recognition Dataset Schema (`v1.0.0`)

- **Labels**: `squat`, `bicep_curl`, `push_up`, `unknown` (operator-assigned ground truth only; never inferred from heuristic trackers).
- **Tracking Status**: `TRACKING`, `NO_POSE`, `TRACKING_LOST`, `STALE` (explicitly separate from `label === "unknown"`).
- **Missing Values**: Explicit JSON `null` (or empty CSV cell); never zero-filled.
- **Coordinates**: MediaPipe 33 pose landmarks normalized `[0, 1]`, top-left origin, X right, Y down, accompanied by explicit `isMirrored` and `cameraPosition` metadata.
- **Subject Separation**: All recordings from the same pseudonymous `participantId` must remain in a single split (`train`, `val`, or `test`).
- **Synthetic Identification**: Every synthetic test fixture is tagged `isSynthetic: true` and excluded from real-world split planning by default.
