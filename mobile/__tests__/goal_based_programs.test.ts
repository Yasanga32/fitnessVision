/**
 * STEP 7.10.1 — Goal-Based Training Programs & Content Organization Tests.
 *
 * Covers:
 * 1. All 8 goal-based program categories, 14-day & 28-day schedules, supported exercises only, and zero weight-loss/calorie promises.
 * 2. Exercise library organization by muscle group, equipment, experience, and training goal.
 * 3. Program enrollment, progress tracking, workout completion, and full program completion.
 * 4. Rescheduling workout days while protecting planned rest days and completed days.
 * 5. Interactive 7-day weekly calendar generation & recovery restriction enforcement (`REST_RECOMMENDED`).
 * 6. Daily workout preview metadata (exercise order, sets, reps/hold, equipment, camera views).
 * 7. Account-scoped ProgramRepository isolation (Guest, User A, User B) and corruption recovery.
 */

import assert from 'node:assert/strict';
import {
  GOAL_BASED_TRAINING_PROGRAMS,
  PROGRAM_GOAL_CATEGORIES,
  filterGoalBasedPrograms,
  getGoalBasedProgramById,
} from '../src/programs/goalBasedPrograms.ts';
import {
  ProgramGoalCategory,
} from '../src/programs/programTypes.ts';
import {
  addDaysToIso,
  buildDailyWorkoutPreview,
  buildInteractiveWeeklyCalendar,
  computeProgramProgress,
  enrollInProgram,
  recordProgramDayCompletion,
  rescheduleProgramDay,
  validateMultiWeekProgram,
} from '../src/programs/programEngine.ts';
import { ProgramRepository } from '../src/programs/programRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  EXERCISE_LIBRARY_CATALOG,
  filterExerciseLibrary,
} from '../src/exercises/exerciseLibraryCatalog.ts';
import { ProgramDifficulty, ProgramEquipment } from '../src/types/program.ts';
import { RecoveryReadinessLevel } from '../src/recommendations/recommendationTypes.ts';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    failed++;
  }
}

