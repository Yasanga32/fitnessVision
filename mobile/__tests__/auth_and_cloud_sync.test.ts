/**
 * Automated Verification Suite — STEP 7.3: Authentication, Backend & Cloud Sync.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/auth_and_cloud_sync.test.ts
 *
 * All network and storage interactions use deterministic mocks/in-memory stores.
 * Live Supabase network connectivity, real email delivery, and live Postgres RLS
 * execution are NOT simulated as passing here and must be run against a live
 * Supabase instance using `supabase/tests/rls_policy_verification.sql`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isForbiddenServiceRoleKey,
  resolveSupabaseConfig,
} from '../src/cloud/supabaseConfig.ts';
import {
  AUTH_SESSION_STORAGE_KEY,
  InMemorySecureSessionStorage,
} from '../src/cloud/secureSessionStorage.ts';
import {
  parseAuthDeepLink,
  SupabaseAuthRepository,
  type FetchLike,
} from '../src/cloud/supabaseAuthRepository.ts';
import {
  containsForbiddenCloudPayload,
  sanitizeWorkoutSummaryForCloud,
} from '../src/cloud/supabaseCloudTransport.ts';
import {
  CloudSyncService,
  computeBackoffDelayMs,
  mergeWorkoutHistoryWithTombstones,
  resolveProfileConflict,
} from '../src/cloud/cloudSyncService.ts';
import {
  ProfileConflictStrategy,
  SyncStatus,
  type CloudProfileRecord,
  type CloudSyncTransport,
} from '../src/types/sync.ts';
import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  OnboardingStatus,
  USER_PROFILE_SCHEMA_VERSION,
  UserEquipmentOption,
  type UserProfile,
} from '../src/types/profile.ts';
import { UserProfileRepository } from '../src/profile/userProfileRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSetStatus,
  type WorkoutHistoryEntry,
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
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
    'base64url',
  );
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString(
    'base64url',
  );
  return `${header}.${payload}.signature`;
}

function makeSampleProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    schemaVersion: USER_PROFILE_SCHEMA_VERSION,
    localProfileId: 'local_prof_1',
    accountId: null,
    displayName: 'Alex',
    preferences: {
      ...DEFAULT_USER_PREFERENCES,
      fitnessGoal: FitnessGoal.BUILD_MUSCLE,
      experienceLevel: ExperienceLevel.INTERMEDIATE,
      availableEquipment: UserEquipmentOption.DUMBBELLS,
      preferredDurationMin: 20,
      preferredTrainingDays: ['MON', 'WED'],
    },
    onboardingStatus: OnboardingStatus.COMPLETED,
    onboardingStepIndex: 5,
    createdAtMs: 1_000,
    updatedAtMs: 2_000,
    ...overrides,
  };
}

function makeSampleWorkout(id: string, finishedAtMs = 5_000): WorkoutHistoryEntry {
  return {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    id,
    savedAtMs: finishedAtMs,
    summary: {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      workoutId: id,
      name: `Workout ${id}`,
      status: 'COMPLETED',
      completionKind: 'FULL',
      exercisesCompletedCount: 1,
      exercisesSkippedCount: 0,
      startedAtMs: finishedAtMs - 1_000,
      finishedAtMs,
      totalElapsedMs: 1_000,
      activeSetDurationMs: 800,
      restDurationMs: 200,
      pausedDurationMs: 0,
      totalCompletedSets: 1,
      totalCancelledSets: 0,
      totalReps: 10,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'ex_1',
          exerciseId: 'squat',
          displayName: 'Squat',
          selectedSide: null,
          targetSets: 1,
          targetRepsPerSet: 10,
          completedSetsCount: 1,
          cancelledSetsCount: 0,
          totalReps: 10,
          sets: [
            {
              id: `set_${id}_1`,
              setNumber: 1,
              exerciseInstanceId: 'ex_1',
              exerciseId: 'squat',
              targetReps: 10,
              actualReps: 10,
              selectedSide: null,
              startedAtMs: finishedAtMs - 1_000,
              completedAtMs: finishedAtMs,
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

function createMockTransport(options: {
  cloudProfile?: CloudProfileRecord | null;
  cloudWorkouts?: WorkoutHistoryEntry[];
  cloudDeletedIds?: string[];
  failNextWrites?: number;
  delayMs?: number;
} = {}): CloudSyncTransport & {
  upsertedProfiles: Array<{ accountId: string; profile: UserProfile }>;
  upsertedWorkouts: Array<{ accountId: string; entry: WorkoutHistoryEntry }>;
  deletedWorkouts: Array<{ accountId: string; workoutId: string }>;
} {
  let remainingFailures = options.failNextWrites ?? 0;
  const upsertedProfiles: Array<{ accountId: string; profile: UserProfile }> = [];
  const upsertedWorkouts: Array<{ accountId: string; entry: WorkoutHistoryEntry }> = [];
  const deletedWorkouts: Array<{ accountId: string; workoutId: string }> = [];

  const maybeDelay = async () => {
    if (options.delayMs && options.delayMs > 0) {
      await new Promise((r) => setTimeout(r, options.delayMs));
    }
  };

  return {
    upsertedProfiles,
    upsertedWorkouts,
    deletedWorkouts,
    async fetchProfile() {
      await maybeDelay();
      return options.cloudProfile ?? null;
    },
    async upsertProfile(accountId, _token, profile) {
      await maybeDelay();
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        return { ok: false, error: 'Simulated network timeout' };
      }
      upsertedProfiles.push({ accountId, profile });
      return { ok: true };
    },
    async fetchWorkouts() {
      await maybeDelay();
      return {
        ok: true,
        entries: options.cloudWorkouts ?? [],
        deletedIds: options.cloudDeletedIds ?? [],
      };
    },
    async upsertWorkout(accountId, _token, entry) {
      await maybeDelay();
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        return { ok: false, error: 'Simulated offline write failure' };
      }
      upsertedWorkouts.push({ accountId, entry });
      return { ok: true };
    },
    async deleteWorkout(accountId, _token, workoutId) {
      await maybeDelay();
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        return { ok: false, error: 'Simulated delete failure' };
      }
      deletedWorkouts.push({ accountId, workoutId });
      return { ok: true };
    },
  };
}

async function main() {
  console.log('\nRunning STEP 7.3 Authentication & Cloud Sync tests...\n');

  const VALID_ANON_KEY = makeFakeJwt('anon');
  const SERVICE_ROLE_KEY = makeFakeJwt('service_role');
  const VALID_CONFIG = resolveSupabaseConfig({
    EXPO_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: VALID_ANON_KEY,
    EXPO_PUBLIC_APP_SCHEME: 'fitnessvision',
  });

  // 1. Missing backend config -> graceful Guest Mode
  await runTest('1. Missing Supabase config degrades gracefully to Guest Mode', () => {
    const cfg = resolveSupabaseConfig({});
    assert.equal(cfg.isConfigured, false);
    assert.equal(cfg.url, null);
    assert.equal(cfg.anonKey, null);
    assert.ok(cfg.reason && cfg.reason.includes('Guest Mode'));
  });

  // 2. Service-role key rejection & URL validation
  await runTest('2. Rejects service_role JWT, sb_secret_ keys, and insecure HTTP URLs', () => {
    assert.equal(isForbiddenServiceRoleKey(SERVICE_ROLE_KEY), true);
    assert.equal(isForbiddenServiceRoleKey('sb_secret_12345'), true);
    assert.equal(isForbiddenServiceRoleKey(VALID_ANON_KEY), false);

    const rejectedKey = resolveSupabaseConfig({
      EXPO_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY,
    });
    assert.equal(rejectedKey.isConfigured, false);
    assert.ok(rejectedKey.reason?.includes('service_role'));

    const rejectedUrl = resolveSupabaseConfig({
      EXPO_PUBLIC_SUPABASE_URL: 'http://evil.example.com',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: VALID_ANON_KEY,
    });
    assert.equal(rejectedUrl.isConfigured, false);

    const localhostOk = resolveSupabaseConfig({
      EXPO_PUBLIC_SUPABASE_URL: 'http://localhost:54321',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: VALID_ANON_KEY,
    });
    assert.equal(localhostOk.isConfigured, true);
  });

  // 3. Registration with email verification required
  await runTest('3. Registration handles email verification required flow cleanly', async () => {
    const storage = new InMemorySecureSessionStorage();
    const mockFetch: FetchLike = async (url) => {
      assert.ok(url.endsWith('/auth/v1/signup'));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'user-verify-1',
          email: 'new@example.com',
          email_confirmed_at: null,
        }),
      };
    };
    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage,
      fetchImpl: mockFetch,
    });
    const res = await repo.signUp('new@example.com', 'SecurePass123!');
    assert.equal(res.ok, true);
    assert.equal(res.requiresEmailVerification, true);
    assert.equal(res.data, null);
    assert.equal(await storage.getItem(AUTH_SESSION_STORAGE_KEY), null);
  });

  // 4. Sign-in, session persistence, restoration & automatic refresh on near-expiry
  await runTest('4. Sign-in persists session, restores, and refreshes before expiry', async () => {
    let nowMs = 1_000_000;
    const storage = new InMemorySecureSessionStorage();
    let refreshCalled = false;

    const mockFetch: FetchLike = async (url) => {
      if (url.includes('grant_type=password')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'tok_initial',
            refresh_token: 'ref_1',
            expires_in: 120,
            user: {
              id: 'user-a',
              email: 'alice@example.com',
              email_confirmed_at: '2026-12-21T00:00:00Z',
            },
          }),
        };
      }
      if (url.includes('grant_type=refresh_token')) {
        refreshCalled = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'tok_refreshed',
            refresh_token: 'ref_2',
            expires_in: 3600,
            user: {
              id: 'user-a',
              email: 'alice@example.com',
              email_confirmed_at: '2026-12-21T00:00:00Z',
            },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage,
      fetchImpl: mockFetch,
      clock: () => nowMs,
    });

    const signInRes = await repo.signIn('alice@example.com', 'MyPassword123');
    assert.equal(signInRes.ok, true);
    assert.equal(signInRes.data?.user.id, 'user-a');
    assert.equal(signInRes.data?.user.emailVerified, true);

    // Restore while still valid (no refresh needed)
    const restored1 = await repo.restoreSession();
    assert.equal(restored1.ok, true);
    assert.equal(restored1.data?.accessToken, 'tok_initial');
    assert.equal(refreshCalled, false);

    // Advance clock to within 30s of expiry -> auto refresh
    nowMs += 95_000;
    const restored2 = await repo.restoreSession();
    assert.equal(restored2.ok, true);
    assert.equal(refreshCalled, true);
    assert.equal(restored2.data?.accessToken, 'tok_refreshed');
  });

  // 5. Sign-out clears session even when offline
  await runTest('5. Sign-out clears local secure storage even if network fails', async () => {
    const storage = new InMemorySecureSessionStorage();
    await storage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify({ dummy: true }));
    const mockFetch: FetchLike = async () => {
      throw new Error('Offline');
    };
    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage,
      fetchImpl: mockFetch,
    });
    const res = await repo.signOut({
      accessToken: 'tok',
      refreshToken: 'ref',
      expiresAtMs: Date.now() + 100_000,
      tokenType: 'bearer',
      user: { id: 'u1', email: 'a@b.com', emailVerified: true, createdAtIso: null },
    });
    assert.equal(res.ok, true);
    assert.equal(await storage.getItem(AUTH_SESSION_STORAGE_KEY), null);
  });

  // 6. Password reset deep link parsing & completion
  await runTest('6. Password reset deep link parser validates scheme, route, and tokens', async () => {
    const valid = parseAuthDeepLink(
      'fitnessvision://auth/reset-password#access_token=rec_tok_99&refresh_token=r1&type=recovery',
    );
    assert.equal(valid.matched, true);
    assert.equal(valid.valid, true);
    assert.equal(valid.accessToken, 'rec_tok_99');

    const wrongScheme = parseAuthDeepLink(
      'https://evil.com/auth/reset-password#access_token=x&type=recovery',
    );
    assert.equal(wrongScheme.matched, false);

    const errLink = parseAuthDeepLink(
      'fitnessvision://auth/reset-password#error=access_denied&error_description=Link+expired',
    );
    assert.equal(errLink.matched, true);
    assert.equal(errLink.valid, false);
    assert.ok(errLink.error?.includes('expired'));

    const mockFetch: FetchLike = async (url, init) => {
      if (url.includes('/auth/v1/user') && init?.method === 'PUT') {
        assert.equal(init.headers?.Authorization, 'Bearer rec_tok_99');
        return { ok: true, status: 200, json: async () => ({ id: 'u1' }) };
      }
      return { ok: false, status: 400, json: async () => ({}) };
    };
    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage: new InMemorySecureSessionStorage(),
      fetchImpl: mockFetch,
    });
    const resetRes = await repo.completePasswordReset('rec_tok_99', 'NewSecurePass1!');
    assert.equal(resetRes.ok, true);
  });

  // 7. Account deletion requires reauthentication and server-side Edge Function
  await runTest('7. Account deletion enforces reauthentication & calls delete-account function', async () => {
    const storage = new InMemorySecureSessionStorage();
    let deleteEndpointCalled = false;

    const mockFetch: FetchLike = async (url, init) => {
      if (url.includes('grant_type=password')) {
        const parsed = JSON.parse(init?.body ?? '{}') as { password?: string };
        if (parsed.password !== 'CorrectPass123') {
          return {
            ok: false,
            status: 400,
            json: async () => ({ error_description: 'Invalid login credentials' }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'fresh_reauth_token',
            refresh_token: 'ref',
            expires_in: 3600,
            user: { id: 'user-del', email: 'del@example.com', email_confirmed_at: '2026-01-01' },
          }),
        };
      }
      if (url.endsWith('/functions/v1/delete-account')) {
        deleteEndpointCalled = true;
        assert.equal(init?.headers?.Authorization, 'Bearer fresh_reauth_token');
        return { ok: true, status: 200, json: async () => ({ deleted: true }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const repo = new SupabaseAuthRepository({
      config: VALID_CONFIG,
      storage,
      fetchImpl: mockFetch,
    });

    const badPass = await repo.deleteAccount('del@example.com', 'WrongPass');
    assert.equal(badPass.ok, false);
    assert.equal(deleteEndpointCalled, false);

    const goodPass = await repo.deleteAccount('del@example.com', 'CorrectPass123');
    assert.equal(goodPass.ok, true);
    assert.equal(deleteEndpointCalled, true);
    assert.equal(await storage.getItem(AUTH_SESSION_STORAGE_KEY), null);
  });

  // 8. Guest-to-authenticated migration preserves local data & requires confirmation for history
  await runTest('8. Guest-to-account migration links profile & respects workout history opt-in', async () => {
    const storage = new InMemoryKeyValueStorage();
    const transport = createMockTransport();
    const sync = new CloudSyncService({ transport, storage });
    const localProfile = makeSampleProfile();
    const localWorkouts = [makeSampleWorkout('w1', 5000), makeSampleWorkout('w2', 6000)];

    // Without workout history confirmation
    const resNoHist = await sync.migrateGuestDataToAccount({
      accountId: 'acc-1',
      accessToken: 'tok-1',
      localProfile,
      localWorkouts,
      includeWorkoutHistory: false,
    });
    assert.equal(resNoHist.ok, true);
    assert.equal(resNoHist.profileMigrated, true);
    assert.equal(resNoHist.workoutsSyncedCount, 0);
    assert.equal(resNoHist.workoutsSkippedCount, 2);
    assert.equal(resNoHist.localDataPreserved, true);
    assert.equal(resNoHist.resolvedProfile.accountId, 'acc-1');
    assert.equal(resNoHist.resolvedProfile.localProfileId, 'local_prof_1');

    // With workout history confirmation
    const resWithHist = await sync.migrateGuestDataToAccount({
      accountId: 'acc-1',
      accessToken: 'tok-1',
      localProfile,
      localWorkouts,
      includeWorkoutHistory: true,
    });
    assert.equal(resWithHist.ok, true);
    assert.equal(resWithHist.workoutsSyncedCount, 2);
    assert.equal(transport.upsertedWorkouts.length, 2);
  });

  // 9. Deterministic profile conflict resolution never silently overwrites cloud profile
  await runTest('9. Existing cloud profile is preserved by deterministic conflict resolution', () => {
    const local = makeSampleProfile({
      displayName: 'Local Guest',
      preferences: {
        ...DEFAULT_USER_PREFERENCES,
        fitnessGoal: FitnessGoal.IMPROVE_ENDURANCE,
        preferredDurationMin: 10,
      },
    });
    const cloud: CloudProfileRecord = {
      userId: 'acc-cloud',
      localProfileId: 'cloud_local_0',
      schemaVersion: 1,
      displayName: 'Cloud Athlete',
      onboardingStatus: OnboardingStatus.COMPLETED,
      onboardingStepIndex: 5,
      preferences: {
        ...DEFAULT_USER_PREFERENCES,
        fitnessGoal: FitnessGoal.IMPROVE_STRENGTH,
        experienceLevel: ExperienceLevel.ADVANCED,
        preferredDurationMin: 30,
      },
      createdAtMs: 500,
      updatedAtMs: 9_000,
    };

    const merged = resolveProfileConflict(
      local,
      cloud,
      'acc-cloud',
      ProfileConflictStrategy.MERGE_PREFER_CLOUD,
    );
    assert.equal(merged.displayName, 'Cloud Athlete');
    assert.equal(merged.preferences.fitnessGoal, FitnessGoal.IMPROVE_STRENGTH);
    assert.equal(merged.preferences.preferredDurationMin, 30);
    assert.equal(merged.accountId, 'acc-cloud');
  });

  // 10. Offline queue, bounded exponential backoff, manual retry, and reconnection flush
  await runTest('10. Offline queue persists, backs off exponentially, and flushes on retry', async () => {
    let nowMs = 10_000;
    const storage = new InMemoryKeyValueStorage();
    const transport = createMockTransport({ failNextWrites: 1 });
    const sync = new CloudSyncService({
      transport,
      storage,
      clock: () => nowMs,
    });

    await sync.setActiveAccount('acc-retry');
    sync.setOnline(false);
    await sync.enqueueWorkoutUpsert(makeSampleWorkout('w_offline'));
    const offlineSnap = await sync.flushQueue('tok');
    assert.equal(offlineSnap.status, SyncStatus.OFFLINE);
    assert.equal(offlineSnap.pendingCount, 1);

    // Come back online -> first attempt fails and schedules backoff
    sync.setOnline(true);
    const failSnap = await sync.flushQueue('tok');
    assert.equal(failSnap.status, SyncStatus.ERROR);
    assert.equal(failSnap.pendingCount, 1);
    assert.equal(computeBackoffDelayMs(1), 2_000);
    assert.equal(computeBackoffDelayMs(20), 300_000); // bounded cap

    // Immediate non-forced flush respects backoff window
    const skippedSnap = await sync.flushQueue('tok', { forceRetry: false });
    assert.equal(skippedSnap.pendingCount, 1);

    // Manual retry (forceRetry: true) flushes immediately and succeeds
    const successSnap = await sync.flushQueue('tok', { forceRetry: true });
    assert.equal(successSnap.status, SyncStatus.SYNCED);
    assert.equal(successSnap.pendingCount, 0);
    assert.equal(transport.upsertedWorkouts.length, 1);
  });

  // 11. Deletion tombstones prevent stale devices from resurrecting deleted workouts
  await runTest('11. Deletion tombstones block stale devices from recreating deleted workouts', async () => {
    const storage = new InMemoryKeyValueStorage();
    const w1 = makeSampleWorkout('w_keep', 5000);
    const w2 = makeSampleWorkout('w_deleted', 6000);
    const transport = createMockTransport({
      cloudWorkouts: [w1, w2],
      cloudDeletedIds: ['w_deleted'],
    });
    const sync = new CloudSyncService({ transport, storage });
    await sync.setActiveAccount('acc-tomb');

    // Local delete records tombstone and prevents re-enqueueing
    await sync.enqueueWorkoutDelete('w_deleted');
    await sync.enqueueWorkoutUpsert(w2); // must be ignored because tombstoned
    const queue = await sync.loadQueue('acc-tomb');
    assert.equal(queue.length, 1);
    assert.equal(queue[0].operation, 'DELETE_WORKOUT');

    // Pull & merge with stale local copy of w_deleted still omits w_deleted
    const pulled = await sync.pullAndMergeWorkouts('tok', [w1, w2]);
    assert.equal(pulled.ok, true);
    assert.deepEqual(
      pulled.entries.map((e) => e.id),
      ['w_keep'],
    );

    const pureMerge = mergeWorkoutHistoryWithTombstones(
      [w1, w2],
      [w1, w2],
      new Set(['w_deleted']),
    );
    assert.deepEqual(
      pureMerge.map((e) => e.id),
      ['w_keep'],
    );
  });

  // 12. Strict account isolation & stale in-flight response rejection on account switch
  await runTest('12. Account switching isolates queues and discards stale in-flight syncs', async () => {
    const storage = new InMemoryKeyValueStorage();
    const transport = createMockTransport({ delayMs: 25 });
    const sync = new CloudSyncService({ transport, storage });

    await sync.setActiveAccount('user-A');
    await sync.enqueueWorkoutUpsert(makeSampleWorkout('w_from_A'));

    // Start flushing for User A, then switch to User B before it resolves
    const inFlight = sync.flushQueue('tok-A');
    await sync.setActiveAccount('user-B');
    await inFlight;

    // User B queue must remain empty and never receive User A's items
    const queueB = await sync.loadQueue('user-B');
    assert.equal(queueB.length, 0);
    assert.equal(sync.getSnapshot().accountId, 'user-B');
    assert.equal(sync.getSnapshot().pendingCount, 0);

    // User A queue still intact because flush was discarded mid-flight
    const queueA = await sync.loadQueue('user-A');
    assert.equal(queueA.length, 1);
  });

  // 13. Privacy boundary rejects raw frames, landmarks, research datasets & recovery state
  await runTest('13. Privacy guard detects forbidden fields and strips unknown properties', () => {
    assert.equal(containsForbiddenCloudPayload({ landmarks: [] }), 'landmarks');
    assert.equal(
      containsForbiddenCloudPayload({ nested: { researchDataset: {} } }),
      'researchDataset',
    );
    assert.equal(
      containsForbiddenCloudPayload({ unfinishedSession: { id: 'x' } }),
      'unfinishedSession',
    );

    const workout = makeSampleWorkout('w_clean');
    const tainted = {
      ...workout.summary,
      landmarks: [{ x: 0.5, y: 0.5 }],
      rawFrames: ['base64...'],
    };
    const sanitized = sanitizeWorkoutSummaryForCloud(tainted);
    assert.equal(containsForbiddenCloudPayload(sanitized), null);
    assert.equal('landmarks' in (sanitized as unknown as Record<string, unknown>), false);
  });

  // 14. UserProfileRepository persists accountId cleanly for cloud linking
  await runTest('14. UserProfileRepository preserves localProfileId and persists accountId', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repo = new UserProfileRepository(storage, () => 5000);
    const created = await repo.createProfile({
      localProfileId: 'local_abc',
      displayName: 'Jordan',
    });
    assert.equal(created.ok, true);
    assert.equal(created.profile.accountId, null);

    const linked = await repo.updateProfile({ accountId: 'uuid-user-123' });
    assert.equal(linked.ok, true);
    assert.equal(linked.profile.accountId, 'uuid-user-123');
    assert.equal(linked.profile.localProfileId, 'local_abc');

    const reloaded = await repo.loadProfile();
    assert.equal(reloaded.ok, true);
    assert.equal(reloaded.profile?.accountId, 'uuid-user-123');
  });

  // 15. SQL migration & RLS policy static integrity audit
  await runTest('15. SQL migration enforces RLS on all 4 tables and excludes out-of-scope tables', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.resolve(
      here,
      '../../supabase/migrations/202612210001_initial_auth_and_workout_schema.sql',
    );
    const sql = fs.readFileSync(migrationPath, 'utf8');

    const requiredTables = [
      'public.profiles',
      'public.user_preferences',
      'public.workout_sessions',
      'public.workout_exercise_sets',
    ];
    for (const tbl of requiredTables) {
      assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing table ${tbl}`);
      assert.ok(
        sql.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`),
        `Missing ENABLE RLS on ${tbl}`,
      );
      assert.ok(
        sql.includes(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`),
        `Missing FORCE RLS on ${tbl}`,
      );
      assert.ok(
        sql.includes(`REVOKE ALL ON ${tbl} FROM anon`),
        `Missing REVOKE anon on ${tbl}`,
      );
    }

    assert.ok(sql.includes('auth.uid() = user_id'));
    assert.ok(sql.includes('uq_workout_sessions_user_client_id'));
    assert.ok(sql.includes('deleted_at timestamptz'));
    // Must not introduce subscription, payment, or recommendation tables
    assert.equal(/CREATE TABLE.*subscription/i.test(sql), false);
    assert.equal(/CREATE TABLE.*payment/i.test(sql), false);
    assert.equal(/CREATE TABLE.*recommendation/i.test(sql), false);
  });

  console.log(`\nSTEP 7.3 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
