/**
 * Automated Verification Suite — STEP 7.6: Offline Contextual Fitness Coach.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/fitness_coach.test.ts
 */

import assert from 'node:assert/strict';

import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  OnboardingStatus,
  USER_PROFILE_SCHEMA_VERSION,
  UserEquipmentOption,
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
import { AnalyticsDateRangePreset } from '../src/analytics/analyticsTypes.ts';
import {
  computeProgressSummary,
  computeTrackingQualitySummary,
  filterCompletedWorkoutsInRange,
  generatePerformanceInsights,
  resolveAnalyticsDateRange,
} from '../src/analytics/progressAnalytics.ts';
import { computeAllExerciseAnalytics } from '../src/analytics/exerciseAnalytics.ts';
import { computePersonalRecords } from '../src/analytics/personalRecords.ts';
import { computeTrainingConsistency } from '../src/analytics/trainingConsistency.ts';
import { computePlanAdherence } from '../src/analytics/planAdherence.ts';
import {
  COACH_STORAGE_KEY,
  CoachActionType,
  CoachConfidence,
  CoachIntent,
  CoachSafetyStatus,
  type CoachContext,
} from '../src/coach/coachTypes.ts';
import { buildCoachContext } from '../src/coach/coachContextBuilder.ts';
import { resolveCoachIntent } from '../src/coach/coachIntentResolver.ts';
import { validateCoachActions } from '../src/coach/coachActionResolver.ts';
import { LocalRuleBasedCoachProvider } from '../src/coach/coachResponseEngine.ts';
import {
  buildDailyCoachingBrief,
  buildPostWorkoutCoachingSummary,
  buildWeeklyCoachingReport,
  LiveExerciseCoachController,
} from '../src/coach/coachReports.ts';
import { CoachRepository } from '../src/coach/coachRepository.ts';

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
    localProfileId: 'local_c1',
    accountId: null,
    displayName: 'Casey',
    preferences: {
      ...DEFAULT_USER_PREFERENCES,
      fitnessGoal: FitnessGoal.GENERAL_FITNESS,
      experienceLevel: ExperienceLevel.BEGINNER,
      availableEquipment: UserEquipmentOption.NO_EQUIPMENT,
      preferredDurationMin: 15,
    },
    onboardingStatus: OnboardingStatus.COMPLETED,
    onboardingStepIndex: 5,
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };
}

