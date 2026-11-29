# fitnessVision — Real-World Torso Inclination Validation Protocol (STEP 5.2)

This document establishes the structured validation protocol, theoretical threshold review, test case matrix, and ground-truth comparison methodology for the on-device 2D Torso Inclination Measurement and Viewpoint Classification pipeline.

---

## 1. Critical Review of Camera-View Classification Thresholds & Heuristic Limitations

The current on-device pipeline classifies viewpoint using the 2D anatomical ratio $R$:
$$R = \frac{W_{\text{shoulder\_px}}}{L_{\text{torso\_px}}} = \frac{\|\mathbf{P}_{\text{left\_shoulder}} - \mathbf{P}_{\text{right\_shoulder}}\|}{\|\mathbf{P}_{\text{shoulder\_mid}} - \mathbf{P}_{\text{hip\_mid}}\|}$$

Current heuristic cutoffs:
- **`SIDE` View ($\approx 90^\circ$)**: $R < 0.28 \implies$ **RELIABLE** (sagittal plane aligned with camera sensor).
- **`THREE_QUARTER` View ($\approx 45^\circ$)**: $0.28 \le R < 0.65 \implies$ **RELIABLE** (projected lean visible in 2D).
- **`FRONT` View ($\approx 0^\circ$)**: $R \ge 0.65 \implies$ **UNRELIABLE** (sagittal lean is orthogonal to camera sensor along $Z$).

### Identified Real-World Limitations

1. **Anthropometric Shoulder-to-Torso Ratio Variance**:
   - Across human populations, the biacromial diameter (shoulder width) relative to suprasternale-symphysion distance (torso length) varies substantially ($0.32$ to $0.52$).
   - A broad-shouldered powerlifter may exhibit an anatomical frontal ratio $R > 0.85$ and a $45^\circ$ ratio $R \approx 0.60$, whereas a narrow-shouldered or long-torso individual might exhibit a frontal ratio $R \approx 0.62$, dangerously close to the $0.65$ threshold.
2. **Camera Pitch Tilt & Vertical Elevation**:
   - If the smartphone is placed on the gym floor propped against a water bottle (upward pitch $+15^\circ$ to $+20^\circ$), the vertical torso length $L$ is foreshortened by $\cos(\alpha_{\text{pitch}})$, inflating the ratio $R$ by $10–18\%$. This can cause a $45^\circ$ view to prematurely trip the `FRONT` rejection threshold.
   - Conversely, mounting the camera above head height looking downward foreshortens shoulder distance relative to hips.
3. **Dynamic Foreshortening During Forward Lean**:
   - When an athlete hinges forward at the hips during a squat, their torso tilts. In a $45^\circ$ viewpoint, the forward movement foreshortens the torso length in 2D, causing $R$ to increase dynamically from standing to bottom.
4. **Boundary Jitter Without View Hysteresis**:
   - Near the threshold boundaries ($R \approx 0.28$ or $R \approx 0.65$), sub-pixel MediaPipe landmark jitter can cause rapid frame-to-frame switching between `SIDE` and `THREE_QUARTER` without temporal smoothing or hysteresis on the viewpoint state.
5. **Monocular 2D Sagittal Ambiguity**:
   - Monocular 2D tracking cannot distinguish a $75^\circ$ viewpoint from a true $90^\circ$ lateral viewpoint. A $15^\circ$ yaw rotation reduces measured forward lean by $\cos(15^\circ) \approx 0.966$ (a $3.4\%$ angular underestimation).

---

## 2. Structured 3-Perspective Validation Protocol

### A. Environment & Hardware Setup
- **Camera Device**: Mid-range Android smartphone running React Native VisionCamera v4 at $720\text{p} \ge 24\text{ FPS}$.
- **Mounting**: Rigid tripod at chest/navel height ($0.9 - 1.1\text{ m}$ off floor), true vertical tilt ($0^\circ$ pitch, verified by bubble level).
- **Subject Distance**: $2.2 - 2.6\text{ m}$ (ensures full head-to-toe tracking in 9:16 portrait frame).
- **Lighting**: Even ambient room light $\ge 300\text{ lux}$ without direct sunlight backlighting behind the subject.

### B. Ground-Truth Reference Measurement Instrumentation
Reference angles are collected using two concurrent modalities:
1. **Physical Digital Inclinometer / Goniometer**:
   - Attached to the lateral ribcage/torso along the mid-axillary line between the greater trochanter and the acromion process.
