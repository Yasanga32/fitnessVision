# Authentication & Offline-First Cloud Sync Architecture (STEP 7.3)

## Overview

fitnessVision uses an **offline-first** Supabase authentication and cloud persistence architecture. Authentication is completely optional: when Supabase environment variables are absent or the device is offline, all 10 on-device AI exercise trackers, guided workouts, voice coaching, and local workout history continue operating in **Guest Mode**.

## Components

- `mobile/src/cloud/supabaseConfig.ts`: Reads `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `EXPO_PUBLIC_APP_SCHEME`. Explicitly rejects privileged `service_role` JWTs and `sb_secret_` keys.
- `mobile/src/cloud/secureSessionStorage.ts` & `mobile/src/cloud/registerNativeSecureStorage.ts`: Injectable `SecureSessionStorage` contract backed by `expo-secure-store@~14.0.1` (`ExpoSecureStoreAdapter`) on iOS/Android. Production mobile fails closed (`requirePlatformSecureStorage: true`) rather than silently falling back to plaintext AsyncStorage.
- Account-scoped local persistence (`UserProfileRepository` & `WorkoutRepository` `accountNamespace`): Guest Mode, User A, and User B maintain strictly separated local profile, workout history, and unfinished recovery keys.
- For full security hardening audit, dependency rationale, and live verification matrix, see `mobile/BACKEND_SECURITY_VERIFICATION.md`.
- `mobile/src/cloud/supabaseAuthRepository.ts`: Standard Fetch-based Supabase Auth (GoTrue) client supporting registration, email verification, sign-in, sign-out, session restoration & refresh, password reset + deep link parsing (`fitnessvision://auth/reset-password`), and server-side account deletion with password reauthentication.
- `mobile/src/cloud/supabaseCloudTransport.ts`: Standard Fetch-based PostgREST client with idempotent `on_conflict` upserts, `deleted_at` tombstones, and a strict allow-list privacy sanitizer (`sanitizeWorkoutSummaryForCloud`).
- `mobile/src/cloud/cloudSyncService.ts`: Per-account isolated persistent sync queues, bounded exponential backoff (2s–300s), tombstone deletion protection, account-scoped generation guards against stale in-flight syncs, deterministic profile conflict resolution, and user-confirmed guest-to-account migration.
- `mobile/src/hooks/useAuth.ts` & `mobile/src/hooks/useCloudSync.ts`: Non-blocking React hooks that pause sync and block destructive auth transitions during `isSessionProtected` (active sets or camera readiness setup).
- `mobile/src/components/AuthModal.tsx` & `mobile/src/screens/ProfileScreen.tsx`: Dark-charcoal/lime UI for Sign In, Register, Forgot/Reset Password, Continue as Guest, Guest Migration confirmation, Sync Status / Manual Retry, Sign Out, and Account Deletion.

## Privacy & Data Boundaries

- **Synced to Cloud (Authenticated users only)**:
  - `public.profiles` (display name, onboarding status, schema version, local profile link)
  - `public.user_preferences` (fitness goal, experience level, equipment, duration, training days)
  - `public.workout_sessions` (completed workout summaries and `deleted_at` tombstones)
  - `public.workout_exercise_sets` (structured per-set reps/hold duration and timing)
- **Never Uploaded**:
  - Raw camera frames or video
  - MediaPipe pose landmarks
  - Research dataset recordings (`src/dataset/`)
  - Unfinished workout recovery snapshots (`fitnessVision.unfinishedWorkout.v1`)
  - Debug telemetry

## Verification Status

- Automated unit & integration tests (`mobile/__tests__/auth_and_cloud_sync.test.ts`) verify all auth, migration, offline queue, conflict resolution, tombstone, account isolation, privacy boundary, and SQL migration invariants using deterministic mocks.
- Live Supabase network connectivity, real email delivery, and live Postgres RLS execution must be verified against a live Supabase project using `supabase/tests/rls_policy_verification.sql`.