async function main(): Promise<void> {
  console.log('\nRunning STEP 7.10.1 Goal-Based Training Programs tests...\n');

  await runTest('1. All 8 goal categories, 14/28-day programs, supported exercises only, zero calorie/weight-loss claims', () => {
    assert.equal(PROGRAM_GOAL_CATEGORIES.length, 8);
    assert.equal(GOAL_BASED_TRAINING_PROGRAMS.length, 8);

    const coveredCategories = new Set(GOAL_BASED_TRAINING_PROGRAMS.map((p) => p.category));
    assert.equal(coveredCategories.size, 8);

    const has14 = GOAL_BASED_TRAINING_PROGRAMS.some((p) => p.durationDays === 14);
    const has28 = GOAL_BASED_TRAINING_PROGRAMS.some((p) => p.durationDays === 28);
    assert.equal(has14, true);
    assert.equal(has28, true);

    for (const prog of GOAL_BASED_TRAINING_PROGRAMS) {
      const validation = validateMultiWeekProgram(prog);
      assert.equal(validation.valid, true, `${prog.id}: ${validation.errors.join(', ')}`);
      assert.equal(prog.isProvisionalPrescription, true);
      assert.ok(prog.mediaPlaceholderLabel.includes('Placeholder'));
    }

    assert.equal(
      filterGoalBasedPrograms({ category: ProgramGoalCategory.CORE_STRENGTH }).length,
      1,
    );
    assert.ok(filterGoalBasedPrograms({ durationDays: 14 }).length >= 3);
    assert.ok(filterGoalBasedPrograms({ durationDays: 28 }).length >= 3);
  });

  await runTest('2. Exercise catalog organizes all 10 exercises by muscle group, equipment, experience, and goal', () => {
    assert.equal(EXERCISE_LIBRARY_CATALOG.length, 10);

    const core = filterExerciseLibrary({ muscleGroupCategory: 'CORE' });
    assert.ok(core.length >= 1);

    const legs = filterExerciseLibrary({ muscleGroupCategory: 'LEGS_GLUTES' });
    assert.ok(legs.length >= 3);

    const dumbbells = filterExerciseLibrary({
      equipment: ProgramEquipment.DUMBBELLS,
      trainingGoal: ProgramGoalCategory.DUMBBELL_STRENGTH,
    });
    assert.equal(dumbbells.length, 3);

    const beginnerOnly = filterExerciseLibrary({
      experienceLevel: ProgramDifficulty.BEGINNER,
    });
    assert.ok(beginnerOnly.length >= 5);
  });

  await runTest('3. Program enrollment, progress tracking, workout completion, and full program completion', () => {
    const program = getGoalBasedProgramById('goal_prog_beginner_14d')!;
    const startMs = Date.UTC(2026, 11, 21, 12, 0, 0);
    let enrollment = enrollInProgram({ program, nowMs: startMs, startDateIso: '2026-12-21' });

    const p0 = computeProgramProgress({ program, enrollment });
    assert.equal(p0.totalWorkoutDays, 6);
    assert.equal(p0.totalRestDays, 8);
    assert.equal(p0.completedWorkoutDays, 0);
    assert.equal(p0.completionPercent, 0);
    assert.equal(p0.nextScheduledDay?.dayNumber, 1);

    // Complete all 6 workout days
    const workoutDays = program.days.filter((d) => d.dayType === 'WORKOUT');
    for (const wd of workoutDays) {
      enrollment = recordProgramDayCompletion({
        program,
        enrollment,
        dayNumber: wd.dayNumber,
        workoutId: `wk_${wd.dayNumber}`,
        nowMs: startMs + wd.dayNumber * 86_400_000,
      });
    }

    const pDone = computeProgramProgress({ program, enrollment });
    assert.equal(pDone.completedWorkoutDays, 6);
    assert.equal(pDone.completionPercent, 100);
    assert.equal(pDone.isCompleted, true);
    assert.equal(enrollment.status, 'COMPLETED');
  });

  await runTest('4. Rescheduling moves upcoming workout days while blocking rest-day & completed-day edits', () => {
    const program = getGoalBasedProgramById('goal_prog_beginner_14d')!;
    const enrollment = enrollInProgram({ program, startDateIso: '2026-12-21' });

    // Day 2 is a planned REST day -> blocked
    const restAttempt = rescheduleProgramDay({
      program,
      enrollment,
      dayNumber: 2,
      targetDateIso: '2026-12-23',
    });
    assert.equal(restAttempt.ok, false);

    // Day 1 is a WORKOUT day -> allowed
    const moved = rescheduleProgramDay({
      program,
      enrollment,
      dayNumber: 1,
      targetDateIso: '2026-12-22',
    });
    assert.equal(moved.ok, true);
    assert.equal(moved.enrollment.rescheduledDateOverrides[1], '2026-12-22');

    // Once completed, rescheduling Day 1 is blocked
    const completed = recordProgramDayCompletion({
      program,
      enrollment: moved.enrollment,
      dayNumber: 1,
      workoutId: 'wk_1',
    });
    const afterComplete = rescheduleProgramDay({
      program,
      enrollment: completed,
      dayNumber: 1,
      targetDateIso: '2026-12-24',
    });
    assert.equal(afterComplete.ok, false);
  });

  await runTest('5. Interactive weekly calendar enforces planned rest days and recovery restrictions', () => {
    const program = getGoalBasedProgramById('goal_prog_beginner_14d')!;
    const enrollment = enrollInProgram({ program, startDateIso: '2026-12-21' });
    const mondayNoon = new Date(2026, 11, 21, 12, 0, 0).getTime();

    const normalCal = buildInteractiveWeeklyCalendar({
      program,
      enrollment,
      history: [],
      recovery: null,
      referenceDateMs: mondayNoon,
    });
    assert.equal(normalCal.length, 7);
    assert.equal(normalCal[0].isToday, true);
    assert.equal(normalCal[0].dayType, 'WORKOUT');
    assert.equal(normalCal[1].dayType, 'REST');
    assert.ok(normalCal[0].workoutProgram !== null);

    // When recovery recommends REST (e.g. pain reported), today's workout is restricted
    const restrictedCal = buildInteractiveWeeklyCalendar({
      program,
      enrollment,
      history: [],
      recovery: {
        level: RecoveryReadinessLevel.REST_RECOMMENDED,
        isMedicalAssessment: false,
        disclaimer: 'Non-medical recovery estimate.',
        recentWorkoutsLast7Days: 3,
        recentWorkoutsLast48Hours: 2,
        hoursSinceLastWorkout: 12,
        painReported: true,
        unknownFactors: ['sleep'],
        guidance: ['Pain reported in recent session. Take a rest day.'],
      },
      referenceDateMs: mondayNoon,
    });
    assert.equal(restrictedCal[0].isRecoveryRestricted, true);
    assert.equal(restrictedCal[0].workoutProgram, null);
  });

  await runTest('6. Daily workout preview includes ordered exercises, sets/reps, equipment, and camera views', () => {
    const program = getGoalBasedProgramById('goal_prog_core_14d')!;
    const preview = buildDailyWorkoutPreview({
      program,
      dayNumber: 1,
      dateIso: addDaysToIso('2026-12-21', 0),
    });
    assert.ok(preview !== null);
    assert.ok(preview.exercises.length >= 2);
    assert.ok(preview.cameraViewsSummary.length >= 1);
    assert.equal(preview.isProvisional, true);

    // Planned rest day returns null preview
    assert.equal(
      buildDailyWorkoutPreview({ program, dayNumber: 2, dateIso: '2026-12-22' }),
      null,
    );
  });

  await runTest('7. Account-scoped ProgramRepository isolates Guest, User A, and User B and recovers from corruption', async () => {
    const storage = new InMemoryKeyValueStorage();
    const guestRepo = new ProgramRepository({ storage, accountId: null });
    const userARepo = new ProgramRepository({ storage, accountId: 'user_a' });
    const userBRepo = new ProgramRepository({ storage, accountId: 'user_b' });

    const pA = getGoalBasedProgramById('goal_prog_build_muscle_28d')!;
    const pGuest = getGoalBasedProgramById('goal_prog_beginner_14d')!;

    await guestRepo.saveActiveEnrollment(enrollInProgram({ program: pGuest, startDateIso: '2026-12-21' }));
    await userARepo.saveActiveEnrollment(enrollInProgram({ program: pA, startDateIso: '2026-12-21' }));
    await storage.setItem('fitnessVision.trainingPrograms.v1.account.user_b', '{bad-json');

    const guestLoaded = await guestRepo.loadState();
    const aLoaded = await userARepo.loadState();
    const bLoaded = await userBRepo.loadState();

    assert.equal(guestLoaded.envelope.activeEnrollment?.programId, pGuest.id);
    assert.equal(aLoaded.envelope.activeEnrollment?.programId, pA.id);
    assert.equal(bLoaded.ok, false);
    assert.equal(bLoaded.corruptDataDetected, true);
    assert.equal(bLoaded.envelope.activeEnrollment, null);
  });

  console.log(`\nSTEP 7.10.1 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
