# Intelligent Offline Fitness Coach & Contextual Coaching System (STEP 7.6)

## Overview

fitnessVision Coach is a **100% offline, deterministic, rule-based contextual coaching system** grounded strictly in the active account's local profile, completed workout history, STEP 7.4 recommendations, and STEP 7.5 progress analytics.

> **Transparency & Scope**:
> - The local provider (`LocalRuleBasedCoachProvider`) is **NOT** a generative LLM, medical professional, or certified personal trainer.
> - An optional `ICoachProvider` interface is prepared for future LLM integration; zero external network requests or paid APIs are implemented in STEP 7.6.
> - **STEP 7.3.2** (live Supabase configuration, live PostgreSQL RLS verification, live authentication testing, and physical-device verification) remains **intentionally deferred**.

## Architecture

- `mobile/src/coach/coachTypes.ts` — Versioned contracts (`COACH_SCHEMA_VERSION = 1`, `ICoachProvider`, `CoachContext`, `CoachResponse`, `CoachSafetyStatus`, `DailyCoachingBrief`, `PostWorkoutCoachingSummary`, `WeeklyCoachingReport`, `LiveCoachingCue`).
- `mobile/src/coach/coachContextBuilder.ts` — Bounded local context builder (max 5 recent completed workouts & 5 recent feedback entries; never includes credentials, raw frames, landmarks, or research datasets).
- `mobile/src/coach/coachIntentResolver.ts` — Deterministic intent matcher for 14 supported fitness intents + all 10 supported exercise names + `AMBIGUOUS` / `UNSUPPORTED` fallbacks.
- `mobile/src/coach/coachSafetyPolicy.ts` — Centralized safety gate handling urgent medical symptoms, pain/injury boundaries, medication/supplement boundaries, and unsafe training requests.
- `mobile/src/coach/coachActionResolver.ts` — Validates every `CoachAction` against `ExerciseRegistry`, `INITIAL_WORKOUT_PROGRAMS`, and current progressions.
- `mobile/src/coach/coachResponseEngine.ts` — `LocalRuleBasedCoachProvider` producing grounded numerical explanations, `CoachEvidence[]`, limitations, and validated actions.
- `mobile/src/coach/coachReports.ts` — `buildDailyCoachingBrief`, `buildPostWorkoutCoachingSummary`, `buildWeeklyCoachingReport`, and `LiveExerciseCoachController` (priority, cooldown, duplicate suppression, and TTL expiration).
- `mobile/src/coach/coachRepository.ts` — Account-scoped local conversation & preference persistence (`fitnessVision.coachConversation.v1` vs `.account.<accountId>`, bounded to 40 messages, corruption recovery).
- `mobile/src/hooks/useFitnessCoach.ts` — React hook with account-generation stale-response rejection and memoized reports outside camera-frame loops.
- `mobile/src/components/CoachModal.tsx` & `mobile/src/components/LiveCoachingCueBanner.tsx` — Dark-charcoal/lime UI integrated into `HomeScreen`, `ProgressScreen`, `ProfileScreen`, and `App.tsx`.

## Supported Intents

1. What should I train today? (`TRAIN_TODAY`)
2. Why was this workout recommended? (`WHY_RECOMMENDED`)
3. Am I making progress? (`PROGRESS_CHECK`)
4. What are my personal records? (`PERSONAL_RECORDS`)
5. Should I rest today? (`REST_TODAY`)
6. How often should I train? (`TRAINING_FREQUENCY`)
7. How can I improve a supported exercise? (`IMPROVE_EXERCISE`)
8. Should I increase my repetitions or difficulty? (`PROGRESSION_ADVICE`)
9. What workout fits my available equipment? (`EQUIPMENT_WORKOUTS`)
10. How consistent have I been? (`CONSISTENCY_CHECK`)
11. What did I achieve this week? (`WEEKLY_SUMMARY`)
12. What should I do after my workout? (`POST_WORKOUT_ADVICE`)
13. Why is my camera tracking unreliable? (`CAMERA_TRACKING_HELP`)
14. Show my training plan (`SHOW_TRAINING_PLAN`)

## Known Limitations

- Cannot answer unrestricted open-ended natural-language questions outside the 14 supported intents (returns an honest fallback with suggested topics).
- Multi-week historical plan archiving is not yet persisted; weekly adherence reflects the active weekly plan only.
- Live cues rely strictly on existing reliable tracking signals and do not alter repetition counting algorithms.

## Testing

```bash
cd mobile
npm run test:coach
```
