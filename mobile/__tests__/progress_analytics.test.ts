/**
 * Automated Verification Suite — STEP 7.5: Advanced Progress Analytics & Insights.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/progress_analytics.test.ts
 */

import assert from 'node:assert/strict';

import { ExerciseTrackingMode, type ExerciseTypeId } from '../src/types/exercise.ts';
import { TrainingDay } from '../src/types/profile.ts';
import {
  WORKOUT_REP_DISCLAIMER,
  WORKOUT_SCHEMA_VERSION,
  WorkoutSetStatus,
  type WorkoutHistoryEntry,
} from '../src/types/workout.ts';
import {
  PerceivedDifficulty,
  PlanDayStatus,
  type UserTrainingFeedback,
  type WeeklyTrainingPlan,
} from '../src/recommendations/recommendationTypes.ts';
import {
  AnalyticsDateRangePreset,
  InsightCategory,
  PersonalRecordType,
} from '../src/analytics/analyticsTypes.ts';
import {
  computeProgressSummary,
  computeTrackingQualitySummary,
  filterCompletedWorkoutsInRange,
  generatePerformanceInsights,
  resolveAnalyticsDateRange,
} from '../src/analytics/progressAnalytics.ts';
import { computeAllExerciseAnalytics } from '../src/analytics/exerciseAnalytics.ts';
import { computePersonalRecords } from '../src/analytics/personalRecords.ts';
import {
  buildActivityCalendarMonth,
  getDaysInMonth,
  navigateCalendarMonth,
} from '../src/analytics/activityCalendar.ts';
import { computeTrainingConsistency } from '../src/analytics/trainingConsistency.ts';
import { computePlanAdherence } from '../src/analytics/planAdherence.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';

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
const BASE_NOW_MS = new Date(2026, 11, 21, 12, 0, 0).getTime(); // Dec 21, 2026 local noon

