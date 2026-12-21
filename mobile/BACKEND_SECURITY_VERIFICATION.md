# Backend Security & Production Readiness Verification (STEP 7.3.1)

## 1. Authentication Dependency Decision: Custom Fetch Client vs `@supabase/supabase-js`

- **Decision**: Retain the lightweight, zero-dependency Fetch-based Supabase Auth (GoTrue) & PostgREST client (`src/cloud/supabaseAuthRepository.ts`, `src/cloud/supabaseCloudTransport.ts`) paired with `expo-secure-store` (`~14.0.1` / Expo SDK 52 compatible).
- **Rationale**:
  - Avoids pulling WebSocket/realtime/Node polyfill chains (`ws`, `react-native-url-polyfill`) into the React Native 0.76 + Expo SDK 52 + Node 22 `--experimental-strip-types` test pipeline.
  - Keeps every HTTP request, allowlisted payload, error redaction, and token lifecycle path directly auditable with zero opaque background timers interfering with camera pose inference.
  - Trade-off documented honestly: if OAuth social providers or Supabase Realtime subscriptions are introduced in a future milestone, adopting `@supabase/supabase-js` with PKCE OAuth helpers should be re-evaluated.

## 2. Security Issues Discovered & Fixed in STEP 7.3.1

1. **Multi-Account Local Storage Leakage (Fixed)**: `UserProfileRepository` and `WorkoutRepository` previously shared global AsyncStorage keys across Guest Mode and authenticated accounts. Added `accountNamespace` isolation so Guest, User A, and User B maintain strictly separated local profile, completed workout history, and unfinished recovery keys.
2. **Declined Guest Workout Migration Leakage (Fixed)**: Because Guest workouts remain in the Guest namespace, declining guest history migration keeps them completely separate from the authenticated account's namespace and automatic sync pipeline.
3. **Database Tombstone Resurrection via Stale UPSERT (Fixed)**: Added `supabase/migrations/202612210002_security_hardening_triggers_and_constraints.sql` with `enforce_workout_tombstone()` (`BEFORE UPDATE`) so once `deleted_at IS NOT NULL`, stale offline devices calling `UPSERT` cannot resurrect or mutate the deleted row.
4. **Record Ownership Mutation Protection (Fixed)**: Added `prevent_ownership_mutation()` and `prevent_workout_set_reparenting()` triggers across all four tables so `user_id` and `workout_session_id` cannot be altered after insert.
5. **Native Secure Credential Storage & Fail-Closed Policy (Fixed)**: Installed `expo-secure-store`, registered `ExpoSecureStoreAdapter` at app startup (`src/cloud/registerNativeSecureStorage.ts`), and enabled `requirePlatformSecureStorage: true` in `useAuth.ts` so authenticated mobile sessions never silently fall back to plaintext AsyncStorage while Guest Mode stays available.
6. **Deep-Link Hardening, Replay Protection & Workout Non-Interruption (Fixed)**: Hardened `parseAuthDeepLink` against oversized URLs, control characters, and malformed tokens; added recovery-token replay rejection (`consumedRecoveryTokens`); deferred opening `AuthModal` on incoming recovery links while `isSessionProtected` (active set or camera setup/countdown) is true.
7. **Credential Redaction & Explicit Cloud Allowlists (Fixed)**: Added `redactSensitiveAuthText()` to strip JWTs, Bearer headers, and token query params from error messages; enforced explicit column allowlists (`buildAllowlistedProfilePayload`, `buildAllowlistedPreferencesPayload`, `buildAllowlistedWorkoutSessionPayload`) on every cloud write.
8. **Edge Function Hardening (Fixed)**: Added `Cache-Control: no-store`, `Content-Type: application/json` enforcement, and 4 KB body size cap to `supabase/functions/delete-account/index.ts`.

## 3. Platform Secure Storage Guarantees

- `expo-secure-store` stores session tokens in **iOS Keychain** and **Android Keystore-backed encrypted SharedPreferences**.
- Actual hardware security module / StrongBox / Secure Enclave backing depends on the physical device hardware and OS version and is not claimed as verified until tested on physical hardware.

## 4. Verification Matrix (Honest Status)

| Category | Status | Notes |
| --- | --- | --- |
| Automated STEP 7.3.1 Security Hardening Suite | **PASS** | Mocked/unit verified in Node 22 |
| Automated STEP 7.3 Auth & Cloud Sync Suite | **PASS** | Mocked/unit verified in Node 22 |
| Full Mobile Regression (30 suites) + `tsc` + Babel | **PASS** | 0 errors |
| Python Regression Suites (5 suites) | **PASS** | All 5 passed |
| Live Supabase Project / Local CLI Migration Execution | **BLOCKED** | `supabase` CLI & `psql` not installed; Docker Desktop daemon not running; `mobile/.env` not configured |
| Live PostgreSQL RLS Policy Verification (`rls_policy_verification.sql`) | **BLOCKED** | Requires running PostgreSQL / Supabase development instance |
| Live Auth / Email Verification / Password Reset / Edge Function Deploy | **BLOCKED** | Requires authorized Supabase dev project credentials |
| Physical Android Device / Emulator End-to-End Test | **BLOCKED** | `adb devices` reported 0 connected devices or emulators; native dev-client rebuild required after adding `expo-secure-store` |

## 5. Exact Setup Commands Required From User (To Unblock Live & Device Verification)

1. **Create a Supabase Development Project** (separate from production) and copy `mobile/.env.example` to `mobile/.env` with `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (never commit `.env`; already excluded by `.gitignore`).
2. **Apply SQL Migrations** in order:
   - `supabase/migrations/202612210001_initial_auth_and_workout_schema.sql`
   - `supabase/migrations/202612210002_security_hardening_triggers_and_constraints.sql`
3. **Run Live RLS Verification**:
   ```bash
   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_policy_verification.sql
   ```
4. **Deploy Account Deletion Edge Function**:
   ```bash
   supabase functions deploy delete-account
   ```
5. **Rebuild Native Android Dev Client** (required for `expo-secure-store`) and run manual device verification:
   ```bash
   cd mobile
   npx expo run:android
   ```

## 6. Manual Physical Device / Emulator Verification Checklist (Pending)

- [ ] Fresh install -> 6-screen onboarding -> Guest workout completion -> restart app -> verify Guest workout persists.
- [ ] Sign up new account -> verify email delivery -> verify email link -> sign in.
- [ ] Decline guest workout migration -> confirm guest workouts are NOT uploaded to cloud.
- [ ] Accept guest workout migration on a second test -> confirm workouts upload once without duplicates.
- [ ] Force-close and relaunch app -> confirm authenticated session restores from `expo-secure-store`.
- [ ] Trigger Forgot Password -> open `fitnessvision://auth/reset-password#...` deep link -> confirm password resets and replaying link fails.
- [ ] Complete workout in Airplane Mode -> reconnect network -> confirm background sync completes without blocking camera/reps.
- [ ] Sign out -> sign in as User B -> confirm User B sees 0 of User A's cached history, profile, or recovery snapshots.
- [ ] Delete account with wrong password (must reject) -> delete with correct password (must cascade-delete cloud rows and clear local tokens).
