/**
 * Automated Verification Suite — STEP 7.8: Local Notifications, Reminders &
 * Historical Weekly Goal Snapshot Regression Tests.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/notifications_and_historical_goals.test.ts
 *
 * NOTE: Uses injectable `InMemoryNotificationAdapter` and deterministic fake
 * clocks. Actual Android/iOS OS notification delivery requires a native dev
 * client rebuild and physical device / emulator verification.
 */

import assert from 'node:assert/strict';

import {
  DEFAULT_USER_PREFERENCES,
  OnboardingStatus,
  TrainingDay,
  USER_PROFILE_SCHEMA_VERSION,
  type UserProfile,
} from '../src/types/profile.ts';
import {
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSetStatus,
  type WorkoutHistoryEntry,
} from '../src/types/workout.ts';
import { ExerciseTrackingMode } from '../src/types/exercise.ts';
import { INITIAL_WORKOUT_PROGRAMS } from '../src/workouts/workoutPrograms.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  DEFAULT_RECOMMENDATION_PREFERENCES,
  PerceivedDifficulty,
  type UserTrainingFeedback,
} from '../src/recommendations/recommendationTypes.ts';
import { generateRecommendations } from '../src/recommendations/recommendationEngine.ts';
import { computeTrainingConsistency } from '../src/analytics/trainingConsistency.ts';
import {
  computeDeterministicXPEvents,
  XP_REWARDS,
} from '../src/gamification/xpEngine.ts';
import { XPEventType } from '../src/gamification/gamificationTypes.ts';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_SCHEMA_VERSION,
  NOTIFICATION_STORAGE_KEY,
  NotificationCategory,
  NotificationPermissionStatus,
} from '../src/notifications/notificationTypes.ts';
import {
  adjustTriggerForQuietHours,
  evaluateNotificationTapNavigation,
  isLocalHourInQuietHours,
} from '../src/notifications/notificationPolicy.ts';
import { buildPlannedNotifications } from '../src/notifications/notificationScheduler.ts';
import {
  InMemoryNotificationAdapter,
  NotificationService,
} from '../src/notifications/notificationService.ts';
import { NotificationPreferencesRepository } from '../src/notifications/notificationPreferencesRepository.ts';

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

const DAY_MS = 86_400_000;
// Monday Dec 21, 2026 09:00 local
const MON_9AM_LOCAL = new Date(2026, 11, 21, 9, 0, 0).getTime();

function makeProfile(): UserProfile {
  return {
    schemaVersion: USER_PROFILE_SCHEMA_VERSION,
    localProfileId: 'local_n1',
    accountId: null,
    displayName: 'Riley',
    preferences: { ...DEFAULT_USER_PREFERENCES },
    onboardingStatus: OnboardingStatus.COMPLETED,
    onboardingStepIndex: 5,
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };
}

function makeWorkout(id: string, finishedAtMs: number): WorkoutHistoryEntry {
  return {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    id,
    savedAtMs: finishedAtMs,
    summary: {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      workoutId: id,
      name: `Workout ${id}`,
      programId: 'full_body_bodyweight',
      programName: 'Full Body Bodyweight',
      status: 'COMPLETED',
      startedAtMs: finishedAtMs - 900_000,
      finishedAtMs,
      totalElapsedMs: 900_000,
      activeSetDurationMs: 600_000,
      restDurationMs: 300_000,
      pausedDurationMs: 0,
      totalCompletedSets: 3,
      totalCancelledSets: 0,
      totalReps: 30,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'inst_1',
          exerciseId: 'squat',
          displayName: 'Squat',
          trackingMode: ExerciseTrackingMode.REPETITIONS,
          selectedSide: null,
          targetSets: 3,
          targetRepsPerSet: 10,
          completedSetsCount: 3,
          cancelledSetsCount: 0,
          totalReps: 30,
          sets: [1, 2, 3].map((n) => ({
            id: `${id}_s${n}`,
            setNumber: n,
            exerciseInstanceId: 'inst_1',
            exerciseId: 'squat',
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            targetReps: 10,
            actualReps: 10,
            selectedSide: null,
            startedAtMs: finishedAtMs - 100_000,
            completedAtMs: finishedAtMs,
            activeDurationMs: 60_000,
            status: WorkoutSetStatus.COMPLETED,
            trackingInterruptions: 0,
            repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
          })),
        },
      ],
    },
  };
}

