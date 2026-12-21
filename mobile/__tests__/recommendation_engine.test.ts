/**
 * Automated Verification Suite — STEP 7.4: Intelligent Personalized Recommendation Engine.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/recommendation_engine.test.ts
 */

import assert from 'node:assert/strict';

import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  OnboardingStatus,
  TrainingDay,
  USER_PROFILE_SCHEMA_VERSION,
  UserEquipmentOption,
  type UserProfile,
} from '../src/types/profile.ts';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type WorkoutProgram,
} from '../src/types/program.ts';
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
  FormSignalKind,
  PerceivedDifficulty,
  PlanDayStatus,
  ProgressionAction,
  ProgressionVariable,
  RECOMMENDATION_STORAGE_KEY,
  RecommendationConfidence,
  RecoveryReadinessLevel,
  type UserTrainingFeedback,
} from '../src/recommendations/recommendationTypes.ts';
import { generateRecommendations } from '../src/recommendations/recommendationEngine.ts';
import {
  getWeekStartIso,
  substituteWeeklyPlanDay,
} from '../src/recommendations/trainingPlanGenerator.ts';
import { RecommendationRepository } from '../src/recommendations/recommendationRepository.ts';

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

// Wednesday 2026-12-23 12:00:00 UTC (Week starts Monday 2026-12-21)
const WED_NOON_UTC = Date.UTC(2026, 11, 23, 12, 0, 0);
const MON_NOON_UTC = Date.UTC(2026, 11, 21, 12, 0, 0);

function makeProfile(
  prefOverrides: Partial<UserProfile['preferences']> = {},
): UserProfile {
  return {
    schemaVersion: USER_PROFILE_SCHEMA_VERSION,
    localProfileId: 'local_rec_1',
    accountId: null,
    displayName: 'Taylor',
    preferences: {
      ...DEFAULT_USER_PREFERENCES,
      ...prefOverrides,
    },
    onboardingStatus: OnboardingStatus.COMPLETED,
    onboardingStepIndex: 5,
    createdAtMs: 1_000,
    updatedAtMs: 2_000,
  };
}

