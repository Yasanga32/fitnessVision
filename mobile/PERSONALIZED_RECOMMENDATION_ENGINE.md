# Intelligent Personalized Recommendation Engine (STEP 7.4)

## Overview

The STEP 7.4 recommendation engine is a **100% offline, deterministic, pure TypeScript** personalization layer built above the existing 10 exercise trackers, 6 guided workout templates, local user profile, and local workout history.

> **Deferred Milestone Note**: **STEP 7.3.2** (live Supabase configuration, live PostgreSQL RLS verification, live authentication testing, and physical-device verification) is **intentionally deferred** and remains uncompleted. STEP 7.4 adds zero new cloud tables, zero cloud sync payloads, and zero external API or LLM dependencies.

## Architecture

- `mobile/src/recommendations/recommendationTypes.ts` — Versioned contracts (`RECOMMENDATION_SCHEMA_VERSION = 1`).
- `mobile/src/recommendations/workoutRanking.ts` — Hard compatibility filters + deterministic 100-point scoring.
- `mobile/src/recommendations/recoveryAssessment.ts` — Conservative, non-medical recovery-readiness heuristic.
- `mobile/src/recommendations/progressiveOverload.ts` — Single-variable progression & form-aware signal engine.
- `mobile/src/recommendations/trainingPlanGenerator.ts` — Balanced 7-day Mon–Sun weekly training plan generator.
- `mobile/src/recommendations/recommendationEngine.ts` — Top-level pure orchestrator (`generateRecommendations`).
- `mobile/src/recommendations/recommendationRepository.ts` — Account-scoped local persistence (`fitnessVision.recommendations.v1` for Guest; `.account.<accountId>` for authenticated users).
- `mobile/src/hooks/useRecommendations.ts` — Non-blocking React hook running outside camera-frame loops and respecting `isSessionProtected`.

## Compatibility Constraints & Scoring Weights

Hard constraints are applied **before** scoring:
1. Every exercise in a program must be implemented (`isImplemented === true`) in `ExerciseRegistry`.
2. Unavailable equipment (e.g. dumbbells when `availableEquipment === 'NO_EQUIPMENT'`) is strictly excluded.

Deterministic 100-point scoring weights:
- **Goal alignment**: `0–30` pts
- **Experience level**: `0–20` pts
- **Duration proximity**: `0–20` pts
- **Variety / recency freshness**: `0–15` pts
- **Recovery & feedback fit**: `0–15` pts
- **Tie-breaker**: `score DESC -> durationDelta ASC -> program.id ASC`

## Progressive Overload & Form-Aware Logic

- Requires at least **2 completed sessions** per exercise before suggesting progression (never progresses from a single workout).
- Suggests **at most one variable** at a time (`REPS`, `SETS`, `HOLD_SEC`, or `WEIGHT_KG` only when reliable user-entered resistance values exist across ≥2 sessions).
- **Form confidence separation**: When `overallMeasurementAvailabilityRatio < 0.70`, emits `LOW_TRACKING_CONFIDENCE` camera-framing guidance and holds progression instead of falsely labeling poor form. Only when tracking availability is `≥ 0.70` and repeated incomplete cycles (`≥ 3`) occur does it emit `REPEATED_INCOMPLETE_CYCLES` and suggest a conservative reduction.
- Every progression requires **explicit user acceptance** (`requiresUserAcceptance: true`) and applies only to future workouts; completed workout records are never modified.

## Recovery Heuristic & Safety Boundaries

- Explicitly marked `isMedicalAssessment: false` with a clear non-medical disclaimer.
- Distinguishes `UNKNOWN` (no recent workouts or feedback) from `READY`.
- If a user reports pain (`painReported: true`), forces `REST_RECOMMENDED`, blocks all progression, and surfaces general safety guidance not to train through pain.

## Account Isolation & Privacy

- Stored strictly locally under account-scoped keys (`fitnessVision.recommendations.v1` vs `.account.<accountId>`).
- Never stores raw camera frames, video, or pose landmark streams.
- Never uploads recommendation data to Supabase or research datasets.

## Known Limitations

- Recommendations draw from the current 10-exercise, 6-template local catalog (e.g. pulling movements and resistance-band tracking are not yet implemented; plans state this transparently in `coverageNote`).
- Recovery readiness uses only local workout frequency and optional self-reported feedback (no HRV, sleep, or medical sensors).

## Testing

```bash
cd mobile
npm run test:recommendations
```
