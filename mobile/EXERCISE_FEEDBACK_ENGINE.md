# Generic Exercise Feedback Engine & Real-Time Visual Feedback (STEP 6.1.6)

This document describes the modular, on-device exercise feedback engine built above the existing multi-exercise tracking (`STEP 6.1.1–6.1.4`) and workout session (`STEP 6.1.5 / 6.1.5a`) layers.

---

## 1. Architecture Overview

The feedback layer is strictly read-only with respect to pose inference, joint-angle calculations, movement-stage state machines, repetition counting, and workout state:

- **Contracts**: `mobile/src/types/feedback.ts` (extends `FeedbackAvailabilityStatus` and `ExerciseFeedbackItem` from `mobile/src/types/exercise.ts`)
- **Rule Registry**: `mobile/src/feedback/feedbackRuleRegistry.ts`
- **Evaluation Engine**: `mobile/src/feedback/feedbackEngine.ts`
- **Built-in Rules**:
  - `mobile/src/feedback/globalFeedbackRules.ts` (tracking loss, stale pose, no person, selected-side visibility, camera view guidance, tracking reacquired/available)
  - `mobile/src/feedback/exerciseFeedbackRules.ts` (Squat, Bicep Curl, Push-Up operational rules + disabled unapproved technique rule examples)
  - `mobile/src/feedback/workoutFeedbackRules.ts` (deterministic one-time workout lifecycle and target-reached milestones)
  - `mobile/src/feedback/defaultFeedbackRegistry.ts`
- **React Integration**: `mobile/src/hooks/useExerciseFeedback.ts`
- **Visual UI**: `mobile/src/components/ExerciseFeedbackBanner.tsx` (integrated into `mobile/App.tsx`)

---

## 2. Measurement Reliability & Uncertainty Gate

Measurement-dependent rules are automatically suppressed (returning `CANNOT_ASSESS`, `UNRELIABLE_MEASUREMENT`, or `UNSUPPORTED_CAMERA_VIEW`) when:
- No person is detected or pose measurements are stale.
- Tracking is lost or `reliability.isReliableForStaging` is false.
- Tracker output belongs to a different `exerciseId` or stale `trackerGeneration`.
- Required measurements are missing or unavailable in `output.measurementAvailability`.
- Camera view or movement stage is outside the rule's declared scope.

When tracking becomes unreliable, any active message with `dependsOnLiveMeasurement === true` is **immediately invalidated** even if its `minDisplayUntilMs` has not elapsed.

---

## 3. Temporal Stabilization & Priority Arbitration

### Provisional Defaults
- **Tracking loss / stale / no person**: `0ms` entry debounce (immediate visual response).
- **Selected-side / low-reliability guidance**: `350–400ms` entry debounce, `3.5s` cooldown.
- **Camera / position guidance**: `500–600ms` entry debounce, `3.5–4.0s` cooldown.
- **One-time milestones**: `0ms` debounce, `0.9–1.2s` minimum display, `2.2–3.5s` automatic expiry, deduplicated by deterministic `eventKey`.

### Priority Order
1. `CRITICAL_TRACKING` (`600`) — No person, stale pose, tracking lost.
2. `MEASUREMENT_UNAVAILABLE` (`500`) — Required landmarks/selected side unavailable, push-up cannot assess.
3. `CAMERA_GUIDANCE` (`400`) — Unsupported camera view, squat front torso unavailable, push-up position not recognized.
4. `APPROVED_CORRECTION` (`300`) — Future trainer-validated & reference-evaluated corrective rules only (disabled by default).
5. `WORKOUT_MILESTONE` (`200`) — One-time workout lifecycle events (rendered in a separate non-contradictory milestone pill).
6. `NEUTRAL_OBSERVATION` (`100`) — Tracking available, movement cycle completed.

---

## 4. Validation & Approval Policy for Future Corrective Technique Rules

Every `TECHNIQUE_CORRECTION` rule must carry `FeedbackValidationMetadata` (`ruleVersion`, `supportedExerciseVariant`, `supportedCameraConditions`, `requiredMeasurements`, `trainerReviewStatus`, `referenceEvaluationStatus`, `approvalStatus`, `knownLimitations`).

- All corrective technique rules default to **disabled**.
- `FeedbackRuleRegistry` refuses to enable any `TECHNIQUE_CORRECTION` rule unless `approvalStatus === 'APPROVED'`, `trainerReviewStatus === 'APPROVED'`, and `referenceEvaluationStatus === 'VALIDATED'`.
- `FeedbackEngine` additionally requires `allowApprovedCorrectiveRules: true` (default `false`).
- Three disabled placeholder examples (`experimental.squat_torso_technique_example`, `experimental.bicep_curl_elbow_technique_example`, `experimental.push_up_hip_displacement_example`) demonstrate the rule contract without ever emitting production coaching messages.

---

## 5. Future Voice Feedback Compatibility (STEP 6.1.7)

`FeedbackDeliveryChannel` in `mobile/src/types/feedback.ts` defines the channel contract (`isAvailable()`, `canDeliver(message)`, `deliver(message)`, `cancel(eventId)`, `cancelAll()`). Each `FeedbackMessage` carries `voiceEligible`, `priority`, and deterministic `eventId`. No text-to-speech dependency is installed in STEP 6.1.6.

---

## 6. Privacy, Performance & Known Limitations

- **100% On-Device**: Zero uploads of camera frames, landmarks, angles, feedback events, or workout history; no external LLM/AI APIs.
- **Bounded Memory & Render Efficiency**: Diagnostic history is bounded (`maxDiagnosticHistory = 50`); `useExerciseFeedback` skips React state updates when visible feedback has not changed.
- **Limitations**: Physical Android readability/layout verification, real-world camera-view calibration, and expert trainer review of biomechanical thresholds remain deferred.
