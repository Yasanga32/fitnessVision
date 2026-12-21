/**
 * Automated Verification Suite — STEP 7.3.1: Backend Security Hardening,
 * Secure Storage Policy, Allowlist Validation & Account Storage Isolation.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/backend_security_hardening.test.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AUTH_SESSION_STORAGE_KEY,
  ExpoSecureStoreAdapter,
  InMemorySecureSessionStorage,
  type ExpoSecureStoreLike,
} from '../src/cloud/secureSessionStorage.ts';
import { resolveSupabaseConfig } from '../src/cloud/supabaseConfig.ts';
import {
  parseAuthDeepLink,
  redactSensitiveAuthText,
  SupabaseAuthRepository,
  type FetchLike,
} from '../src/cloud/supabaseAuthRepository.ts';
import {
  ALLOWED_PROFILE_CLOUD_KEYS,
  assertCloudPayloadAllowlisted,
  buildAllowlistedPreferencesPayload,
  buildAllowlistedProfilePayload,
  buildAllowlistedWorkoutSessionPayload,
} from '../src/cloud/supabaseCloudTransport.ts';
import { UserProfileRepository } from '../src/profile/userProfileRepository.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  OnboardingStatus,
  USER_PROFILE_SCHEMA_VERSION,
  type UserProfile,
} from '../src/types/profile.ts';
import {
  RestTimerStatus,
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSessionStatus,
  WorkoutSetStatus,
  type WorkoutHistoryEntry,
  type WorkoutSession,
} from '../src/types/workout.ts';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.message : err);
  }
}

function makeFakeJwt(role: string): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({ role })).toString('base64url');
  return `${h}.${p}.sig`;
}

function makeWorkoutEntry(id: string): WorkoutHistoryEntry {
  return {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    id,
    savedAtMs: 5000,
    summary: {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      workoutId: id,
      name: `Workout ${id}`,
      status: 'COMPLETED',
      startedAtMs: 4000,
      finishedAtMs: 5000,
      totalElapsedMs: 1000,
      activeSetDurationMs: 800,
      restDurationMs: 200,
      pausedDurationMs: 0,
      totalCompletedSets: 1,
      totalCancelledSets: 0,
      totalReps: 12,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'inst_1',
          exerciseId: 'squat',
          displayName: 'Squat',
          selectedSide: null,
          targetSets: 1,
          targetRepsPerSet: 12,
          completedSetsCount: 1,
          cancelledSetsCount: 0,
          totalReps: 12,
          sets: [
            {
              id: `set_${id}`,
              setNumber: 1,
              exerciseInstanceId: 'inst_1',
              exerciseId: 'squat',
              targetReps: 12,
              actualReps: 12,
              selectedSide: null,
              startedAtMs: 4000,
              completedAtMs: 5000,
              activeDurationMs: 800,
              status: WorkoutSetStatus.COMPLETED,
              trackingInterruptions: 0,
              repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
            },
          ],
        },
      ],
    },
  };
}

function makeUnfinishedSession(id: string): WorkoutSession {
  return {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    id,
    name: `Unfinished ${id}`,
    status: WorkoutSessionStatus.PAUSED,
    createdAtMs: 1000,
    startedAtMs: 1000,
    finishedAtMs: null,
    activeExerciseIndex: 0,
    activeSet: null,
    exercises: [
      {
        instanceId: 'inst_1',
        exerciseId: 'squat',
        displayName: 'Squat',
        targetSets: 3,
        targetRepsPerSet: 10,
        selectedSide: null,
        restDurationSec: 60,
        completedSets: [],
      },
    ],
    completedSets: [],
    cancelledSets: [],
    totalReps: 0,
    durations: {
      totalElapsedMs: 500,
      activeSetDurationMs: 0,
      restDurationMs: 0,
      pausedDurationMs: 500,
    },
    restTimer: {
      status: RestTimerStatus.IDLE,
      configuredDurationSec: 60,
      remainingSec: 60,
      elapsedMs: 0,
      startedAtMs: null,
      deadlineMs: null,
      pausedAtMs: null,
      totalAddedSec: 0,
    },
    lastActiveStatusBeforePause: 'READY',
    pausedAtMs: 1500,
    activeSetSegmentStartedAtMs: null,
    activeRestSegmentStartedAtMs: null,
  };
}

async function main() {
  console.log('\nRunning STEP 7.3.1 Backend Security Hardening tests...\n');

  const VALID_CONFIG = resolveSupabaseConfig({
    EXPO_PUBLIC_SUPABASE_URL: 'https://dev.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: makeFakeJwt('anon'),
    EXPO_PUBLIC_APP_SCHEME: 'fitnessvision',
  });

  // 1. ExpoSecureStoreAdapter handles persistence, corruption, and safe write errors
  await runTest('1. ExpoSecureStoreAdapter persists securely and never leaks tokens in errors', async () => {
    const backing = new Map<string, string>();
    let failWrites = false;
    const mockExpoStore: ExpoSecureStoreLike = {
      async getItemAsync(k) {
        return backing.get(k) ?? null;
      },
      async setItemAsync(k, v) {
        if (failWrites) {
          throw new Error(`Native Keystore error while saving ${v}`);
        }
        backing.set(k, v);
      },
      async deleteItemAsync(k) {
        backing.delete(k);
      },
    };
    const adapter = new ExpoSecureStoreAdapter(mockExpoStore);
    assert.equal(adapter.isPersistent, true);
    assert.equal(adapter.isPlatformSecure, true);

    await adapter.setItem(AUTH_SESSION_STORAGE_KEY, '{"secret":"tok_abc"}');
    assert.equal(await adapter.getItem(AUTH_SESSION_STORAGE_KEY), '{"secret":"tok_abc"}');

    failWrites = true;
    await assert.rejects(
      () => adapter.setItem(AUTH_SESSION_STORAGE_KEY, 'SUPER_SECRET_TOKEN_999'),
      (err: Error) => {
        assert.equal(err.message.includes('SUPER_SECRET_TOKEN_999'), false);
        return true;
      },
    );

    await adapter.deleteItem(AUTH_SESSION_STORAGE_KEY);
    assert.equal(await adapter.getItem(AUTH_SESSION_STORAGE_KEY), null);
  });

  // 2. Production fail-closed policy when platform secure storage is unavailable
  await runTest('2. requirePlatformSecureStorage refuses insecure fallback while preserving Guest Mode', async () => {
    const insecureFallback = new InMemorySecureSessionStorage();
    const mockFetch: FetchLike = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'tok_1234567890',
        refresh_token: 'ref_1234567890',
        expires_in: 3600,
        user: { id: 'u1', email: 'a@b.com', email_confirmed_at: '2026-01-01' },
      }),
    });

    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage: insecureFallback,
      fetchImpl: mockFetch,
      requirePlatformSecureStorage: true,
    });

    const res = await repo.signIn('a@b.com', 'Password123!');
    assert.equal(res.ok, false);
    assert.ok(res.error?.includes('secure credential storage'));
    assert.equal(await insecureFallback.getItem(AUTH_SESSION_STORAGE_KEY), null);
  });

  // 3. Credential redaction in error strings
  await runTest('3. redactSensitiveAuthText strips JWTs, Bearer headers, and token query params', () => {
    const jwt = makeFakeJwt('authenticated');
    const raw = `Auth failed for Bearer ${jwt} with access_token=secret123&refresh_token=ref456&password=pw789`;
    const redacted = redactSensitiveAuthText(raw);
    assert.equal(redacted.includes(jwt), false);
    assert.equal(redacted.includes('secret123'), false);
    assert.equal(redacted.includes('ref456'), false);
    assert.equal(redacted.includes('pw789'), false);
    assert.ok(redacted.includes('[REDACTED]'));
  });

  // 4. Deep-link hardening against oversized, control-char, and malformed links
  await runTest('4. parseAuthDeepLink rejects oversized URLs, control chars, and bad tokens', () => {
    const oversized = `fitnessvision://auth/reset-password#access_token=${'a'.repeat(3000)}&type=recovery`;
    assert.equal(parseAuthDeepLink(oversized).valid, false);

    const injected = 'fitnessvision://auth/reset-password#access_token=abc123456789\r\n&type=recovery';
    assert.equal(parseAuthDeepLink(injected).valid, false);

    const shortTok = 'fitnessvision://auth/reset-password#access_token=short&type=recovery';
    assert.equal(parseAuthDeepLink(shortTok).valid, false);

    const badChars = 'fitnessvision://auth/reset-password#access_token=valid_prefix<script>&type=recovery';
    assert.equal(parseAuthDeepLink(badChars).valid, false);

    const good = 'fitnessvision://auth/reset-password#access_token=valid_recovery_token_12345&type=recovery';
    assert.equal(parseAuthDeepLink(good).valid, true);
  });

  // 5. Password-reset replay protection
  await runTest('5. completePasswordReset rejects replayed recovery tokens', async () => {
    const mockFetch: FetchLike = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 'u1' }),
    });
    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage: new InMemorySecureSessionStorage(),
      fetchImpl: mockFetch,
    });

    const first = await repo.completePasswordReset('recovery_tok_unique_01', 'NewStrongPass1!');
    assert.equal(first.ok, true);

    const replay = await repo.completePasswordReset('recovery_tok_unique_01', 'AnotherPass2!');
    assert.equal(replay.ok, false);
    assert.ok(replay.error?.includes('already been used'));
  });

  // 6. Explicit allowlisted cloud payload schemas
  await runTest('6. Cloud payload builders enforce strict allowlists and reject extra keys', () => {
    const profile: UserProfile = {
      schemaVersion: USER_PROFILE_SCHEMA_VERSION,
      localProfileId: 'loc_1',
      accountId: 'acc_1',
      displayName: 'Sam',
      preferences: {
        ...DEFAULT_USER_PREFERENCES,
        fitnessGoal: FitnessGoal.IMPROVE_STRENGTH,
        experienceLevel: ExperienceLevel.INTERMEDIATE,
      },
      onboardingStatus: OnboardingStatus.COMPLETED,
      onboardingStepIndex: 5,
      createdAtMs: 1000,
      updatedAtMs: 2000,
    };

    const pPayload = buildAllowlistedProfilePayload('acc_1', profile);
    const prefPayload = buildAllowlistedPreferencesPayload('acc_1', profile);
    const wsPayload = buildAllowlistedWorkoutSessionPayload('acc_1', makeWorkoutEntry('w1'));
    assert.equal(pPayload.user_id, 'acc_1');
    assert.equal(prefPayload.fitness_goal, 'IMPROVE_STRENGTH');
    assert.equal(wsPayload.client_workout_id, 'w1');

    assert.throws(() => {
      assertCloudPayloadAllowlisted(
        { ...pPayload, rawCameraUrl: 'file:///video.mp4' },
        ALLOWED_PROFILE_CLOUD_KEYS,
      );
    }, /Disallowed cloud payload key/);
  });

  // 7. Strict per-account local profile & workout storage isolation (User A vs User B vs Guest)
  await runTest('7. User B cannot see User A cached history, profile, or unfinished recovery; declined Guest stays isolated', async () => {
    const sharedStorage = new InMemoryKeyValueStorage();

    // Guest creates a workout and profile
    const guestWorkouts = new WorkoutRepository({ storage: sharedStorage, accountNamespace: null });
    const guestProfile = new UserProfileRepository(sharedStorage, () => 1000, null);
    await guestWorkouts.saveCompletedWorkout(makeWorkoutEntry('guest_w1').summary);
    await guestProfile.createProfile({ displayName: 'Guest User' });

    // User A signs in -> isolated namespace does NOT see Guest workouts if migration declined
    const userAWorkouts = new WorkoutRepository({ storage: sharedStorage, accountNamespace: 'user-A' });
    const userAProfile = new UserProfileRepository(sharedStorage, () => 2000, 'user-A');
    assert.equal((await userAWorkouts.loadWorkoutHistory()).entries.length, 0);

    await userAWorkouts.saveCompletedWorkout(makeWorkoutEntry('userA_w1').summary);
    await userAWorkouts.saveUnfinishedWorkout(makeUnfinishedSession('userA_unfinished'));
    await userAProfile.createProfile({ displayName: 'Alice', accountId: 'user-A' });

    // User B signs in on same device -> MUST see 0 of User A's workouts, recovery, or profile
    const userBWorkouts = new WorkoutRepository({ storage: sharedStorage, accountNamespace: 'user-B' });
    const userBProfile = new UserProfileRepository(sharedStorage, () => 3000, 'user-B');
    assert.equal((await userBWorkouts.loadWorkoutHistory()).entries.length, 0);
    assert.equal((await userBWorkouts.loadUnfinishedWorkout()).session, null);
    assert.equal((await userBProfile.loadProfile()).profile, null);

    // Guest data remains intact after User A and User B activity
    const guestReload = await guestWorkouts.loadWorkoutHistory();
    assert.deepEqual(
      guestReload.entries.map((e) => e.id),
      ['guest_w1'],
    );
  });

  // 8. SQL hardening migration & Edge Function static security verification
  await runTest('8. SQL hardening migration & delete-account function contain required guards', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const mig2 = fs.readFileSync(
      path.resolve(
        here,
        '../../supabase/migrations/202612210002_security_hardening_triggers_and_constraints.sql',
      ),
      'utf8',
    );
    assert.ok(mig2.includes('prevent_ownership_mutation'));
    assert.ok(mig2.includes('prevent_workout_set_reparenting'));
    assert.ok(mig2.includes('enforce_workout_tombstone'));
    assert.ok(mig2.includes('IF OLD.deleted_at IS NOT NULL THEN'));

    const edgeFn = fs.readFileSync(
      path.resolve(here, '../../supabase/functions/delete-account/index.ts'),
      'utf8',
    );
    assert.ok(edgeFn.includes("'Cache-Control': 'no-store'"));
    assert.ok(edgeFn.includes('application/json'));
    assert.ok(edgeFn.includes('rawBody.length > 4096'));
    assert.ok(edgeFn.includes('grant_type=password'));
  });

  console.log(`\nSTEP 7.3.1 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
