# Local Notifications, Workout Reminders & Historical Goal Snapshots (STEP 7.8)

## Overview

STEP 7.8 delivers two core improvements:
1. **Historical Weekly Goal Snapshots** (resolving the STEP 7.7 limitation): `RecommendationStateEnvelope.weeklyGoalSnapshots` records the `daysPerWeek` target applicable to each recorded week (`weekStartIso` → `daysPerWeek`). Changing your training frequency updates only the current week and never retroactively rewrites past weeks' consistency, streaks, or XP. Past weeks lacking a snapshot are marked as unverified (`unverifiedHistoricalWeeksCount`).
2. **Account-Isolated Local Notifications**: Powered by `expo-notifications` (Expo SDK 52 compatible). Local notifications ONLY — zero push tokens, zero Firebase, zero Supabase push, and zero privileged Android `SCHEDULE_EXACT_ALARM` permissions.

> **Deferred Milestone Note**: **STEP 7.3.2** (live Supabase configuration, live PostgreSQL RLS verification, live authentication testing, and physical-device verification) remains **intentionally deferred**.

## Notification Categories

- **Workout Reminders (`WORKOUT_REMINDER`)**: Scheduled on selected training days (or weekly plan training days) at the user's preferred local time. Automatically suppressed if today's workout or weekly goal is already completed, or if pain was recently reported.
- **Recovery Reminders (`RECOVERY_REMINDER`)**: Optional gentle reminders on planned rest days (never encouraging exercise on rest days).
- **Weekly Summary (`WEEKLY_SUMMARY`)**: Sunday evening notice that the locally recorded weekly summary is ready in Progress (no speculative achievement claims).
- **Achievement Notifications (`ACHIEVEMENT`)**: Deduplicated notifications for genuinely unlocked milestones, respecting gamification and celebration preferences.

## Permissions, Quiet Hours & Safety

- **Disabled by default** (`enabled: false`): Permissions are requested ONLY after explicit user interaction in Profile → Notifications & Reminders.
- **Denied permissions** are never re-prompted repeatedly; OS settings guidance is shown while all workout functionality remains 100% usable.
- **Quiet Hours** (default `22:00–07:00`) shift overnight triggers cleanly to the morning end hour (`07:00`).
- **Tap Routing**: Tapping a notification routes to `WORKOUTS`, `PROGRESS`, or `HOME` after validating schema version and active account scope — never activating the camera and never interrupting `isSessionProtected` or `hasPendingWorkoutRecovery`.
- **Account Isolation**: Switching accounts or signing out cancels all pending OS reminders from the previous account and increments a generation guard to discard late async callbacks.

## Known Limitations & Native Rebuild Requirement

- Installing `expo-notifications` requires a native development-client rebuild (`cd mobile && npx expo run:android` / `npx expo run:ios`) before testing real OS notification delivery on a physical device or emulator.
- Operating-system power saving / Doze mode may affect exact local notification delivery times (deliberately avoiding privileged exact-alarm permissions).
- Background re-evaluation while the app is terminated is not claimed; reminders reconcile on launch, foreground return, account switch, preference update, and workout completion.

## Testing

```bash
cd mobile
npm run test:notifications
```