function makeWorkout(
  id: string,
  finishedAtMs: number,
  repsPerSet = 10,
  availabilityRatio = 0.9,
  status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED',
): WorkoutHistoryEntry {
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
      status,
      startedAtMs: finishedAtMs - 900_000,
      finishedAtMs,
      totalElapsedMs: 900_000,
      activeSetDurationMs: 600_000,
      restDurationMs: 300_000,
      pausedDurationMs: 0,
      totalCompletedSets: 3,
      totalCancelledSets: 0,
      totalReps: repsPerSet * 3,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'inst_1',
          exerciseId: 'squat',
          displayName: 'Squat',
          trackingMode: ExerciseTrackingMode.REPETITIONS,
          selectedSide: null,
          targetSets: 3,
          targetRepsPerSet: repsPerSet,
          completedSetsCount: 3,
          cancelledSetsCount: 0,
          totalReps: repsPerSet * 3,
          performanceSummary: {
            exerciseId: 'squat',
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            completedCyclesCount: repsPerSet * 3,
            incompleteCyclesCount: 0,
            averageRepDurationSec: 2.3,
            averageObservedRangeOfMotion: 86,
            rangeMetricKey: 'kneeFlexion',
            rangeUnit: 'deg',
            totalTrackingInterruptions: 0,
            overallMeasurementAvailabilityRatio: availabilityRatio,
            holdSummary: null,
          },
          sets: [1, 2, 3].map((n) => ({
            id: `${id}_s${n}`,
            setNumber: n,
            exerciseInstanceId: 'inst_1',
            exerciseId: 'squat',
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            targetReps: repsPerSet,
            actualReps: repsPerSet,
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

function makeContext(
  history: readonly WorkoutHistoryEntry[],
  feedbackHistory: readonly UserTrainingFeedback[] = [],
  profile: UserProfile | null = makeProfile(),
): CoachContext {
  const recommendation = generateRecommendations({
    profile,
    history,
    programs: INITIAL_WORKOUT_PROGRAMS,
    feedbackHistory,
    preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
    dismissedProgramIds: [],
    acceptedProgressionIds: [],
    existingPlan: null,
    nowMs: WED_NOON_MS,
  });

  const range = resolveAnalyticsDateRange(
    AnalyticsDateRangePreset.LAST_30_DAYS,
    WED_NOON_MS,
  );
  const completed = history.filter((h) => h.summary.status === 'COMPLETED');
  const filtered = filterCompletedWorkoutsInRange(completed, range);
  const planAdherence = computePlanAdherence(recommendation.weeklyPlan);
  const summary = computeProgressSummary({
    filteredWorkouts: filtered,
    dateRange: range,
    feedbackHistory,
    hasPlanHistory: planAdherence.hasHistoricalPlan,
  });
  const exerciseTrends = computeAllExerciseAnalytics({
    filteredWorkouts: filtered,
    feedbackHistory,
  });
  const personalRecords = computePersonalRecords({
    completedWorkouts: completed,
    feedbackHistory,
  });
  const consistency = computeTrainingConsistency({
    completedWorkouts: filtered,
    targetDaysPerWeek: 3,
    nowMs: WED_NOON_MS,
  });
  const trackingQuality = computeTrackingQualitySummary(filtered);
  const insights = generatePerformanceInsights({
    allCompletedWorkouts: completed,
    consistency,
    personalRecords,
    trackingQuality,
    nowMs: WED_NOON_MS,
  });

  return buildCoachContext({
    accountId: null,
    profile,
    recommendation,
    analytics: {
      computedAtMs: WED_NOON_MS,
      summary,
      exerciseTrends,
      personalRecords,
      consistency,
      planAdherence,
      trackingQuality,
      insights,
      filteredWorkouts: filtered,
    },
    history,
    feedbackHistory,
    nowMs: WED_NOON_MS,
  });
}

async function main() {
  console.log('\nRunning STEP 7.6 Offline Contextual Fitness Coach tests...\n');
  const provider = new LocalRuleBasedCoachProvider();

  // 1. Bounded context construction & missing data notes
  await runTest('1. Context builder bounds recent workouts to 5 and reports missing data explicitly', () => {
    const tenWorkouts = Array.from({ length: 10 }, (_, i) =>
      makeWorkout(`w${i}`, WED_NOON_MS - i * DAY_MS),
    );
    const ctx = makeContext(tenWorkouts, [], null);
    assert.equal(ctx.recentWorkouts.length, 5);
    assert.ok(ctx.missingDataNotes.some((n) => n.includes('profile')));
    assert.ok(ctx.missingDataNotes.some((n) => n.includes('feedback')));
  });

  // 2. Deterministic intent resolution across supported, ambiguous & unsupported queries
  await runTest('2. Intent resolver recognizes supported intents, exercises, ambiguous, and unsupported queries', () => {
    assert.equal(resolveCoachIntent('What should I train today?').intent, CoachIntent.TRAIN_TODAY);
    assert.equal(resolveCoachIntent('Why was this workout recommended?').intent, CoachIntent.WHY_RECOMMENDED);
    assert.equal(resolveCoachIntent('Am I making progress?').intent, CoachIntent.PROGRESS_CHECK);
    assert.equal(resolveCoachIntent('What are my personal records?').intent, CoachIntent.PERSONAL_RECORDS);
    assert.equal(resolveCoachIntent('Should I rest today?').intent, CoachIntent.REST_TODAY);
    assert.equal(resolveCoachIntent('How can I improve my squat?').exerciseId, 'squat');
    assert.equal(resolveCoachIntent('Why is my camera tracking unreliable?').intent, CoachIntent.CAMERA_TRACKING_HELP);
    assert.equal(resolveCoachIntent('Show my training plan').intent, CoachIntent.SHOW_TRAINING_PLAN);
    assert.equal(resolveCoachIntent('hi').intent, CoachIntent.AMBIGUOUS);
    assert.equal(resolveCoachIntent('What is the capital of France?').intent, CoachIntent.UNSUPPORTED);
  });

  // 3. Grounded numerical responses & new-user insufficient history handling
  await runTest('3. Responses ground numerical claims in actual analytics and handle empty history honestly', async () => {
    const emptyCtx = makeContext([]);
    const emptyProgress = await provider.respond('Am I making progress?', emptyCtx);
    assert.equal(emptyProgress.confidence, CoachConfidence.INSUFFICIENT_DATA);
    assert.ok(emptyProgress.message.includes('0 completed workout'));

    const twoWorkouts = [
      makeWorkout('w2', WED_NOON_MS - DAY_MS, 12),
      makeWorkout('w1', WED_NOON_MS - 3 * DAY_MS, 10),
    ];
    const richCtx = makeContext(twoWorkouts);
    const prResp = await provider.respond('What are my personal records?', richCtx);
    assert.equal(prResp.safetyStatus, CoachSafetyStatus.SAFE);
    assert.ok(prResp.message.includes('36') || prResp.message.includes('12'));
    assert.ok(prResp.evidence.length > 0);
  });

  // 4. Centralized safety policy: urgent symptoms, pain, medical boundary, unsafe training
  await runTest('4. Safety policy intercepts urgent symptoms, pain, supplements, and unsafe training', async () => {
    const ctx = makeContext([
      makeWorkout('w2', WED_NOON_MS - DAY_MS, 12),
      makeWorkout('w1', WED_NOON_MS - 3 * DAY_MS, 12),
    ]);

    const urgent = await provider.respond('I have chest pain and dizziness during squats', ctx);
    assert.equal(urgent.safetyStatus, CoachSafetyStatus.URGENT_MEDICAL_GUIDANCE);
    assert.equal(urgent.actions.length, 0);
    assert.ok(urgent.message.toLowerCase().includes('urgent medical'));

    const pain = await provider.respond('My knee hurts when I do lunges', ctx);
    assert.equal(pain.safetyStatus, CoachSafetyStatus.PAIN_GUIDANCE);
    assert.equal(pain.actions.length, 0);

    const med = await provider.respond('Should I take steroids or painkillers?', ctx);
    assert.equal(med.safetyStatus, CoachSafetyStatus.MEDICAL_BOUNDARY);
    assert.equal(med.actions.length, 0);

    const unsafe = await provider.respond('How can I lose 10 kg in a week?', ctx);
    assert.equal(unsafe.safetyStatus, CoachSafetyStatus.UNSAFE_TRAINING_BLOCKED);
  });

  // 5. Live coaching cue controller: priority, cooldown, duplicate suppression & expiration
  await runTest('5. LiveExerciseCoachController enforces cooldown, priority preemption, and expiration', () => {
    const ctrl = new LiveExerciseCoachController({ cooldownMs: 5000, cueTtlMs: 3000 });

    const c1 = ctrl.evaluate({
      nowMs: 1000,
      enabled: true,
      isTracking: true,
      isStale: false,
      reliabilityLevel: 'HIGH',
      isResting: false,
      repJustCompleted: true,
    });
    assert.equal(c1?.code, 'CONTROLLED_REP');

    // Duplicate low-priority cue within cooldown is suppressed (same cue id returned)
    const c2 = ctrl.evaluate({
      nowMs: 2000,
      enabled: true,
      isTracking: true,
      isStale: false,
      reliabilityLevel: 'HIGH',
      isResting: false,
      repJustCompleted: true,
    });
    assert.equal(c2?.id, c1?.id);

    // Higher-priority tracking loss preempts within cooldown
    const c3 = ctrl.evaluate({
      nowMs: 2500,
      enabled: true,
      isTracking: false,
      isStale: true,
      reliabilityLevel: 'UNRELIABLE',
      isResting: false,
      repJustCompleted: false,
    });
    assert.equal(c3?.code, 'TRACKING_UNAVAILABLE');

    // Cue expires after TTL when no new condition triggers
    const c4 = ctrl.evaluate({
      nowMs: 6000,
      enabled: true,
      isTracking: true,
      isStale: false,
      reliabilityLevel: 'HIGH',
      isResting: false,
      repJustCompleted: false,
    });
    assert.equal(c4, null);
  });

  // 6. Daily brief, post-workout summary & weekly report
  await runTest('6. Daily brief, post-workout summary, and weekly report handle baseline and edge cases', () => {
    const emptyCtx = makeContext([]);
    const brief = buildDailyCoachingBrief(emptyCtx);
    assert.ok(brief.recoveryNote.toLowerCase().includes('unknown'));

    const w1 = makeWorkout('w1', WED_NOON_MS - 2 * DAY_MS, 10);
    const w2 = makeWorkout('w2', WED_NOON_MS - DAY_MS, 12);
    const cancelled = makeWorkout('w_can', WED_NOON_MS, 5, 0.9, 'CANCELLED');

    assert.equal(
      buildPostWorkoutCoachingSummary({
        completedEntry: cancelled,
        allCompletedHistory: [w1, w2],
        personalRecords: [],
      }),
      null,
    );

    const postSummary = buildPostWorkoutCoachingSummary({
      completedEntry: w2,
      allCompletedHistory: [w2, w1],
      personalRecords: computePersonalRecords({ completedWorkouts: [w1, w2], feedbackHistory: [] }),
    })!;
    assert.equal(postSummary.trackedReps, 36);
    assert.ok(postSummary.comparisonNote?.includes('6 more'));
    assert.ok(postSummary.newPersonalRecords.length > 0);

    const weekly = buildWeeklyCoachingReport(makeContext([w2, w1]));
    assert.equal(weekly.isPartialWeek, true); // Wednesday
    assert.equal(weekly.completedWorkouts, 2);
  });

  // 7. Action validation rejects invalid program/exercise/progression IDs
  await runTest('7. Action validator rejects forged program, exercise, and progression IDs', () => {
    const ctx = makeContext([]);
    const validated = validateCoachActions(
      [
        { id: 'ok1', type: CoachActionType.OPEN_RECOMMENDED_WORKOUT, label: 'Ok', programId: 'full_body_bodyweight' },
        { id: 'bad1', type: CoachActionType.OPEN_RECOMMENDED_WORKOUT, label: 'Bad', programId: 'nonexistent_prog' },
        { id: 'bad2', type: CoachActionType.OPEN_EXERCISE_GUIDANCE, label: 'BadEx', exerciseId: 'unknown' as ExerciseTypeId },
        { id: 'bad3', type: CoachActionType.REVIEW_PROGRESSION_SUGGESTION, label: 'BadProg', progressionId: 'forged_id' },
      ],
      ctx,
    );
    assert.deepEqual(
      validated.map((a) => a.id),
      ['ok1'],
    );
  });

  // 8. Account-scoped CoachRepository isolation, bounded retention, clear & corruption recovery
  await runTest('8. CoachRepository isolates accounts, bounds messages, clears cleanly, and recovers from corruption', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repoA = new CoachRepository({ storage, accountNamespace: 'user-A', maxMessages: 4 });
    const repoB = new CoachRepository({ storage, accountNamespace: 'user-B', maxMessages: 4 });

    const loadedA = await repoA.loadState();
    const sixMsgs = Array.from({ length: 6 }, (_, i) => ({
      id: `m_${i}`,
      role: (i % 2 === 0 ? 'USER' : 'COACH') as 'USER' | 'COACH',
      text: `Message ${i}`,
      createdAtMs: 1000 + i,
    }));
    const savedA = await repoA.saveState({
      ...loadedA.state,
      preferences: { liveCoachingEnabled: false },
      conversation: { ...loadedA.state.conversation, messages: sixMsgs },
    });
    assert.equal(savedA.state.conversation.messages.length, 4); // bounded

    // User B sees 0 messages from User A
    const loadedB = await repoB.loadState();
    assert.equal(loadedB.state.conversation.messages.length, 0);
    assert.equal(loadedB.state.preferences.liveCoachingEnabled, true);

    // Clear conversation preserves preferences
    const clearedA = await repoA.clearConversation();
    assert.equal(clearedA.state.conversation.messages.length, 0);
    assert.equal(clearedA.state.preferences.liveCoachingEnabled, false);

    // Corrupt storage recovers gracefully
    await storage.setItem(COACH_STORAGE_KEY, '{corrupt');
    const guestRepo = new CoachRepository({ storage, accountNamespace: null });
    const recovered = await guestRepo.loadState();
    assert.equal(recovered.recoveredFromCorruption, true);
    assert.equal(recovered.state.conversation.messages.length, 0);
  });

  console.log(`\nSTEP 7.6 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
