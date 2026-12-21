# Supabase Backend Setup Guide (STEP 7.3)

## 1. Environment Configuration

Copy `mobile/.env.example` to `mobile/.env` (never commit `.env`):

```bash
EXPO_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-publishable-anon-key>
EXPO_PUBLIC_APP_SCHEME=fitnessvision
```

> **Security**: Never place `SUPABASE_SERVICE_ROLE_KEY` or database passwords in `mobile/.env`. The app explicitly rejects `service_role` and `sb_secret_` keys at runtime.

## 2. Apply SQL Migrations

Apply the version-controlled schema, RLS policies, and security hardening triggers in order using Supabase CLI (`supabase db push`) or the Supabase SQL Editor:
1. `supabase/migrations/202612210001_initial_auth_and_workout_schema.sql`
2. `supabase/migrations/202612210002_security_hardening_triggers_and_constraints.sql`

## 3. Verify Row Level Security (RLS)

Run the included two-user + `anon` isolation verification script against your Supabase Postgres database (all test fixtures execute in a rolled-back transaction):

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_policy_verification.sql
```

## 4. Deploy the Server-Side Account Deletion Edge Function

Deploy `supabase/functions/delete-account/index.ts` so authenticated account deletion performs password reauthentication and server-side `auth.admin.deleteUser` without ever exposing a service-role key to mobile clients:

```bash
supabase functions deploy delete-account
```

## 5. Configure Password-Reset Deep Linking

In Supabase Dashboard -> Authentication -> URL Configuration -> Redirect URLs, add:

```
fitnessvision://auth/reset-password
```

## 6. Optional Native Hardware-Backed Secure Storage

For production iOS Keychain / Android Keystore token storage, install Expo's compatible `expo-secure-store` package and register `ExpoSecureStoreAdapter` at app startup:

```bash
cd mobile
npx expo install expo-secure-store
```