async function main() {
  console.log('\nRunning STEP 7.8 Notifications & Historical Goal tests...\n');

  // 1. Historical weekly goal snapshots prevent retroactive goal rewriting
  await runTest('1. Historical weekly goal snapshots preserve past goals and mark missing weeks unverified', () => {
    // Week 1 (2026-12-07): 2 workouts, NO snapshot recorded -> unverified
    // Week 2 (2026-12-14): 3 workouts, snapshot recorded as 3 -> met even after user raises goal to 5!
    const w1a = makeWorkout('w1a', new Date(2026, 11, 8, 12, 0, 0).getTime());
    const w1b = makeWorkout('w1b', new Date(2026, 11, 10, 12, 0, 0).getTime());
    const w2a = makeWorkout('w2a', new Date(2026, 11, 14, 12, 0, 0).getTime());
    const w2b = makeWorkout('w2b', new Date(2026, 11, 16, 12, 0, 0).getTime());
    const w2c = makeWorkout('w2c', new Date(2026, 11, 18, 12, 0, 0).getTime());

    const snapshots: Record<string, number> = {
      '2026-12-14': 3,
      '2026-12-21': 5,
    };

    const consistency = computeTrainingConsistency({
      completedWorkouts: [w1a, w1b, w2a, w2b, w2c],
      targetDaysPerWeek: 5, // Current goal raised to 5
      historicalWeeklyGoals: snapshots,
      nowMs: MON_9AM_LOCAL,
    });

    assert.equal(consistency.weeksMeetingGoalCount, 1); // Only 2026-12-14 met
    assert.equal(consistency.unverifiedHistoricalWeeksCount, 1); // 2026-12-07 unverified
    assert.equal(consistency.weeklyGoalStreakWeeks, 1);

    const xp = computeDeterministicXPEvents({
      completedWorkouts: [w1a, w1b, w2a, w2b, w2c],
      personalRecords: [],
      consistency,
      weeklyChallenges: [],
      historicalWeeklyGoals: snapshots,
    });
    const goalEvents = xp.events.filter((e) => e.type === XPEventType.WEEKLY_GOAL);
    assert.equal(goalEvents.length, 1);
    assert.equal(goalEvents[0].sourceId, '2026-12-14');
    assert.equal(goalEvents[0].xpAmount, XP_REWARDS.WEEKLY_GOAL);
  });

  // 2. Quiet hours policy handles overnight windows accurately
  await runTest('2. Quiet hours policy detects overnight spans and shifts triggers to morning endHour', () => {
    const qh = { enabled: true, startHour: 22, endHour: 7 };
    assert.equal(isLocalHourInQuietHours(23, qh), true);
    assert.equal(isLocalHourInQuietHours(3, qh), true);
    assert.equal(isLocalHourInQuietHours(18, qh), false);

    const lateNight = new Date(2026, 11, 21, 23, 30, 0).getTime();
    const shifted = new Date(adjustTriggerForQuietHours(lateNight, qh));
    assert.equal(shifted.getDate(), 22);
    assert.equal(shifted.getHours(), 7);
    assert.equal(shifted.getMinutes(), 0);
  });

  // 3. Smart scheduler: respects enabled flag, completed today, pain restrictions & rest days
  await runTest('3. Scheduler suppresses reminders when disabled, completed today, or pain reported', () => {
    const baseRec = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: {
        daysPerWeek: 3,
        preferredTrainingDays: [TrainingDay.MON, TrainingDay.WED, TrainingDay.FRI],
        intensityPreference: 'BALANCED',
      },
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_9AM_LOCAL,
    });

    // Disabled by default -> 0 notifications
    const disabledList = buildPlannedNotifications({
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
      accountId: null,
      weeklyPlan: baseRec.weeklyPlan,
      completedWorkouts: [],
      recovery: baseRec.recovery,
      currentWeekGoalMet: false,
      nowMs: MON_9AM_LOCAL,
    });
    assert.equal(disabledList.length, 0);

    // Enabled -> schedules MON, WED, FRI workouts + SUN weekly summary
    const enabledPrefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      enabled: true,
      recoveryRemindersEnabled: true,
    };
    const scheduled = buildPlannedNotifications({
      preferences: enabledPrefs,
      accountId: 'user-A',
      weeklyPlan: baseRec.weeklyPlan,
      completedWorkouts: [],
      recovery: baseRec.recovery,
      currentWeekGoalMet: false,
      nowMs: MON_9AM_LOCAL,
    });
    assert.ok(
      scheduled.some(
        (n) => n.category === NotificationCategory.WORKOUT_REMINDER && n.id.includes('2026-12-21'),
      ),
    );
    assert.ok(
      scheduled.some((n) => n.category === NotificationCategory.WEEKLY_SUMMARY),
    );

    // Completed workout today -> suppresses today's (MON) workout reminder
    const afterWorkoutToday = buildPlannedNotifications({
      preferences: enabledPrefs,
      accountId: 'user-A',
      weeklyPlan: baseRec.weeklyPlan,
      completedWorkouts: [makeWorkout('w_mon', MON_9AM_LOCAL - 3_600_000)],
      recovery: baseRec.recovery,
      currentWeekGoalMet: false,
      nowMs: MON_9AM_LOCAL,
    });
    assert.equal(
      afterWorkoutToday.some(
        (n) => n.category === NotificationCategory.WORKOUT_REMINDER && n.id.includes('2026-12-21'),
      ),
      false,
    );

    // Pain reported -> suppresses ALL workout reminders
    const painFb: UserTrainingFeedback[] = [
      {
        id: 'fp',
        workoutId: 'w0',
        programId: null,
        recordedAtMs: MON_9AM_LOCAL - 3_600_000,
        perceivedDifficulty: PerceivedDifficulty.TOO_DIFFICULT,
        painReported: true,
      },
    ];
    const painRec = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: painFb,
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_9AM_LOCAL,
    });
    const duringPain = buildPlannedNotifications({
      preferences: enabledPrefs,
      accountId: 'user-A',
      weeklyPlan: painRec.weeklyPlan,
      completedWorkouts: [],
      recovery: painRec.recovery,
      currentWeekGoalMet: false,
      nowMs: MON_9AM_LOCAL,
    });
    assert.equal(
      duringPain.some((n) => n.category === NotificationCategory.WORKOUT_REMINDER),
      false,
    );
  });

  // 4. Permission handling, duplicate prevention, account switching & stale rejection
  await runTest('4. NotificationService enforces permission rules, cancels on account switch, and rejects stale schedules', async () => {
    const adapter = new InMemoryNotificationAdapter();
    adapter.permission = NotificationPermissionStatus.DENIED;
    const service = new NotificationService({ adapter, clock: () => MON_9AM_LOCAL });

    // Denied permission is not re-requested into GRANTED
    assert.equal(
      await service.requestPermissionIfEligible(),
      NotificationPermissionStatus.DENIED,
    );

    adapter.permission = NotificationPermissionStatus.GRANTED;
    await service.switchAccount('user-A');

    const samplePlanned = [
      {
        id: 'fv_user-A_workout_2026-12-21',
        category: NotificationCategory.WORKOUT_REMINDER,
        title: 'Workout',
        body: 'Ready',
        triggerAtMs: MON_9AM_LOCAL + 3_600_000,
        payload: {
          schemaVersion: NOTIFICATION_SCHEMA_VERSION,
          notificationId: 'fv_user-A_workout_2026-12-21',
          category: NotificationCategory.WORKOUT_REMINDER,
          accountScope: 'user-A',
          targetRoute: 'WORKOUTS' as const,
        },
      },
    ];

    const resA = await service.reconcileSchedules(
      [samplePlanned[0], samplePlanned[0]], // duplicate input
      'user-A',
    );
    assert.equal(resA.ok, true);
    assert.equal(adapter.scheduled.length, 1); // deduplicated

    // Switch to User B -> cancels all User A reminders
    await service.switchAccount('user-B');
    assert.equal(adapter.scheduled.length, 0);

    // Late stale schedule attempt for User A is ignored
    const staleRes = await service.reconcileSchedules(samplePlanned, 'user-A');
    assert.equal(staleRes.staleIgnored, true);
    assert.equal(adapter.scheduled.length, 0);
  });

  // 5. Tap payload validation, account scope & protected workout lifecycle
  await runTest('5. Notification tap routing validates account scope and respects isSessionProtected & recovery', () => {
    const payloadA = {
      schemaVersion: NOTIFICATION_SCHEMA_VERSION,
      notificationId: 'n1',
      category: NotificationCategory.WORKOUT_REMINDER,
      accountScope: 'user-A',
      targetRoute: 'WORKOUTS',
    };

    assert.equal(
      evaluateNotificationTapNavigation({
        rawPayload: payloadA,
        activeAccountId: 'user-A',
        isSessionProtected: false,
        hasPendingWorkoutRecovery: false,
      }).targetTab,
      'WORKOUTS',
    );

    // Cross-account tap rejected
    assert.equal(
      evaluateNotificationTapNavigation({
        rawPayload: payloadA,
        activeAccountId: 'user-B',
        isSessionProtected: false,
        hasPendingWorkoutRecovery: false,
      }).allowed,
      false,
    );

    // Blocked during active set / readiness
    assert.equal(
      evaluateNotificationTapNavigation({
        rawPayload: payloadA,
        activeAccountId: 'user-A',
        isSessionProtected: true,
        hasPendingWorkoutRecovery: false,
      }).allowed,
      false,
    );

    // Blocked when unfinished workout recovery is pending
    assert.equal(
      evaluateNotificationTapNavigation({
        rawPayload: payloadA,
        activeAccountId: 'user-A',
        isSessionProtected: false,
        hasPendingWorkoutRecovery: true,
      }).allowed,
      false,
    );
  });

  // 6. Account-scoped NotificationPreferencesRepository & corruption recovery
  await runTest('6. NotificationPreferencesRepository isolates accounts and recovers from corrupted storage', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repoA = new NotificationPreferencesRepository({ storage, accountNamespace: 'user-A' });
    const repoB = new NotificationPreferencesRepository({ storage, accountNamespace: 'user-B' });

    const loadedA = await repoA.loadState();
    await repoA.saveState({
      ...loadedA.state,
      preferences: { ...loadedA.state.preferences, enabled: true, reminderHour: 7 },
    });

    const loadedB = await repoB.loadState();
    assert.equal(loadedB.state.preferences.enabled, false);
    assert.equal(loadedB.state.preferences.reminderHour, 18);

    await storage.setItem(NOTIFICATION_STORAGE_KEY, '{bad-json');
    const guestRepo = new NotificationPreferencesRepository({ storage, accountNamespace: null });
    const recovered = await guestRepo.loadState();
    assert.equal(recovered.recoveredFromCorruption, true);
    assert.equal(recovered.state.preferences.enabled, false);
  });

  console.log(`\nSTEP 7.8 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
