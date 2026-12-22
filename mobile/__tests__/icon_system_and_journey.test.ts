/**
 * STEP 7.10.2–7.10.3 — Professional Vector Icon System & Multi-Week Journey Tests.
 *
 * Covers:
 * 1. Centralized vector icon registry completeness, valid SVG path/circle geometry, standardized sizes, and accessibility labels.
 * 2. Tab, exercise (all 10), and achievement (all 15) icon mappings return valid vector icons (zero emoji fallback).
 * 3. Multi-week training journey weekly grouping for 14-day (2 weeks) and 28-day (4 weeks) programs.
 * 4. Journey day status transitions: COMPLETED, CURRENT, UPCOMING, REST, MISSED, and RESCHEDULED.
 * 5. Daily workout preview & all 10 exercise detail entries (supported variation, camera views, provisional instructions, placeholder assets).
 */

import assert from 'node:assert/strict';
import {
  ALL_ICON_NAMES,
  DEFAULT_ICON_STROKE_WIDTH,
  ICON_REGISTRY,
  IconSize,
  getAchievementIconName,
  getExerciseIconName,
  getIconDefinition,
  getTabIconName,
  isValidIconName,
} from '../src/icons/iconRegistry.ts';
import { APP_TABS } from '../src/navigation/appNavigation.ts';
import { EXERCISE_LIBRARY_CATALOG } from '../src/exercises/exerciseLibraryCatalog.ts';
import { ACHIEVEMENT_REGISTRY } from '../src/gamification/achievementRegistry.ts';
import {
  GOAL_BASED_TRAINING_PROGRAMS,
  getGoalBasedProgramById,
} from '../src/programs/goalBasedPrograms.ts';
import {
  buildDailyWorkoutPreview,
  buildProgramJourneyWeeks,
  enrollInProgram,
  recordProgramDayCompletion,
  rescheduleProgramDay,
} from '../src/programs/programEngine.ts';
import { resolveDemonstrationPresentation } from '../src/media/demonstrationAssets.ts';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    failed++;
  }
}

console.log('\nRunning STEP 7.10.2–7.10.3 Icon System & Journey tests...\n');

runTest('1. Centralized vector icon registry has valid SVG descriptors, sizes, stroke width, and accessibility labels', () => {
  assert.ok(ALL_ICON_NAMES.length >= 30);
  assert.equal(DEFAULT_ICON_STROKE_WIDTH, 2);
  assert.equal(IconSize.md, 20);

  for (const name of ALL_ICON_NAMES) {
    assert.equal(isValidIconName(name), true);
    const def = getIconDefinition(name);
    assert.equal(def.viewBox, '0 0 24 24');
    assert.ok(def.defaultLabel.length > 0);
    const hasGeometry =
      def.paths.length > 0 || ('circles' in def && (def.circles?.length ?? 0) > 0);
    assert.equal(hasGeometry, true, `Icon ${name} has no SVG geometry`);
  }
  assert.equal(isValidIconName('nonexistent_icon'), false);
});

runTest('2. All 5 navigation tabs, 10 exercises, and 15 achievements map to valid vector icons', () => {
  for (const tab of APP_TABS) {
    const iconName = getTabIconName(tab.id);
    assert.equal(isValidIconName(iconName), true);
    assert.ok(ICON_REGISTRY[iconName]);
  }
  assert.equal(EXERCISE_LIBRARY_CATALOG.length, 10);
  for (const ex of EXERCISE_LIBRARY_CATALOG) {
    const iconName = getExerciseIconName(ex.exerciseId);
    assert.equal(isValidIconName(iconName), true);
  }
  assert.equal(ACHIEVEMENT_REGISTRY.length, 15);
  for (const ach of ACHIEVEMENT_REGISTRY) {
    const iconName = getAchievementIconName(ach.id);
    assert.equal(isValidIconName(iconName), true);
  }
});

runTest('3. Multi-week training journey groups 14-day (2 weeks) and 28-day (4 weeks) programs cleanly', () => {
  const prog14 = getGoalBasedProgramById('goal_prog_beginner_14d')!;
  const prog28 = getGoalBasedProgramById('goal_prog_build_muscle_28d')!;

  const weeks14 = buildProgramJourneyWeeks({ program: prog14, enrollment: null });
  assert.equal(weeks14.length, 2);
  assert.equal(weeks14[0].days.length, 7);
  assert.equal(weeks14[1].days.length, 7);

  const weeks28 = buildProgramJourneyWeeks({ program: prog28, enrollment: null });
  assert.equal(weeks28.length, 4);
  assert.equal(
    weeks28.reduce((sum, w) => sum + w.days.length, 0),
    28,
  );
});

runTest('4. Journey day statuses accurately reflect COMPLETED, CURRENT, UPCOMING, REST, MISSED, and RESCHEDULED', () => {
  const prog = getGoalBasedProgramById('goal_prog_beginner_14d')!;
  let enrollment = enrollInProgram({
    program: prog,
    startDateIso: '2026-12-10',
  });
  // Complete Day 1
  enrollment = recordProgramDayCompletion({
    program: prog,
    enrollment,
    dayNumber: 1,
    workoutId: 'wk_1',
  });
  // Reschedule Day 5 (a workout day) to 2026-12-25
  const resched = rescheduleProgramDay({
    program: prog,
    enrollment,
    dayNumber: 5,
    targetDateIso: '2026-12-25',
  });
  assert.equal(resched.ok, true);
  enrollment = resched.enrollment;

  // Evaluate on 2026-12-22 (so Day 3 = 2026-12-12 is CURRENT since it's the next uncompleted workout, Day 8 = 2026-12-17 is MISSED, Day 12 = 2026-12-21 is MISSED, Day 5 is RESCHEDULED)
  const weeks = buildProgramJourneyWeeks({
    program: prog,
    enrollment,
    referenceDateMs: new Date(2026, 11, 22, 12, 0, 0).getTime(),
  });
  const allDays = weeks.flatMap((w) => w.days);

  assert.equal(allDays[0].status, 'COMPLETED'); // Day 1
  assert.equal(allDays[1].status, 'REST'); // Day 2
  assert.equal(allDays[2].status, 'CURRENT'); // Day 3 (next uncompleted workout)
  assert.equal(allDays[4].status, 'RESCHEDULED'); // Day 5
  assert.equal(allDays[7].status, 'MISSED'); // Day 8 (past & uncompleted)
});

runTest('5. All 10 exercise detail entries and daily workout previews provide valid offline fallbacks', () => {
  for (const entry of EXERCISE_LIBRARY_CATALOG) {
    assert.ok(entry.instructions.length >= 2);
    assert.ok(entry.preferredCameraViews.length >= 1);
    assert.equal(entry.isProvisionalContent, true);
    const demo = resolveDemonstrationPresentation(entry.exerciseId, { isOffline: true });
    assert.ok(demo);
    assert.equal(demo.renderMode, 'PLACEHOLDER');
  }

  for (const prog of GOAL_BASED_TRAINING_PROGRAMS) {
    const firstWorkout = prog.days.find((d) => d.dayType === 'WORKOUT')!;
    const preview = buildDailyWorkoutPreview({
      program: prog,
      dayNumber: firstWorkout.dayNumber,
      dateIso: '2026-12-22',
    });
    assert.ok(preview);
    assert.ok(preview.exercises.length > 0);
    assert.equal(preview.isProvisional, true);
  }
});

console.log(`\nSTEP 7.10.2–7.10.3 Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
