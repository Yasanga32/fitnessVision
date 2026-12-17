/**
 * Automated verification suite for STEP 7.2 — Personalized Onboarding & Local
 * User Profiles.
 *
 * Tests:
 * 1. Fresh-install onboarding detection, completed & skipped relaunch, and
 *    unfinished workout recovery protection.
 * 2. Interrupted onboarding progress persistence & resume.
 * 3. Profile creation, updates, persistence across repository restart, and
 *    corrupted stored profile recovery.
 * 4. Preference reset preserves local workout history (isolated storage keys).
 * 5. Equipment-compatible workout suggestions, duration/experience ranking,
 *    and empty-catalog fallback behavior.
 */

import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  OnboardingStatus,
  TrainingDay,
  USER_PROFILE_STORAGE_KEY,
  UserEquipmentOption,
} from '../src/types/profile.ts';
import { UserProfileRepository } from '../src/profile/userProfileRepository.ts';
import {
  buildPersonalizedWorkoutSuggestions,
  getDefaultEquipmentFilterForProfile,
  shouldShowOnboardingOnLaunch,
} from '../src/profile/profilePersonalization.ts';
import { INITIAL_WORKOUT_PROGRAMS } from '../src/workouts/workoutPrograms.ts';
import { ProgramEquipment } from '../src/types/program.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  type WorkoutSummary,
} from '../src/types/workout.ts';
import { ExerciseId } from '../src/types/exercise.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL: ${message}`);
  }
}

// ===========================================================================
// SUITE 1: First-Launch Detection, Interrupted Resume, Persistence & Recovery
// ===========================================================================
console.log('=== SUITE 1: Profile Repository & Onboarding Lifecycle ===');
{
  const storage = new InMemoryKeyValueStorage();
  const repo = new UserProfileRepository(storage, () => 100_000);

  // Fresh install: no stored profile -> onboarding should show
  const initial = await repo.loadProfile();
  assert(
    initial.ok && initial.profile === null && !initial.recoveredFromCorruption,
    'Fresh install returns null profile cleanly',
  );
  assert(
    shouldShowOnboardingOnLaunch(initial.profile, false) === true,
    'Fresh install triggers first-launch onboarding',
  );
  assert(
    shouldShowOnboardingOnLaunch(initial.profile, true) === false,
    'Pending recoverable workout suppresses onboarding so recovery is never overwritten',
  );

  // Save interrupted onboarding progress at step 3
  const stepSave = await repo.saveOnboardingProgress(
    3,
    {
      fitnessGoal: FitnessGoal.BUILD_MUSCLE,
      experienceLevel: ExperienceLevel.INTERMEDIATE,
      availableEquipment: UserEquipmentOption.DUMBBELLS,
      preferredDurationMin: 20,
      preferredTrainingDays: [TrainingDay.MON, TrainingDay.WED],
    },
    '  Alex  ',
  );
  assert(
    stepSave.ok &&
      stepSave.profile.onboardingStatus === OnboardingStatus.IN_PROGRESS &&
      stepSave.profile.onboardingStepIndex === 3 &&
      stepSave.profile.displayName === 'Alex',
    'Interrupted onboarding saves step index 3 and sanitized display name',
  );

  // Simulate app restart with a fresh repository instance on the same storage
  const repoAfterRestart = new UserProfileRepository(storage, () => 200_000);
  const resumed = await repoAfterRestart.loadProfile();
  assert(
    resumed.ok &&
      resumed.profile?.onboardingStatus === OnboardingStatus.IN_PROGRESS &&
      resumed.profile?.onboardingStepIndex === 3 &&
      shouldShowOnboardingOnLaunch(resumed.profile, false) === true,
    'Interrupted onboarding resumes at saved step after restart',
  );

  // Complete onboarding -> relaunch must NOT show onboarding again
  const completed = await repoAfterRestart.updateProfile({
    onboardingStatus: OnboardingStatus.COMPLETED,
    onboardingStepIndex: 5,
  });
  assert(
    completed.ok &&
      shouldShowOnboardingOnLaunch(completed.profile, false) === false,
    'Completed onboarding does not reappear on subsequent launches',
  );

  // Skipped onboarding -> relaunch must NOT show onboarding again
  const skipped = await repoAfterRestart.updateProfile({
    onboardingStatus: OnboardingStatus.SKIPPED,
  });
  assert(
    skipped.ok && shouldShowOnboardingOnLaunch(skipped.profile, false) === false,
    'Skipped onboarding does not reappear on subsequent launches',
  );

  // Save a workout in the same underlying storage, then reset profile preferences
  const workoutRepo = new WorkoutRepository(storage);
  const sampleSummary: WorkoutSummary = {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    workoutId: 'w_preserve_1',
    name: 'Preserved Squat',
    status: 'COMPLETED',
    startedAtMs: 1000,
    finishedAtMs: 61000,
    totalElapsedMs: 60000,
    activeSetDurationMs: 40000,
    restDurationMs: 20000,
    pausedDurationMs: 0,
    totalCompletedSets: 1,
    totalCancelledSets: 0,
    totalReps: 10,
    exercises: [
      {
        instanceId: 'ex_1',
        exerciseId: ExerciseId.SQUAT,
        displayName: 'Squat',
        selectedSide: null,
        targetSets: 1,
        targetRepsPerSet: 10,
        completedSetsCount: 1,
        cancelledSetsCount: 0,
        totalReps: 10,
        sets: [],
      },
    ],
    repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
  };
  await workoutRepo.saveCompletedWorkout(sampleSummary);

  const resetRes = await repoAfterRestart.resetPreferences();
  const historyAfterReset = await workoutRepo.loadWorkoutHistory();
  assert(
    resetRes.ok &&
      resetRes.profile.preferences.availableEquipment ===
        DEFAULT_USER_PREFERENCES.availableEquipment &&
      historyAfterReset.ok &&
      historyAfterReset.entries.length === 1,
    'Resetting profile preferences restores defaults without deleting workout history',
  );

  // Corrupt stored profile JSON -> safe recovery to defaults
  await storage.setItem(USER_PROFILE_STORAGE_KEY, '{"schemaVersion":999,"bad":true}');
  const recovered = await repoAfterRestart.loadProfile();
  assert(
    recovered.ok &&
      recovered.recoveredFromCorruption === true &&
      recovered.profile !== null &&
      recovered.profile.accountId === null,
    'Invalid stored profile recovers cleanly to safe defaults with accountId=null',
  );
}

