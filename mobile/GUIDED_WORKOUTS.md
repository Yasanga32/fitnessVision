# Guided Home Workout Execution (STEP 6.3.5)

## Overview

fitnessVision extends `WorkoutSessionManager`, `useWorkoutSession`, `WorkoutRepository`, `CameraReadinessEngine`, and `VoiceFeedbackChannel` to provide guided multi-exercise home workout programs built exclusively on the **10 implemented exercise trackers**.

## Initial Provisional Workout Templates (6 Programs)

1. **Full Body Bodyweight** (`full_body_bodyweight`, Beginner, Bodyweight, ~18 min): Squat, Push-Up, Glute Bridge, Forearm Plank, Jumping Jack.
2. **Upper Body Dumbbell** (`upper_body_dumbbell`, Intermediate, Dumbbells, ~22 min): Bicep Curl (L/R), Shoulder Press (L/R), Lateral Raise (L/R).
3. **Lower Body Bodyweight** (`lower_body_bodyweight`, Beginner, Bodyweight, ~20 min): Squat, Stationary Lunge (L/R), Glute Bridge, Calf Raise (L/R).
4. **Core Workout** (`core_workout`, Beginner, Bodyweight, ~14 min): Forearm Plank (L), Glute Bridge, Push-Up, Forearm Plank (R).
5. **Dumbbell Strength** (`dumbbell_strength`, Intermediate, Mixed, ~25 min): Squat, Shoulder Press (L/R), Bicep Curl (L/R), Lateral Raise (L/R).
6. **Bodyweight Cardio** (`bodyweight_cardio`, Intermediate, Bodyweight, ~16 min): Jumping Jack, Squat, Stationary Lunge (L/R), Push-Up, Jumping Jack Finisher.

> All templates are editable development prescriptions with replaceable `DemonstrationAssetRef` placeholders (`status: 'PLACEHOLDER'`) and are subject to fitness-expert review prior to public release.

## Ingestion-Level Readiness & Data Integrity Guarantees

- **Strict ingestion gating**: `WorkoutSessionManager.ingestTrackerOutput()` enforces both `isReadinessConfirmed` and un-debounced `readinessRawState === 'READY'`, ensuring debounced UI transitions or uncertain `UNKNOWN` camera views never allow invalid reps or hold seconds.
- **Unilateral side isolation**: Single-arm and split-stance exercises are scheduled as separate explicit `LEFT` and `RIGHT` blocks; side identity is never inferred from camera mirroring.
- **Manual vs. AI-tracked separation**: `completeSetManually()` stores `manualReps` and `manualHoldDurationSec` separately from AI-tracked `actualReps` and `actualHoldDurationSec`.
- **Deferred Analytics (STEP 6.3.6)**: Live `RepetitionPerformanceAnalyzer` ingestion and persistent `performanceSummary` generation remain scheduled for STEP 6.3.6.
