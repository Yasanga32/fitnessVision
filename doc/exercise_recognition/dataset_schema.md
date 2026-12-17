# Exercise Recognition Dataset Schema (`v1.0.0`)

- **Labels**: `squat`, `bicep_curl`, `push_up`, `unknown` (operator-assigned ground truth only; never inferred from heuristic trackers).
- **Tracking Status**: `TRACKING`, `NO_POSE`, `TRACKING_LOST`, `STALE` (explicitly separate from `label === "unknown"`).
- **Missing Values**: Explicit JSON `null` (or empty CSV cell); never zero-filled.
- **Coordinates**: MediaPipe 33 pose landmarks with `x` normalized by frame width `W`, `y` normalized by frame height `H` (top-left origin, X right, Y down; valid out-of-`[0,1]` values preserved), and `z` representing MediaPipe relative depth (roughly same scale as `x`, may be negative, **not** physical meters). Accompanied by explicit `frameWidth`, `frameHeight`, `isMirrored`, and `cameraPosition` metadata.
- **Aspect-Ratio Normalization**: Preprocessing projects `(x, y, z)` to common pixel space `(x*W, y*H, z*W)` before body-relative centering and isotropic scaling so portrait and landscape frames yield identical normalized geometry.
- **Subject Separation**: All recordings from the same pseudonymous `participantId` must remain in a single split (`train`, `val`, or `test`).
- **Synthetic Identification**: Every synthetic test fixture is tagged `isSynthetic: true` and excluded from real-world split planning by default.