// ===========================================================================
// SUITE 2: Local Personalization & Fallback Behavior
// ===========================================================================
console.log('=== SUITE 2: Equipment-Compatible Personalization & Fallback ===');
{
  // NO_EQUIPMENT user receives only BODYWEIGHT programs
  const bwSuggestions = buildPersonalizedWorkoutSuggestions(
    INITIAL_WORKOUT_PROGRAMS,
    {
      ...DEFAULT_USER_PREFERENCES,
      availableEquipment: UserEquipmentOption.NO_EQUIPMENT,
      experienceLevel: ExperienceLevel.BEGINNER,
      preferredDurationMin: 15,
    },
  );
  assert(
    bwSuggestions.primarySuggestion !== null &&
      bwSuggestions.compatiblePrograms.every(
        (p) => p.equipment === ProgramEquipment.BODYWEIGHT,
      ) &&
      bwSuggestions.defaultEquipmentFilter === ProgramEquipment.BODYWEIGHT,
    'NO_EQUIPMENT preference filters suggestions strictly to BODYWEIGHT templates',
  );

  // DUMBBELLS user can access all 6 programs
  const dbSuggestions = buildPersonalizedWorkoutSuggestions(
    INITIAL_WORKOUT_PROGRAMS,
    {
      ...DEFAULT_USER_PREFERENCES,
      availableEquipment: UserEquipmentOption.DUMBBELLS,
      experienceLevel: ExperienceLevel.INTERMEDIATE,
      preferredDurationMin: 20,
    },
  );
  assert(
    dbSuggestions.compatiblePrograms.length === 6 &&
      dbSuggestions.defaultEquipmentFilter === 'ALL',
    'DUMBBELLS preference includes all 6 compatible programs',
  );

  // Empty catalog fallback
  const emptyFallback = buildPersonalizedWorkoutSuggestions(
    [],
    DEFAULT_USER_PREFERENCES,
  );
  assert(
    emptyFallback.usedFallback === true &&
      emptyFallback.primarySuggestion === null &&
      emptyFallback.fallbackReason !== null,
    'Empty catalog produces transparent fallback reason',
  );

  // Default filter helper
  const filterNull = getDefaultEquipmentFilterForProfile(null);
  assert(filterNull === 'ALL', 'Null profile defaults workout library filter to ALL');
}

console.log(
  `\nSTEP 7.2 User Profile & Onboarding Tests: ${passed} passed, ${failed} failed`,
);
if (failed > 0) {
  process.exit(1);
}