2. **High-Precision 2D Video Kinematic Annotation (Kinovea / Blender Tracker)**:
   - Synchronized lateral video calibrated with spatial markers placed on anatomical landmarks:
     - Acromion process (Shoulder vertex)
     - Greater trochanter (Hip vertex)
   - Angle measured between the acromion-to-trochanter vector and the calibrated gravitational vertical plumb line.

### C. Validation Execution Matrix

| Viewpoint | Intended Perspective | Subject Action | Target Ground-Truth Hold | Evaluation Criteria |
| :--- | :--- | :--- | :--- | :--- |
| **Protocol 1** | Pure Lateral ($90^\circ$ Side) | Upright Standing | $0^\circ \pm 3^\circ$ | View: `SIDE`, Reliable: `true`, Error: $\le 2.0^\circ$ |
| **Protocol 2** | Pure Lateral ($90^\circ$ Side) | Static Hip Hinge | $20^\circ \pm 2^\circ$ | View: `SIDE`, Reliable: `true`, Error: $\le 2.5^\circ$ |
| **Protocol 3** | Pure Lateral ($90^\circ$ Side) | Static Deep Squat Bottom | $40^\circ \pm 3^\circ$ | View: `SIDE`, Reliable: `true`, Error: $\le 3.5^\circ$ |
| **Protocol 4** | Pure Lateral ($90^\circ$ Side) | 5 Continuous Dynamic Squats | Dynamic $0^\circ \to 45^\circ \to 0^\circ$ | Stage transitions smooth, Jitter $\le 1.0^\circ/\text{frame}$ |
| **Protocol 5** | Three-Quarter ($45^\circ$ Diagonal) | Upright Standing | $0^\circ \pm 3^\circ$ | View: `THREE_QUARTER`, Reliable: `true` |
| **Protocol 6** | Three-Quarter ($45^\circ$ Diagonal) | Static Squat Bottom | Projected $25^\circ - 35^\circ$ | View: `THREE_QUARTER`, Reliable: `true` |
| **Protocol 7** | Direct Frontal ($0^\circ$ Facing) | Upright Standing | $0^\circ$ | View: `FRONT`, Reliable: `false`, UI: `N/A (Front)` |
| **Protocol 8** | Direct Frontal ($0^\circ$ Facing) | Deep Squat Cycle | Full Squat | View: `FRONT`, Reliable: `false`, Rep counts: **PASS** |

---

## 3. Stress Test Cases Matrix (12 Edge Conditions)

| ID | Category | Scenario Description | Expected Pipeline Behavior |
| :--- | :--- | :--- | :--- |
| **TC-01** | **Baseline** | Side view, fitted athletic clothing, $400\text{ lux}$ indoor light. | `SIDE`, $\text{MAE} \le 2.0^\circ$, zero dropped frames. |
| **TC-02** | **Pitch Tilt** | Phone on floor tilted $+20^\circ$ upward looking at subject. | Ratio increases $\approx 15\%$; must not falsely trip `FRONT` in side view. |
| **TC-03** | **Elevation** | Phone mounted at $1.8\text{ m}$ tilted $-15^\circ$ downward. | Stable angle within $\le 3.0^\circ$ of ground truth. |
| **TC-04** | **Proportions** | Broad shoulders, short torso ($W/L = 0.95$ in front). | `FRONT` detected reliably; in $45^\circ$ view ratio stays $< 0.65$. |
| **TC-05** | **Proportions** | Narrow shoulders, long torso ($W/L = 0.52$ in front). | View classification test: must reject or warn if approaching $0.65$. |
| **TC-06** | **Low Light** | Dim lighting ($< 60\text{ lux}$), high image sensor noise. | Confidence check: if vis $< 0.5$, reject with `low visibility`. |
| **TC-07** | **Backlight** | Direct window glare behind subject creating dark silhouette. | MediaPipe landmark degradation handled safely by confidence filter. |
| **TC-08** | **Clothing** | Oversized hoodie and baggy sweatpants. | Landmark variance assessed; smoothed angle dampens flutter. |
| **TC-09** | **Arm Pose** | Arms crossed over chest (hands on opposite shoulders). | Acromion landmarks must remain tracked within $\le 3.5^\circ$. |
| **TC-10** | **Arm Pose** | Hands clasped behind head (prisoner squat). | Torso vector unobstructed; ratio remains stable. |
| **TC-11** | **Occlusion** | Squat rack upright pole partially obstructing far shoulder. | Single-side visibility fallback activates (`source: near side`). |
| **TC-12** | **Drift** | User begins at $85^\circ$ and rotates to $70^\circ$ during a 10-rep set. | View remains `SIDE` or transitions smoothly to `THREE_QUARTER`. |