function makeHistoryEntry(options: {
  id: string;
  programId?: string;
  finishedAtMs: number;
  exerciseId?: ExerciseTypeId;
  targetReps?: number;
  actualReps?: number;
  availabilityRatio?: number;
  incompleteCycles?: number;
}): WorkoutHistoryEntry {
  const exId = options.exerciseId ?? 'squat';
  const targetReps = options.targetReps ?? 10;
  const actualReps = options.actualReps ?? 10;
  return {
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    id: options.id,
    savedAtMs: options.finishedAtMs,
    summary: {
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      workoutId: options.id,
      name: `Workout ${options.id}`,
      programId: options.programId ?? 'full_body_bodyweight',
      programName: 'Full Body Bodyweight',
      status: 'COMPLETED',
      startedAtMs: options.finishedAtMs - 900_000,
      finishedAtMs: options.finishedAtMs,
      totalElapsedMs: 900_000,
      activeSetDurationMs: 600_000,
      restDurationMs: 300_000,
      pausedDurationMs: 0,
      totalCompletedSets: 3,
      totalCancelledSets: 0,
      totalReps: actualReps * 3,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'inst_1',
          exerciseId: exId,
          displayName: exId === 'squat' ? 'Squat' : 'Bicep Curl',
          trackingMode: ExerciseTrackingMode.REPETITIONS,
          selectedSide: null,
          targetSets: 3,
          targetRepsPerSet: targetReps,
          completedSetsCount: 3,
          cancelledSetsCount: 0,
          totalReps: actualReps * 3,
          performanceSummary: {
            exerciseId: exId,
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            completedCyclesCount: actualReps * 3,
            incompleteCyclesCount: options.incompleteCycles ?? 0,
            averageRepDurationSec: 2.5,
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
            targetReps,
            actualReps,
            selectedSide: null,
            startedAtMs: options.finishedAtMs - 300_000,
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
  console.log('\nRunning STEP 7.4 Personalized Recommendation Engine tests...\n');

  // 1. New-user fallback recommendations & UNKNOWN recovery
  await runTest('1. New user with null profile & empty history gets safe bodyweight fallback and UNKNOWN recovery', () => {
    const res = generateRecommendations({
      profile: null,
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });

    assert.ok(res.todayRecommendation !== null);
    assert.equal(res.todayRecommendation.program.equipment, ProgramEquipment.BODYWEIGHT);
    assert.equal(res.todayRecommendation.confidence, RecommendationConfidence.LOW);
    assert.equal(res.usedFallback, true);
    assert.equal(res.recovery.level, RecoveryReadinessLevel.UNKNOWN);
    assert.equal(res.recovery.isMedicalAssessment, false);
    assert.ok(res.recovery.unknownFactors.length > 0);
    assert.ok(res.todayRecommendation.reasons.length > 0);
  });

  // 2. Hard equipment constraint: NO_EQUIPMENT never recommends dumbbell programs
  await runTest('2. NO_EQUIPMENT strictly excludes dumbbell and mixed templates', () => {
    const profile = makeProfile({
      fitnessGoal: FitnessGoal.BUILD_MUSCLE,
      availableEquipment: UserEquipmentOption.NO_EQUIPMENT,
    });
    const res = generateRecommendations({
      profile,
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });

    assert.ok(res.rankedWorkouts.length > 0);
    for (const rec of res.rankedWorkouts) {
      assert.equal(rec.program.equipment, ProgramEquipment.BODYWEIGHT);
    }
  });

  // 3. Goal & duration alignment
  await runTest('3. Goal and duration preferences influence deterministic ranking', () => {
    const enduranceProfile = makeProfile({
      fitnessGoal: FitnessGoal.IMPROVE_ENDURANCE,
      experienceLevel: ExperienceLevel.INTERMEDIATE,
      availableEquipment: UserEquipmentOption.NO_EQUIPMENT,
      preferredDurationMin: 15,
    });
    const resEndurance = generateRecommendations({
      profile: enduranceProfile,
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    });
    assert.equal(resEndurance.rankedWorkouts[0].program.id, 'bodyweight_cardio');

    const strengthProfile = makeProfile({
      fitnessGoal: FitnessGoal.IMPROVE_STRENGTH,
      experienceLevel: ExperienceLevel.INTERMEDIATE,
      availableEquipment: UserEquipmentOption.DUMBBELLS,
      preferredDurationMin: 30,
    });
    const resStrength = generateRecommendations({
      profile: strengthProfile,
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    });
    assert.equal(resStrength.rankedWorkouts[0].program.id, 'dumbbell_strength');
  });

  // 4. Unsupported exercise exclusion
  await runTest('4. Programs containing unsupported exercises are hard-filtered out', () => {
    const fakeUnsupportedProgram: WorkoutProgram = {
      ...INITIAL_WORKOUT_PROGRAMS[0],
      id: 'unsupported_pullup_program',
      name: 'Pull-Up Routine',
      exercises: [
        {
          ...INITIAL_WORKOUT_PROGRAMS[0].exercises[0],
          exerciseId: 'unknown' as ExerciseTypeId,
        },
      ],
    };
    const res = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: [fakeUnsupportedProgram, ...INITIAL_WORKOUT_PROGRAMS],
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    });
    assert.equal(
      res.rankedWorkouts.some((r) => r.program.id === 'unsupported_pullup_program'),
      false,
    );
  });

  // 5. Determinism: identical inputs produce identical ranking order
  await runTest('5. Ranking and weekly plan generation are strictly deterministic', () => {
    const input = {
      profile: makeProfile({ availableEquipment: UserEquipmentOption.DUMBBELLS }),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    };
    const r1 = generateRecommendations(input);
    const r2 = generateRecommendations(input);
    assert.deepEqual(
      r1.rankedWorkouts.map((w) => [w.program.id, w.score]),
      r2.rankedWorkouts.map((w) => [w.program.id, w.score]),
    );
    assert.deepEqual(r1.weeklyPlan.days, r2.weeklyPlan.days);
  });

  // 6. Weekly plan preferred days, rest days, missed workouts & substitution
  await runTest('6. Weekly plan respects preferred days, marks missed days without inflating volume, and supports substitution', () => {
    const res = generateRecommendations({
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
      nowMs: WED_NOON_UTC, // Wednesday -> Monday was missed
    });

    assert.equal(res.weeklyPlan.weekStartIso, getWeekStartIso(WED_NOON_UTC));
    assert.equal(res.weeklyPlan.scheduledCount, 3);
    assert.equal(res.weeklyPlan.days[0].status, PlanDayStatus.MISSED); // MON missed
    assert.equal(res.weeklyPlan.days[1].isRestDay, true); // TUE rest
    assert.equal(res.weeklyPlan.days[2].status, PlanDayStatus.SCHEDULED); // WED scheduled
    // Missed workout must NOT inflate Wednesday's duration
    const wedProgram = INITIAL_WORKOUT_PROGRAMS.find(
      (p) => p.id === res.weeklyPlan.days[2].programId,
    );
    assert.equal(
      res.weeklyPlan.days[2].estimatedDurationMin,
      wedProgram?.estimatedDurationMin,
    );

    // Manual substitution on Friday
    const alt = res.alternatives[0];
    assert.ok(alt);
    const substituted = substituteWeeklyPlanDay(res.weeklyPlan, TrainingDay.FRI, alt);
    assert.equal(substituted.days[4].programId, alt.program.id);
    assert.equal(substituted.days[4].isManualSubstitution, true);
  });

  // 7. Progressive overload: insufficient history (<2) vs >=2 consistent sessions
  await runTest('7. Progressive overload requires >=2 sessions and suggests one conservative variable with user acceptance', () => {
    const oneSession = [
      makeHistoryEntry({ id: 'w1', finishedAtMs: MON_NOON_UTC - 86_400_000 * 2 }),
    ];
    const res1 = generateRecommendations({
      profile: makeProfile(),
      history: oneSession,
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });
    assert.equal(res1.progressions.length, 0);

    const twoSessions = [
      makeHistoryEntry({ id: 'w2', finishedAtMs: MON_NOON_UTC }),
      makeHistoryEntry({ id: 'w1', finishedAtMs: MON_NOON_UTC - 86_400_000 * 3 }),
    ];
    const res2 = generateRecommendations({
      profile: makeProfile(),
      history: twoSessions,
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });
    assert.equal(res2.progressions.length, 1);
    assert.equal(res2.progressions[0].action, ProgressionAction.INCREASE);
    assert.equal(res2.progressions[0].variable, ProgressionVariable.REPS);
    assert.equal(res2.progressions[0].suggestedValue, 11);
    assert.equal(res2.progressions[0].requiresUserAcceptance, true);
    assert.equal(res2.progressions[0].accepted, false);
  });

  // 8. Weight progression only with user-entered resistance across >=2 sessions
  await runTest('8. Weight progression triggers only when reliable user-entered weight exists across >=2 sessions', () => {
    const twoSessions = [
      makeHistoryEntry({ id: 'w2', exerciseId: 'bicep_curl', finishedAtMs: MON_NOON_UTC }),
      makeHistoryEntry({
        id: 'w1',
        exerciseId: 'bicep_curl',
        finishedAtMs: MON_NOON_UTC - 86_400_000 * 3,
      }),
    ];
    const feedback: UserTrainingFeedback[] = [
      {
        id: 'f2',
        workoutId: 'w2',
        programId: 'upper_body_dumbbell',
        recordedAtMs: MON_NOON_UTC,
        perceivedDifficulty: PerceivedDifficulty.TOO_EASY,
        userEnteredWeightKg: 10,
      },
      {
        id: 'f1',
        workoutId: 'w1',
        programId: 'upper_body_dumbbell',
        recordedAtMs: MON_NOON_UTC - 86_400_000 * 3,
        perceivedDifficulty: PerceivedDifficulty.TOO_EASY,
        userEnteredWeightKg: 10,
      },
    ];
    const res = generateRecommendations({
      profile: makeProfile({ availableEquipment: UserEquipmentOption.DUMBBELLS }),
      history: twoSessions,
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: feedback,
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });
    assert.equal(res.progressions[0].variable, ProgressionVariable.WEIGHT_KG);
    assert.equal(res.progressions[0].suggestedValue, 12.5);
  });

  // 9. Form confidence vs reliable incomplete cycles
  await runTest('9. Low tracking confidence is not treated as poor form; reliable incomplete cycles reduce difficulty', () => {
    const lowConfHistory = [
      makeHistoryEntry({
        id: 'w2',
        finishedAtMs: MON_NOON_UTC,
        availabilityRatio: 0.45,
        incompleteCycles: 4,
      }),
      makeHistoryEntry({
        id: 'w1',
        finishedAtMs: MON_NOON_UTC - 86_400_000 * 3,
        availabilityRatio: 0.5,
        incompleteCycles: 3,
      }),
    ];
    const resLow = generateRecommendations({
      profile: makeProfile(),
      history: lowConfHistory,
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });
    assert.equal(resLow.formSignals[0].kind, FormSignalKind.LOW_TRACKING_CONFIDENCE);
    assert.equal(resLow.progressions.length, 0);

    const reliableIncomplete = [
      makeHistoryEntry({
        id: 'w2',
        finishedAtMs: MON_NOON_UTC,
        availabilityRatio: 0.92,
        incompleteCycles: 2,
      }),
      makeHistoryEntry({
        id: 'w1',
        finishedAtMs: MON_NOON_UTC - 86_400_000 * 3,
        availabilityRatio: 0.95,
        incompleteCycles: 2,
      }),
    ];
    const resInc = generateRecommendations({
      profile: makeProfile(),
      history: reliableIncomplete,
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });
    assert.equal(resInc.formSignals[0].kind, FormSignalKind.REPEATED_INCOMPLETE_CYCLES);
    assert.equal(resInc.progressions[0].action, ProgressionAction.REDUCE);
  });

  // 10. Pain reported blocks progression and recommends rest with safety guidance
  await runTest('10. Pain feedback forces REST_RECOMMENDED, blocks progression, and provides safety guidance', () => {
    const twoSessions = [
      makeHistoryEntry({ id: 'w2', finishedAtMs: MON_NOON_UTC }),
      makeHistoryEntry({ id: 'w1', finishedAtMs: MON_NOON_UTC - 86_400_000 * 3 }),
    ];
    const painFb: UserTrainingFeedback[] = [
      {
        id: 'fp',
        workoutId: 'w2',
        programId: 'full_body_bodyweight',
        recordedAtMs: WED_NOON_UTC - 3_600_000,
        perceivedDifficulty: PerceivedDifficulty.TOO_DIFFICULT,
        painReported: true,
      },
    ];
    const res = generateRecommendations({
      profile: makeProfile(),
      history: twoSessions,
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: painFb,
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: WED_NOON_UTC,
    });
    assert.equal(res.recovery.level, RecoveryReadinessLevel.REST_RECOMMENDED);
    assert.equal(res.recovery.painReported, true);
    assert.equal(res.isRestDayToday, true);
    assert.equal(res.progressions.length, 0);
    assert.ok(res.restDayMessage?.toLowerCase().includes('pain'));
  });

  // 11. Dismissals & transparent fallback when all dismissed
  await runTest('11. Dismissing primary recommendation rotates to alternative and falls back if all dismissed', () => {
    const base = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    });
    const firstId = base.rankedWorkouts[0].program.id;

    const afterDismiss = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: [firstId],
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    });
    assert.notEqual(afterDismiss.rankedWorkouts[0].program.id, firstId);

    const allIds = INITIAL_WORKOUT_PROGRAMS.map((p) => p.id);
    const allDismissed = generateRecommendations({
      profile: makeProfile(),
      history: [],
      programs: INITIAL_WORKOUT_PROGRAMS,
      feedbackHistory: [],
      preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
      dismissedProgramIds: allIds,
      acceptedProgressionIds: [],
      existingPlan: null,
      nowMs: MON_NOON_UTC,
    });
    assert.equal(allDismissed.usedFallback, true);
    assert.ok(allDismissed.rankedWorkouts.length > 0);
  });

  // 12. Account-scoped RecommendationRepository isolation & corruption recovery
  await runTest('12. RecommendationRepository isolates Guest, User A, and User B and recovers from corruption', async () => {
    const storage = new InMemoryKeyValueStorage();
    const guestRepo = new RecommendationRepository(storage, () => 1000, null);
    const userARepo = new RecommendationRepository(storage, () => 2000, 'user-A');
    const userBRepo = new RecommendationRepository(storage, () => 3000, 'user-B');

    const loadedA = await userARepo.loadState();
    await userARepo.saveState({
      ...loadedA.state,
      preferences: { ...loadedA.state.preferences, daysPerWeek: 5 },
      dismissedProgramIds: ['core_workout'],
    });

    // User B and Guest must NOT see User A's preferences or dismissals
    const loadedB = await userBRepo.loadState();
    const loadedGuest = await guestRepo.loadState();
    assert.equal(loadedB.state.preferences.daysPerWeek, 3);
    assert.equal(loadedB.state.dismissedProgramIds.length, 0);
    assert.equal(loadedGuest.state.preferences.daysPerWeek, 3);

    // Corrupt Guest key -> recovers cleanly without throwing
    await storage.setItem(RECOMMENDATION_STORAGE_KEY, '{not-valid-json');
    const recovered = await guestRepo.loadState();
    assert.equal(recovered.recoveredFromCorruption, true);
    assert.equal(recovered.state.preferences.daysPerWeek, 3);
  });

  console.log(`\nSTEP 7.4 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
