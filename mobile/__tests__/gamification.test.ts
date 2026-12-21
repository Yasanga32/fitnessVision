/**
 * Automated Verification Suite — STEP 7.7: Gamification, Achievements & Engagement.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/gamification.test.ts
 */

import assert from 'node:assert/strict';

import {
  DEFAULT_USER_PREFERENCES,
  OnboardingStatus,
  USER_PROFILE_SCHEMA_VERSION,
  type UserProfile,
} from '../src/types/profile.ts';
import {
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSetStatus,
  type WorkoutHistoryEntry,
} from '../src/types/workout.ts';
import { ExerciseTrackingMode, type ExerciseTypeId } from '../src/types/exercise.ts';
import { INITIAL_WORKOUT_PROGRAMS } from '../src/workouts/workoutPrograms.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  DEFAULT_RECOMMENDATION_PREFERENCES,
  PerceivedDifficulty,
  type UserTrainingFeedback,
} from '../src/recommendations/recommendationTypes.ts';
import { generateRecommendations } from '../src/recommendations/recommendationEngine.ts';
import { computePersonalRecords } from '../src/analytics/personalRecords.ts';
import { computeTrainingConsistency } from '../src/analytics/trainingConsistency.ts';
import {
  AchievementStatus,
  GAMIFICATION_STORAGE_KEY,
  WeeklyChallengeStatus,
  XPEventType,
} from '../src/gamification/gamificationTypes.ts';
import {
  computeUserLevel,
  getTierNameForLevel,
} from '../src/gamification/levelSystem.ts';
import {
  computeDeterministicXPEvents,
  XP_REWARDS,
} from '../src/gamification/xpEngine.ts';
import { ACHIEVEMENT_REGISTRY } from '../src/gamification/achievementRegistry.ts';
import { evaluateAchievements } from '../src/gamification/achievementEngine.ts';
import { buildWeeklyChallenges } from '../src/gamification/challengeEngine.ts';
import {
  createDefaultGamificationProfile,
  GamificationRepository,
} from '../src/gamification/gamificationRepository.ts';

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
const WED_NOON_MS = new Date(2026, 11, 23, 12, 0, 0).getTime();

function makeProfile(): UserProfile {
  return {
    schemaVersion: USER_PROFILE_SCHEMA_VERSION,
    localProfileId: 'local_g1',
    accountId: null,
    displayName: 'Morgan',
    preferences: { ...DEFAULT_USER_PREFERENCES },
    onboardingStatus: OnboardingStatus.COMPLETED,
    onboardingStepIndex: 5,
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };
}