---

## 4. Acceptance Criteria & Target Validation Metrics

When evaluating observation logs against synchronized ground truth:
1. **Mean Absolute Error (MAE)**:
   $$\text{MAE} \le 3.5^\circ \quad (\text{in Side View } 90^\circ)$$
2. **Root Mean Square Error (RMSE)**:
   $$\text{RMSE} \le 4.5^\circ$$
3. **Frontal View Rejection Rate**:
   $$\text{Rejection Rate} = 100.0\% \quad (\text{Zero false-reliable ratings when facing camera})$$
4. **Stage Stability (Mean Frame Jitter)**:
   $$\text{Mean Jitter} \le 1.0^\circ / \text{frame} \quad (\text{during static holds in } \text{STANDING} \text{ and } \text{BOTTOM})$$
5. **Repetition Counting Independence**:
   - Suppressing torso measurement in Front View or under tracking loss must **never** prevent valid squat movement stage detection or repetition counting.

---

## 5. Physical-Device Evidence Collection & Observation Recording (STEP 5.3)

### A. Telemetry Recording & Privacy Safeguard
The mobile app incorporates an opt-in observation recorder (`TorsoObservationRecorder`) that logs per-frame algorithmic telemetry directly on the device:
- **Zero Raw Video Storage**: No camera frames, image pixels, video files, or audio buffers are captured or stored to disk.
- **Strictly Opt-in**: Telemetry recording only activates when the user explicitly taps `[START REC]` within the diagnostic UI.
- **Minimal Overhead**: Logs lightweight scalar numbers and enum strings in-memory.

### B. Observation Data Schema
Each recorded frame exports the following 13 data points:

| Column Name | Type | Description |
| :--- | :--- | :--- |
| `frame_id` | integer | Incremental session frame counter ($1, 2, 3, \dots$) |
| `timestamp_sec` | float | Elapsed session time in seconds ($0.000, 0.033, \dots$) |
| `camera_position` | string | Active camera sensor (`front` or `back`) |
| `stage` | string | Current squat stage (`STANDING`, `DESCENDING`, `BOTTOM`, `ASCENDING`, `UNKNOWN`) |
| `measured_raw_angle` | float \| null | Instantaneous 2D torso inclination relative to vertical |
| `measured_smoothed_angle` | float \| null | EMA-smoothed torso inclination ($\alpha = 0.45$) |
| `reference_angle` | float \| null | Ground-truth reference angle (null until paired with external ground truth) |
| `inferred_view` | string | Inferred viewpoint (`SIDE`, `THREE_QUARTER`, `FRONT`, `UNKNOWN`) |
| `actual_view` | string | Expected/configured test view (`SIDE`, `THREE_QUARTER`, `FRONT`) |
| `is_reliable` | boolean | Reliability decision (`true` or `false`) |
| `ratio` | float \| null | Computed anatomical ratio $R = W_{\text{shoulder\_px}} / L_{\text{torso\_px}}$ |
| `reasons` | string | Semicolon-delimited rejection reasons if unreliable |
| `notes` | string | Contextual test condition tags or annotations |

### C. Repeatable Step-by-Step Test Procedures

#### 1. Side View ($90^\circ$ Lateral Perspective)
1. **Mount Phone**: Place phone on tripod at navel height ($1.0\text{ m}$), zero tilt, $2.4\text{ m}$ away.
2. **Position Subject**: Stand strictly perpendicular to the camera line of sight (sagittal plane parallel to camera sensor).
3. **Open App & Toggle Debug**: Tap the `DEBUG` pill on the dashboard to reveal diagnostics. Verify inferred view shows `SIDE VIEW` in green with $R < 0.28$.
4. **Start Recording**: Tap `[START REC]`.
5. **Perform Test Sequence**:
   - Hold upright standing for 3 seconds ($0^\circ$ torso lean).
   - Descend slowly to squat depth ($30^\circ - 45^\circ$ torso lean).
   - Pause at bottom for 2 seconds.
   - Ascend smoothly back to upright standing.