function makeWorkout(options: {
  id: string;
  finishedAtMs: number;
  status?: 'COMPLETED' | 'CANCELLED';
  exerciseId?: ExerciseTypeId;
  trackingMode?: ExerciseTrackingMode;
  repsPerSet?: number;
  holdSecPerSet?: number;
  setsCount?: number;
  availabilityRatio?: number;
  incompleteCycles?: number;
  elapsedMs?: number;
}): WorkoutHistoryEntry {
  const exId = options.exerciseId ?? 'squat';
  const mode = options.trackingMode ?? ExerciseTrackingMode.REPETITIONS;
  const setsCount = options.setsCount ?? 3;
  const reps = mode === ExerciseTrackingMode.HOLD_DURATION ? 0 : (options.repsPerSet ?? 10);
  const hold = mode === ExerciseTrackingMode.HOLD_DURATION ? (options.holdSecPerSet ?? 30) : 0;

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
      startedAtMs: options.finishedAtMs - (options.elapsedMs ?? 900_000),
      finishedAtMs: options.finishedAtMs,
      totalElapsedMs: options.elapsedMs ?? 900_000,
      activeSetDurationMs: 600_000,
      restDurationMs: 300_000,
      pausedDurationMs: 0,
      totalCompletedSets: setsCount,
      totalCancelledSets: 0,
      totalReps: reps * setsCount,
      totalHoldDurationSec: hold * setsCount,
      repCountDisclaimer: WORKOUT_REP_DISCLAIMER,
      exercises: [
        {
          instanceId: 'inst_1',
          exerciseId: exId,
          displayName: exId === 'plank' ? 'Forearm Plank' : 'Squat',
          trackingMode: mode,
          selectedSide: null,
          targetSets: setsCount,
          targetRepsPerSet: reps,
          targetHoldDurationSec: hold,
          completedSetsCount: setsCount,
          cancelledSetsCount: 0,
          totalReps: reps * setsCount,
          totalHoldDurationSec: hold * setsCount,
          performanceSummary: {
            exerciseId: exId,
            trackingMode: mode,
            completedCyclesCount: reps * setsCount,
            incompleteCyclesCount: options.incompleteCycles ?? 0,
            averageRepDurationSec: mode === ExerciseTrackingMode.HOLD_DURATION ? null : 2.2,
            averageObservedRangeOfMotion: 88,
            rangeMetricKey: 'kneeFlexion',
            rangeUnit: 'deg',
            totalTrackingInterruptions: 0,
            overallMeasurementAvailabilityRatio: options.availabilityRatio ?? 0.92,
            holdSummary: null,
          },
          sets: Array.from({ length: setsCount }, (_, i) => ({
            id: `${options.id}_s${i + 1}`,
            setNumber: i + 1,
            exerciseInstanceId: 'inst_1',
            exerciseId: exId,
            trackingMode: mode,
            targetReps: reps,
            actualReps: reps,
            targetHoldDurationSec: hold,
            actualHoldDurationSec: hold,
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
  console.log('\nRunning STEP 7.5 Advanced Progress Analytics tests...\n');

  // 1. Empty workout history
  await runTest('1. Empty workout history returns safe zeroed totals and insufficient-data insight', () => {
    const range = resolveAnalyticsDateRange(AnalyticsDateRangePreset.LAST_30_DAYS, BASE_NOW_MS);
    const summary = computeProgressSummary({
      filteredWorkouts: [],
      dateRange: range,
      feedbackHistory: [],
      hasPlanHistory: false,
    });
    assert.equal(summary.completedWorkouts, 0);
    assert.equal(summary.averageWorkoutDurationMs, 0);
    assert.equal(summary.weeklyTrainingFrequency, 0);
    assert.equal(summary.dataAvailability.hasWorkouts, false);

    const consistency = computeTrainingConsistency({
      completedWorkouts: [],
      targetDaysPerWeek: 3,
      nowMs: BASE_NOW_MS,
    });
    const insights = generatePerformanceInsights({
      allCompletedWorkouts: [],
      consistency,
      personalRecords: [],
      trackingQuality: computeTrackingQualitySummary([]),
      nowMs: BASE_NOW_MS,
    });
    assert.equal(insights[0].category, InsightCategory.INSUFFICIENT_DATA);
    assert.equal(insights[0].isSufficientData, false);
  });

  // 2. Date-range filtering & exclusion of cancelled workouts
  await runTest('2. Date-range filtering isolates 7D/30D/90D/All/Custom and excludes cancelled records', () => {
    const entries = [
      makeWorkout({ id: 'w_recent', finishedAtMs: BASE_NOW_MS - 2 * DAY_MS }),
      makeWorkout({ id: 'w_cancelled', finishedAtMs: BASE_NOW_MS - DAY_MS, status: 'CANCELLED' }),
      makeWorkout({ id: 'w_20d', finishedAtMs: BASE_NOW_MS - 20 * DAY_MS }),
      makeWorkout({ id: 'w_60d', finishedAtMs: BASE_NOW_MS - 60 * DAY_MS }),
      makeWorkout({ id: 'w_120d', finishedAtMs: BASE_NOW_MS - 120 * DAY_MS }),
    ];

    assert.equal(
      filterCompletedWorkoutsInRange(
        entries,
        resolveAnalyticsDateRange(AnalyticsDateRangePreset.LAST_7_DAYS, BASE_NOW_MS),
      ).length,
      1,
    );
    assert.equal(
      filterCompletedWorkoutsInRange(
        entries,
        resolveAnalyticsDateRange(AnalyticsDateRangePreset.LAST_30_DAYS, BASE_NOW_MS),
      ).length,
      2,
    );
    assert.equal(
      filterCompletedWorkoutsInRange(
        entries,
        resolveAnalyticsDateRange(AnalyticsDateRangePreset.LAST_90_DAYS, BASE_NOW_MS),
      ).length,
      3,
    );
    assert.equal(
      filterCompletedWorkoutsInRange(
        entries,
        resolveAnalyticsDateRange(AnalyticsDateRangePreset.ALL_TIME, BASE_NOW_MS),
      ).length,
      4,
    );
    const customRange = resolveAnalyticsDateRange(
      AnalyticsDateRangePreset.CUSTOM,
      BASE_NOW_MS,
      { startMs: BASE_NOW_MS - 70 * DAY_MS, endMs: BASE_NOW_MS - 15 * DAY_MS },
    );
    assert.equal(filterCompletedWorkoutsInRange(entries, customRange).length, 2);
  });

  // 3. Repetition vs Hold-Duration separation & incomplete resistance disclosure
  await runTest('3. Separates reps from hold seconds and discloses incomplete resistance history', () => {
    const wSquat1 = makeWorkout({
      id: 'w1',
      finishedAtMs: BASE_NOW_MS - 5 * DAY_MS,
      exerciseId: 'squat',
      repsPerSet: 10,
    });
    const wSquat2 = makeWorkout({
      id: 'w2',
      finishedAtMs: BASE_NOW_MS - 2 * DAY_MS,
      exerciseId: 'squat',
      repsPerSet: 12,
    });
    const wPlank = makeWorkout({
      id: 'w3',
      finishedAtMs: BASE_NOW_MS - DAY_MS,
      exerciseId: 'plank',
      trackingMode: ExerciseTrackingMode.HOLD_DURATION,
      holdSecPerSet: 45,
      setsCount: 2,
    });
    const fb: UserTrainingFeedback[] = [
      {
        id: 'fb2',
        workoutId: 'w2',
        programId: null,
        recordedAtMs: BASE_NOW_MS - 2 * DAY_MS,
        perceivedDifficulty: PerceivedDifficulty.ABOUT_RIGHT,
        userEnteredWeightKg: 12,
      },
    ];

    const trends = computeAllExerciseAnalytics({
      filteredWorkouts: [wSquat1, wSquat2, wPlank],
      feedbackHistory: fb,
    });
    const squat = trends.find((t) => t.exerciseId === 'squat')!;
    const plank = trends.find((t) => t.exerciseId === 'plank')!;

    assert.equal(squat.totalRepetitions, 66);
    assert.equal(squat.totalHoldDurationSec, 0);
    assert.equal(squat.bestRepsPerSet, 12);
    assert.equal(squat.resistanceHistory.length, 1);
    assert.equal(squat.hasIncompleteResistanceData, true);

    assert.equal(plank.totalRepetitions, 0);
    assert.equal(plank.bestRepsPerSet, null);
    assert.equal(plank.totalHoldDurationSec, 90);
    assert.equal(plank.bestHoldDurationSec, 45);
  });

  // 4. Personal records: detection, previousValue, exclusion of unreliable data & deletion recalculation
  await runTest('4. PR engine tracks previous values, ignores unreliable sessions, avoids duplicates, and recalculates on delete', () => {
    const w1 = makeWorkout({ id: 'w1', finishedAtMs: BASE_NOW_MS - 6 * DAY_MS, repsPerSet: 10 });
    const w2 = makeWorkout({ id: 'w2', finishedAtMs: BASE_NOW_MS - 3 * DAY_MS, repsPerSet: 14 });
    const wUnreliable = makeWorkout({
      id: 'w_bad',
      finishedAtMs: BASE_NOW_MS - DAY_MS,
      repsPerSet: 50,
      availabilityRatio: 0.4,
    });

    const prs1 = computePersonalRecords({
      completedWorkouts: [w1, w2, wUnreliable],
      feedbackHistory: [],
    });
    const maxSetPr = prs1.find((p) => p.recordType === PersonalRecordType.MAX_REPS_SET)!;
    assert.equal(maxSetPr.value, 14);
    assert.equal(maxSetPr.workoutId, 'w2');
    assert.equal(maxSetPr.previousValue, 10);

    // Deterministic idempotency (no duplicates on recalculation)
    const prsRepeat = computePersonalRecords({
      completedWorkouts: [w1, w2, wUnreliable],
      feedbackHistory: [],
    });
    assert.deepEqual(prs1, prsRepeat);

    // After deleting w2, PR recalculates back to w1 (10 reps, previousValue: null)
    const prsAfterDelete = computePersonalRecords({
      completedWorkouts: [w1, wUnreliable],
      feedbackHistory: [],
    });
    const afterSetPr = prsAfterDelete.find(
      (p) => p.recordType === PersonalRecordType.MAX_REPS_SET,
    )!;
    assert.equal(afterSetPr.value, 10);
    assert.equal(afterSetPr.workoutId, 'w1');
    assert.equal(afterSetPr.previousValue, null);
  });

  // 5. Calendar month/year boundaries, leap year & multiple workouts per day
  await runTest('5. Activity calendar handles leap years, year boundaries, and multiple workouts per day', () => {
    assert.equal(getDaysInMonth(2024, 1), 29); // Leap year Feb 2024
    assert.equal(getDaysInMonth(2026, 1), 28); // Non-leap Feb 2026

    assert.deepEqual(navigateCalendarMonth(2026, 11, 1), { year: 2027, month: 0 });
    assert.deepEqual(navigateCalendarMonth(2026, 0, -1), { year: 2025, month: 11 });

    const sameDayAm = new Date(2026, 11, 21, 8, 0, 0).getTime();
    const sameDayPm = new Date(2026, 11, 21, 19, 30, 0).getTime();
    const month = buildActivityCalendarMonth({
      year: 2026,
      month: 11,
      completedWorkouts: [
        makeWorkout({ id: 'am', finishedAtMs: sameDayAm }),
        makeWorkout({ id: 'pm', finishedAtMs: sameDayPm }),
      ],
      activePlan: null,
      nowMs: BASE_NOW_MS,
    });

    const dec21 = month.days.find((d) => d.dayKey === '2026-12-21')!;
    assert.equal(dec21.workoutsCount, 2);
    assert.equal(dec21.isToday, true);
    // Unplanned rest days must NEVER be marked as missed/failed workouts
    const dec20 = month.days.find((d) => d.dayKey === '2026-12-20')!;
    assert.equal(dec20.isMissedPlannedWorkout, false);
  });

  // 6. Weekly plan adherence: excludes future & rest days, counts substituted workouts, handles missing plan
  await runTest('6. Plan adherence excludes future/rest days, counts substitutions, and returns null when plan missing', () => {
    const noPlan = computePlanAdherence(null);
    assert.equal(noPlan.hasHistoricalPlan, false);
    assert.equal(noPlan.adherencePercent, null);
    assert.ok(noPlan.insufficientDataReason !== null);

    const plan: WeeklyTrainingPlan = {
      id: 'plan_2026-12-21',
      weekStartIso: '2026-12-21',
      generatedAtMs: BASE_NOW_MS,
      daysPerWeek: 3,
      preferredDays: [TrainingDay.MON, TrainingDay.WED, TrainingDay.FRI],
      completedCount: 1,
      scheduledCount: 3,
      missedCount: 1,
      coverageNote: '',
      days: [
        {
          day: TrainingDay.MON,
          dayIndex: 0,
          isRestDay: false,
          programId: 'core_workout',
          programName: 'Core Workout',
          estimatedDurationMin: 12,
          status: PlanDayStatus.COMPLETED,
          completedWorkoutId: 'w_mon',
          isManualSubstitution: true,
        },
        {
          day: TrainingDay.TUE,
          dayIndex: 1,
          isRestDay: true,
          programId: null,
          programName: null,
          estimatedDurationMin: 0,
          status: PlanDayStatus.REST,
          completedWorkoutId: null,
          isManualSubstitution: false,
        },
        {
          day: TrainingDay.WED,
          dayIndex: 2,
          isRestDay: false,
          programId: 'full_body_bodyweight',
          programName: 'Full Body Bodyweight',
          estimatedDurationMin: 18,
          status: PlanDayStatus.MISSED,
          completedWorkoutId: null,
          isManualSubstitution: false,
        },
        {
          day: TrainingDay.THU,
          dayIndex: 3,
          isRestDay: true,
          programId: null,
          programName: null,
          estimatedDurationMin: 0,
          status: PlanDayStatus.REST,
          completedWorkoutId: null,
          isManualSubstitution: false,
        },
        {
          day: TrainingDay.FRI,
          dayIndex: 4,
          isRestDay: false,
          programId: 'lower_body_bodyweight',
          programName: 'Lower Body Bodyweight',
          estimatedDurationMin: 16,
          status: PlanDayStatus.SCHEDULED, // future upcoming
          completedWorkoutId: null,
          isManualSubstitution: false,
        },
        {
          day: TrainingDay.SAT,
          dayIndex: 5,
          isRestDay: true,
          programId: null,
          programName: null,
          estimatedDurationMin: 0,
          status: PlanDayStatus.REST,
          completedWorkoutId: null,
          isManualSubstitution: false,
        },
        {
          day: TrainingDay.SUN,
          dayIndex: 6,
          isRestDay: true,
          programId: null,
          programName: null,
          estimatedDurationMin: 0,
          status: PlanDayStatus.REST,
          completedWorkoutId: null,
          isManualSubstitution: false,
        },
      ],
    };

    const adh = computePlanAdherence(plan);
    assert.equal(adh.plannedElapsedSessions, 2); // MON completed + WED missed (FRI excluded)
    assert.equal(adh.completedPlannedSessions, 1);
    assert.equal(adh.substitutedCompletedSessions, 1);
    assert.equal(adh.upcomingSessions, 1);
    assert.equal(adh.restDays, 4);
    assert.equal(adh.adherencePercent, 50);
  });

  // 7. Insights avoid misleading % from 0 baseline & separate tracking availability
  await runTest('7. Insights compare equivalent 7-day windows without misleading % from zero baseline', () => {
    const wedNowMs = new Date(2026, 11, 23, 12, 0, 0).getTime(); // Wed Dec 23, 2026
    const workouts = [
      makeWorkout({ id: 'w1', finishedAtMs: wedNowMs - 2 * DAY_MS, availabilityRatio: 0.55 }),
      makeWorkout({ id: 'w2', finishedAtMs: wedNowMs - DAY_MS, availabilityRatio: 0.92 }),
    ];
    const consistency = computeTrainingConsistency({
      completedWorkouts: workouts,
      targetDaysPerWeek: 2,
      nowMs: wedNowMs,
    });
    const tq = computeTrackingQualitySummary(workouts);
    const insights = generatePerformanceInsights({
      allCompletedWorkouts: workouts,
      consistency,
      personalRecords: computePersonalRecords({ completedWorkouts: workouts, feedbackHistory: [] }),
      trackingQuality: tq,
      nowMs: wedNowMs,
    });
    const freqInsight = insights.find((i) => i.id === 'insight_weekly_freq_up')!;
    assert.ok(freqInsight);
    assert.equal(freqInsight.detail.includes('%'), false); // no fake % from 0 baseline
    assert.equal(tq.lowConfidenceSessionsCount, 1);
    assert.equal(consistency.currentWeekGoalMet, true);
  });

  // 8. Account isolation & large-history performance (250 workouts)
  await runTest('8. Account-scoped workout histories isolate analytics and handle 250-workout history quickly', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repoA = new WorkoutRepository({ storage, accountNamespace: 'user-A' });
    const repoB = new WorkoutRepository({ storage, accountNamespace: 'user-B' });

    await repoA.saveCompletedWorkout(
      makeWorkout({ id: 'a1', finishedAtMs: BASE_NOW_MS - DAY_MS }).summary,
    );
    const loadedA = await repoA.loadWorkoutHistory();
    const loadedB = await repoB.loadWorkoutHistory();
    assert.equal(loadedA.entries.length, 1);
    assert.equal(loadedB.entries.length, 0);

    // Large history stress check (250 completed workouts)
    const largeHistory = Array.from({ length: 250 }, (_, i) =>
      makeWorkout({
        id: `bulk_${i}`,
        finishedAtMs: BASE_NOW_MS - i * DAY_MS,
        repsPerSet: 8 + (i % 6),
      }),
    );
    const t0 = Date.now();
    const prs = computePersonalRecords({ completedWorkouts: largeHistory, feedbackHistory: [] });
    const trends = computeAllExerciseAnalytics({
      filteredWorkouts: largeHistory,
      feedbackHistory: [],
    });
    const elapsed = Date.now() - t0;
    assert.equal(trends[0].totalCompletedSessions, 250);
    assert.ok(prs.length >= 2);
    assert.ok(elapsed < 500, `Large history aggregation took ${elapsed}ms`);
  });

  console.log(`\nSTEP 7.5 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