function makeWorkout(options: {
  id: string;
  finishedAtMs: number;
  exerciseId?: ExerciseTypeId;
  repsPerSet?: number;
  availabilityRatio?: number;
  status?: 'COMPLETED' | 'CANCELLED';
}): WorkoutHistoryEntry {
  const exId = options.exerciseId ?? 'squat';
  const reps = options.repsPerSet ?? 10;
  return {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    id: options.id,
    savedAtMs: options.finishedAtMs,
    summary: {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      workoutId: options.id,
      name: `Workout ${options.id}`,
      programId: 'full_body_bodyweight',
      programName: 'Full Body Bodyweight',
      status: options.status ?? 'COMPLETED',
      startedAtMs: options.finishedAtMs - 900_000,
      finishedAtMs: options.finishedAtMs,
      totalElapsedMs: 900_000,
      activeSetDurationMs: 600_000,
      restDurationMs: 300_000,
      pausedDurationMs: 0,
      totalCompletedSets: 3,
      totalCancelledSets: 0,
      totalReps: reps * 3,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'inst_1',
          exerciseId: exId,
          displayName: exId,
          trackingMode: ExerciseTrackingMode.REPETITIONS,
          selectedSide: null,
          targetSets: 3,
          targetRepsPerSet: reps,
          completedSetsCount: 3,
          cancelledSetsCount: 0,
          totalReps: reps * 3,
          performanceSummary: {
            exerciseId: exId,
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            completedCyclesCount: reps * 3,
            incompleteCyclesCount: 0,
            averageRepDurationSec: 2.2,
            averageObservedRangeOfMotion: 85,
            rangeMetricKey: 'kneeFlexion',
            rangeUnit: 'deg',
            totalTrackingInterruptions: 0,
            overallMeasurementAvailabilityRatio: options.availabilityRatio ?? 0.92,
            holdSummary: null,
          },
          sets: [1, 2, 3].map((n) => ({
            id: `${options.id}_s${n}`,
            setNumber: n,
            exerciseInstanceId: 'inst_1',
            exerciseId: exId,
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            targetReps: reps,
            actualReps: reps,
            selectedSide: null,
            startedAtMs: options.finishedAtMs - 100_000,
            completedAtMs: options.finishedAtMs,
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
  console.log('\nRunning STEP 7.7 Gamification & Achievements tests...\n');

  // 1. Deterministic XP awards, daily reward limit & zero XP for cancelled workouts
  await runTest('1. XP engine awards 100/50/25/100 deterministically, caps 1 workout/day, ignores cancelled', () => {
    const sameDayAm = new Date(2026, 11, 21, 9, 0, 0).getTime();
    const sameDayPm = new Date(2026, 11, 21, 18, 0, 0).getTime();
    const nextDay = new Date(2026, 11, 22, 10, 0, 0).getTime();

    const workouts = [
      makeWorkout({ id: 'w1', finishedAtMs: sameDayAm, repsPerSet: 10 }),
      makeWorkout({ id: 'w1_dup_day', finishedAtMs: sameDayPm, repsPerSet: 10 }),
      makeWorkout({ id: 'w2', finishedAtMs: nextDay, repsPerSet: 12 }),
      makeWorkout({ id: 'w_can', finishedAtMs: WED_NOON_MS, status: 'CANCELLED' }),
    ];

    const prs = computePersonalRecords({ completedWorkouts: workouts, feedbackHistory: [] });
    const consistency = computeTrainingConsistency({
      completedWorkouts: workouts,
      targetDaysPerWeek: 3,
      nowMs: WED_NOON_MS,
    });

    const xp1 = computeDeterministicXPEvents({
      completedWorkouts: workouts,
      personalRecords: prs,
      consistency,
      weeklyChallenges: [],
    });
    const xp2 = computeDeterministicXPEvents({
      completedWorkouts: workouts,
      personalRecords: prs,
      consistency,
      weeklyChallenges: [],
    });

    // Strict idempotency
    assert.deepEqual(xp1, xp2);
    // First workout (100) + nextDay workout (50); same-day PM capped out; cancelled ignored
    const workoutEvents = xp1.events.filter(
      (e) => e.type === XPEventType.FIRST_WORKOUT || e.type === XPEventType.COMPLETED_WORKOUT,
    );
    assert.equal(workoutEvents.length, 2);
    assert.equal(
      workoutEvents.reduce((s, e) => s + e.xpAmount, 0),
      XP_REWARDS.FIRST_WORKOUT + XP_REWARDS.COMPLETED_WORKOUT,
    );
    // PR XP (2 * 25 = 50) + Weekly Goal XP (100) + Workout XP (150) = 300
    assert.ok(xp1.events.some((e) => e.type === XPEventType.WEEKLY_GOAL));
    assert.equal(
      xp1.totalXp,
      150 + prs.length * XP_REWARDS.PERSONAL_RECORD + XP_REWARDS.WEEKLY_GOAL,
    );
  });

  // 2. Level thresholds across all 6 tiers
  await runTest('2. Level system maps XP accurately across Starter through Veteran tiers', () => {
    assert.equal(computeUserLevel(0).level, 1);
    assert.equal(computeUserLevel(0).tierName, 'Starter');
    assert.equal(computeUserLevel(150).level, 2);
    assert.equal(computeUserLevel(350).tierName, 'Explorer');
    assert.equal(computeUserLevel(900).tierName, 'Challenger');
    assert.equal(computeUserLevel(2100).tierName, 'Dedicated');
    assert.equal(computeUserLevel(3750).tierName, 'Achiever');
    assert.equal(computeUserLevel(6900).level, 16);
    assert.equal(computeUserLevel(6900).tierName, 'Veteran');
    assert.equal(getTierNameForLevel(20), 'Veteran');
  });

  // 3. Achievement registry (>=15) + quality-gated PRs + deletion reconciliation
  await runTest('3. Achievement engine has 15 achievements, blocks low-confidence PRs, and reconciles on delete', () => {
    assert.equal(ACHIEVEMENT_REGISTRY.length, 15);

    const lowConfWorkout = makeWorkout({
      id: 'w_low',
      finishedAtMs: WED_NOON_MS - DAY_MS,
      availabilityRatio: 0.45,
    });
    const prsLow = computePersonalRecords({
      completedWorkouts: [lowConfWorkout],
      feedbackHistory: [],
    });
    const achsLow = evaluateAchievements({
      completedWorkouts: [lowConfWorkout],
      personalRecords: prsLow,
      consistency: computeTrainingConsistency({
        completedWorkouts: [lowConfWorkout],
        targetDaysPerWeek: 3,
        nowMs: WED_NOON_MS,
      }),
      feedbackHistory: [],
      activePlan: null,
      existingUnlockTimestamps: {},
      nowMs: WED_NOON_MS,
    });

    assert.equal(
      achsLow.find((a) => a.definition.id === 'ach_first_workout')?.status,
      AchievementStatus.UNLOCKED,
    );
    assert.equal(
      achsLow.find((a) => a.definition.id === 'ach_first_pr')?.status,
      AchievementStatus.LOCKED,
    );
    assert.equal(
      achsLow.find((a) => a.definition.id === 'ach_workouts_5')?.status,
      AchievementStatus.IN_PROGRESS,
    );

    // Deleting the workout reconciles ach_first_workout back to LOCKED
    const achsDeleted = evaluateAchievements({
      completedWorkouts: [],
      personalRecords: [],
      consistency: computeTrainingConsistency({
        completedWorkouts: [],
        targetDaysPerWeek: 3,
        nowMs: WED_NOON_MS,
      }),
      feedbackHistory: [],
      activePlan: null,
      existingUnlockTimestamps: {},
      nowMs: WED_NOON_MS,
    });
    assert.equal(
      achsDeleted.find((a) => a.definition.id === 'ach_first_workout')?.status,
      AchievementStatus.LOCKED,
    );
  });

  // 4. Weekly challenges pause safely when pain is reported
  await runTest('4. Weekly challenges respect safety rules and pause when pain is reported', () => {
    const painFeedback: UserTrainingFeedback[] = [
      {
        id: 'fb_pain',
        workoutId: 'w1',
        programId: 'full_body_bodyweight',
        recordedAtMs: WED_NOON_MS - 3_600_000,
        perceivedDifficulty: PerceivedDifficulty.TOO_DIFFICULT,
        painReported: true,
      },
    ];
    const rec = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: painFeedback,
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_MS,
    });
    const consistency = computeTrainingConsistency({
      completedWorkouts: [],
      targetDaysPerWeek: 3,
      nowMs: WED_NOON_MS,
    });
    const challenges = buildWeeklyChallenges({
      recommendation: rec,
      consistency,
      completedWorkouts: [],
      feedbackHistory: painFeedback,
      nowMs: WED_NOON_MS,
    });
    assert.equal(challenges[0].status, WeeklyChallengeStatus.PAUSED_SAFETY);
    assert.ok(challenges[0].safetyNote?.toLowerCase().includes('pain'));
  });

  // 5. Account-scoped GamificationRepository isolation, concurrent writes, celebration dedup & corruption recovery
  await runTest('5. GamificationRepository isolates accounts, serializes concurrent writes, deduplicates celebrations, and recovers from corruption', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repoA = new GamificationRepository({ storage, accountNamespace: 'user-A' });
    const repoB = new GamificationRepository({ storage, accountNamespace: 'user-B' });

    // Concurrent acknowledgements must not overwrite each other
    await Promise.all([
      repoA.acknowledgeMilestone('milestone_ach_first_workout'),
      repoA.acknowledgeMilestone('milestone_level_2'),
      repoA.acknowledgeMilestone('milestone_ach_first_workout'), // duplicate
    ]);

    const loadedA = await repoA.loadProfile();
    assert.deepEqual(
      loadedA.profile.acknowledgedMilestoneIds.sort(),
      ['milestone_ach_first_workout', 'milestone_level_2'],
    );

    // User B is strictly isolated
    const loadedB = await repoB.loadProfile();
    assert.equal(loadedB.profile.acknowledgedMilestoneIds.length, 0);

    // Corrupt Guest key recovers cleanly
    await storage.setItem(GAMIFICATION_STORAGE_KEY, '{corrupt');
    const guestRepo = new GamificationRepository({ storage, accountNamespace: null });
    const recovered = await guestRepo.loadProfile();
    assert.equal(recovered.recoveredFromCorruption, true);
    assert.deepEqual(
      recovered.profile.preferences,
      createDefaultGamificationProfile().preferences,
    );
  });

  console.log(`\nSTEP 7.7 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