6. **Stop Recording**: Tap `[STOP REC]`.
7. **Export Data**: Tap `[EXPORT CSV]` or `[EXPORT JSON]` to save via Android share sheet or inspect in `adb logcat`.

#### 2. Three-Quarter View ($45^\circ$ Diagonal Perspective)
1. **Position Subject**: Rotate $45^\circ$ diagonally relative to camera axis.
2. **Check Diagnostics**: Verify inferred view shows `45° VIEW` in cyan with $0.28 \le R < 0.65$.
3. **Record Sequence**: Tap `[START REC]`, perform 3 standard squats, and tap `[STOP REC]`.
4. **Export**: Export CSV/JSON and verify measured torso angle remains marked reliable throughout descent and ascent.

#### 3. Front View ($0^\circ$ Facing Perspective)
1. **Position Subject**: Face the camera directly.
2. **Check Diagnostics**: Verify inferred view shows `FRONT VIEW` in amber with $R \ge 0.65$, angle displays `N/A (Front)`, and reason shows `frontal view: sagittal inclination cannot be measured in 2D`.
3. **Record Sequence**: Tap `[START REC]`, perform 3 squats, and tap `[STOP REC]`.
4. **Export**: Export CSV/JSON and confirm `is_reliable: false` across 100% of frames while repetition count increments normally.

### D. Comparing App Measurements with Ground-Truth Annotations

#### Workflow:
1. **Video Synchronous Recording / Inclinometer Setup**:
   - Place a reference video camera perpendicular to the exercise plane or attach a digital inclinometer to the torso mid-axillary line.
   - Perform a synchronizing movement (e.g. sharp hand clap at frame start) visible to both the user and the log timestamps.
2. **Annotate Ground Truth**:
   - In Kinovea, Blender Tracker, or an inclinometer log, record reference angles at key timestamps:
     ```json
     [
       { "timestamp_sec": 1.250, "reference_angle": 2.0, "notes": "standing upright" },
       { "timestamp_sec": 3.840, "reference_angle": 34.5, "notes": "bottom depth hold" },
       { "timestamp_sec": 5.920, "reference_angle": 1.5, "notes": "standing recovery" }
     ]
     ```
3. **Run Evaluation Script**:
   - Run the Python evaluation tool:
     ```bash
     python doc/evaluate_reference_measurements.py observations.csv --reference reference.json
     ```
   - Or evaluate programmatically in TypeScript:
     ```typescript
     import { evaluateSession, pairObservationsWithReference, parseObservationsFromCSV } from './evaluate_reference_measurements';
     const observations = parseObservationsFromCSV(csvContent);
     const paired = pairObservationsWithReference(observations, referenceAnnotations);
     evaluateSession(paired, 'Physical Side Squat Trial');
     ```

### E. Conditional Error Metric Computation (Requirement 8)
- When telemetry is exported without reference measurements (`reference_angle: null`), MAE, RMSE, and Max Error are strictly **suppressed (null)** to prevent misleading or fabricated metrics.
- Error metrics are only calculated on frames where both:
  1. An actual ground-truth reference value is matched within timestamp tolerance ($\pm 66\text{ms}$).
  2. The pipeline marked the frame as `isReliable: true`.

### F. Observed Physical Limitations & Hardware Constraints
1. **Ambient Lighting & High-ISO Noise**:
   - In gym lighting $< 150\text{ lux}$, smartphone camera shutters slow to $1/30\text{s}$, producing motion blur on fast descents that degrades shoulder/hip confidence.
2. **Floor Mount Pitch Angle**:
   - Tilting the smartphone upward on the floor ($+15^\circ$) foreshortens vertical torso length by $10–15\%$, artificially elevating ratio $R$ towards the $0.65$ cutoff.
3. **Baggy Attire & Outerwear**:
   - Loose sweatshirts obscure the acromion process, causing landmark placement to float $2–4\text{cm}$ above the anatomical joint.
4. **Monocular 2D Sagittal Ambiguity**:
   - A 2D camera cannot measure out-of-plane rotation; athletes must be positioned in lateral or diagonal view for meaningful torso lean measurements.
