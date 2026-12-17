# Exercise-Specific Measurement & Feedback Engine (STEP 6.3.3)

## Overview

fitnessVision provides a reusable, observational performance-analysis and structured feedback architecture across all **10 implemented home-workout exercises**.

- **Zero duplicated inference**: All measurement profiles consume outputs from the single on-device MediaPipe Pose Landmarker pipeline.
- **Read-only analysis**: `RepetitionPerformanceAnalyzer` records cycle durations, observed ranges of motion, stage durations, interruptions, and measurement availability ratios without ever modifying tracker repetition counts.
- **Duration vs. Repetition separation**: Forearm Plank (`HOLD_DURATION`) is tracked via `HoldPerformanceSummary` and never populates repetition counts.
- **No synthetic quality scores**: The application never displays invented form-quality percentages, pose accuracy scores, or safety scores.

---

## Supported Measurement Profiles (All 10 Exercises)

| Exercise ID | Mode | Supported Measurements | Primary Range Metric | Preferred View | Key 2D Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `squat` | `REPETITIONS` | Knee angles, hip angles, torso inclination | `knee_angle` (°) | Side / 45° | Torso lean unavailable in front view; no joint loading |
| `push_up` | `REPETITIONS` | Elbow angle, shoulder-to-hip alignment, hip angle | `elbow_angle` (°) | Side | Cannot verify floor contact or spinal loading |
| `bicep_curl` | `REPETITIONS` | Elbow flexion, upper-arm displacement, torso movement | `elbow_flexion` (°) | Side | Cannot detect dumbbell presence, weight, or grip |
| `plank` | `HOLD_DURATION` | Shoulder-hip line, shoulder-ankle line, hold duration, interruptions | N/A (time-based) | Side | Cannot verify floor contact or core engagement |
| `glute_bridge` | `REPETITIONS` | Hip extension angle, knee angle | `hip_extension_angle` (°) | Side | Cannot verify lumbar curvature or floor contact |
| `lunge` | `REPETITIONS` | Lead knee angle, lead hip angle, torso inclination | `lead_knee_angle` (°) | Side | Stationary split stance only; no knee valgus in side view |
| `calf_raise` | `REPETITIONS` | Projected heel elevation ratio, foot pitch | `heel_elevation_ratio` | Side | Cannot verify floor contact or shoe sole offset |
| `jumping_jack` | `REPETITIONS` | L/R arm elevation, stance width ratio, arm symmetry delta | `stance_width_ratio` | Front | Cannot verify airborne phase or floor contact |
| `shoulder_press` | `REPETITIONS` | Elbow extension, upper-arm elevation, wrist relative height | `elbow_extension` (°) | Front / 45° | Cannot verify dumbbell presence, weight, or shoulder loading |
| `lateral_raise` | `REPETITIONS` | Upper-arm elevation, elbow angle | `upper_arm_elevation` (°) | Front | Front view required; cannot verify scapular plane or weight |

---

## Feedback Validation & Production Activation Policy

Structured rule specifications live in `src/feedback/exerciseFeedbackRuleConfigs.ts` and are enforced at runtime by `FeedbackRuleRegistry` (`checkCorrectiveRuleApproval`) and `isStructuredRuleProductionEligible()`.

1. **Operational Feedback (`OPERATIONAL_ENABLED`)**:
   - Covers tracking loss, unavailable landmarks, unsupported camera views, movement-cycle completion, plank hold-duration milestones, and workout/rest events.
   - Safe for production without biomechanical clinical claims.
2. **Candidate Corrective Feedback (`DISABLED_UNTIL_VALIDATED`)**:
   - All exercise-specific candidate corrective rules remain **strictly disabled by default**.
   - Before any corrective rule can be enabled in production, it MUST satisfy **all** of the following:
     - `productionEnablementPolicy === 'OPERATIONAL_ENABLED'`
     - `validationStatus === 'APPROVED'`
     - `trainerReviewStatus === 'APPROVED'` (qualified fitness/biomechanics expert review)
     - `referenceEvaluationStatus === 'VALIDATED'` (physical Android device & reference measurement evaluation)
     - Non-empty `evidenceReference` pointing to the documented validation record.
   - Medical advice, injury-risk predictions, and exercise-safety guarantees are prohibited.

---

## Physical Testing Requirements (Deferred)

Before activating any candidate corrective rule or finalizing provisional thresholds:
1. Validate joint-angle and ratio accuracy against reference annotations / goniometry on physical Android devices (`npx expo run:android`) across diverse lighting, distances, clothing, and user proportions.
2. Verify camera-view transition behavior (side vs 45° vs front) and confirmation debounce/hysteresis under live frame jitter.
3. Obtain documented trainer review and sign-off for any proposed corrective cue wording and threshold bounds.
