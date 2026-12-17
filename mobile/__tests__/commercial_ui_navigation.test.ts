/**
 * Automated verification suite for STEP 7.1 — Commercial Mobile Application UI
 * & Navigation.
 *
 * Tests:
 * 1. Five-tab navigation transitions, Android back-button behavior, and active
 *    workout protection.
 * 2. Camera lifecycle isolation (camera stays OFF on Home/Workouts/Progress/Profile,
 *    when backgrounded, or when permission denied).
 * 3. Design system tokens & accessible touch targets (>= 44pt).
 * 4. Searchable 10-exercise library catalog matching defaultExerciseRegistry
 *    with clearly labeled demonstration asset placeholders.
 * 5. Home dashboard suggestion, Workout library filters, empty workout history,
 *    and Research Mode disabled-by-default privacy guarantee.
 */

import {
  APP_TABS,
  AppTab,
  evaluateTabTransition,
  resolveAndroidBackAction,
  selectTodaysSuggestedProgram,
  shouldActivateCamera,
} from '../src/navigation/appNavigation.ts';
import { Colors, TouchTarget } from '../src/theme/designSystem.ts';
import {
  EXERCISE_LIBRARY_CATALOG,
  getExerciseLibraryEntry,
  searchExerciseLibrary,
} from '../src/exercises/exerciseLibraryCatalog.ts';
import { defaultExerciseRegistry } from '../src/exercises/registry.ts';
import {
  INITIAL_WORKOUT_PROGRAMS,
  filterWorkoutPrograms,
} from '../src/workouts/workoutPrograms.ts';
import { ProgramEquipment } from '../src/types/program.ts';
import { computeOverallWorkoutAnalytics } from '../src/analysis/workoutHistoryAnalytics.ts';
import { resolveResearchModeStatus } from '../src/dataset/researchModeConfig.ts';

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
// SUITE 1: 5-Tab Navigation, Android Back & Camera Lifecycle Isolation
// ===========================================================================
console.log('=== SUITE 1: Commercial Navigation & Camera Lifecycle ===');
{
  assert(APP_TABS.length === 5, 'Main navigation exposes exactly 5 primary destinations');
  assert(
    APP_TABS.map((t) => t.id).join(',') ===
      'HOME,WORKOUTS,AI_TRAINER,PROGRESS,PROFILE',
    'Primary tabs ordered as Home, Workouts, AI Trainer, Progress, Profile',
  );

  // Camera stays OFF on all non-trainer tabs
  for (const tab of [AppTab.HOME, AppTab.WORKOUTS, AppTab.PROGRESS, AppTab.PROFILE]) {
    assert(
      shouldActivateCamera({
        activeTab: tab,
        isAppForeground: true,
        hasCameraPermission: true,
      }) === false,
      `Camera stays inactive while browsing ${tab}`,
    );
  }

  // Camera stays OFF on AI_TRAINER when permission denied or backgrounded
  assert(
    shouldActivateCamera({
      activeTab: AppTab.AI_TRAINER,
      isAppForeground: true,
      hasCameraPermission: false,
    }) === false,
    'Camera stays inactive when permission is denied',
  );
  assert(
    shouldActivateCamera({
      activeTab: AppTab.AI_TRAINER,
      isAppForeground: false,
      hasCameraPermission: true,
    }) === false,
    'Camera stays inactive when app is backgrounded',
  );
  assert(
    shouldActivateCamera({
      activeTab: AppTab.AI_TRAINER,
      isAppForeground: true,
      hasCameraPermission: true,
    }) === true,
    'Camera activates ONLY on AI_TRAINER in foreground with permission',
  );

  // Active set blocks tab switch away from AI_TRAINER
  const blockedTab = evaluateTabTransition(AppTab.AI_TRAINER, AppTab.HOME, true);
  assert(
    !blockedTab.allowed && blockedTab.nextTab === AppTab.AI_TRAINER,
    'Active workout set blocks accidental tab switch away from AI_TRAINER',
  );
  const allowedTab = evaluateTabTransition(AppTab.AI_TRAINER, AppTab.HOME, false);
  assert(
    allowedTab.allowed && allowedTab.nextTab === AppTab.HOME,
    'Tab switch allowed when no set is active',
  );

  // Android hardware back button
  const backBlocked = resolveAndroidBackAction(AppTab.AI_TRAINER, true);
  assert(
    backBlocked.handled && backBlocked.nextTab === AppTab.AI_TRAINER,
    'Android back button blocked during active workout set',
  );
  const backToHome = resolveAndroidBackAction(AppTab.WORKOUTS, false);
  assert(
    backToHome.handled && backToHome.nextTab === AppTab.HOME,
    'Android back button on Workouts returns cleanly to Home',
  );
  const backOnHome = resolveAndroidBackAction(AppTab.HOME, false);
  assert(
    !backOnHome.handled,
    'Android back button on Home delegates cleanly to OS',
  );
}

// ===========================================================================
// SUITE 2: Design System, Exercise Library (10) & Home/Progress Empty States
// ===========================================================================
console.log('=== SUITE 2: Design System, Exercise Library & Privacy ===');
{
  assert(TouchTarget.minHeight >= 44, 'Design system enforces >= 44pt touch target');
  assert(Colors.bgPrimary.startsWith('#') && Colors.accentLime.startsWith('#'), 'Design system defines dark charcoal & lime accent');

  assert(
    EXERCISE_LIBRARY_CATALOG.length === 10,
    'Exercise library contains all 10 implemented exercises',
  );
  for (const def of defaultExerciseRegistry.listAvailable()) {
    const entry = getExerciseLibraryEntry(def.id);
    assert(entry !== null, `Exercise library includes ${def.id}`);
    assert(
      entry!.demonstration.sourceType === 'PLACEHOLDER' &&
        entry!.isProvisionalContent === true,
      `${def.id} clearly labels demonstration placeholder & provisional instructions`,
    );
  }

  const dbExercises = searchExerciseLibrary('', ProgramEquipment.DUMBBELLS);
  assert(
    dbExercises.length === 3,
    `Dumbbell exercise filter returns 3 exercises (got ${dbExercises.length})`,
  );
  const squatSearch = searchExerciseLibrary('quadriceps');
  assert(
    squatSearch.some((e) => e.exerciseId === 'squat'),
    'Exercise library search matches target muscle groups',
  );

  // Home dashboard suggestion & empty history handling
  const suggested = selectTodaysSuggestedProgram(
    INITIAL_WORKOUT_PROGRAMS,
    new Date(2026, 11, 17).getTime(),
  );
  assert(suggested !== null, 'Home dashboard selects Today suggested workout from catalog');

  const emptyAnalytics = computeOverallWorkoutAnalytics([]);
  assert(
    emptyAnalytics.totalWorkouts === 0 &&
      emptyAnalytics.totalTrackedReps === 0 &&
      emptyAnalytics.streaks.currentStreakDays === 0,
    'Empty workout history renders zeroed factual analytics without invented stats',
  );

  const bwPrograms = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
    equipment: ProgramEquipment.BODYWEIGHT,
  });
  assert(bwPrograms.length === 4, 'Workouts screen equipment filter works cleanly');

  // Privacy: Research dataset collection remains disabled by default in production
  assert(
    resolveResearchModeStatus({ isDev: false, explicitResearchFlag: null }).enabled === false,
    'Research dataset collection remains disabled by default in production',
  );
}

console.log(
  `\nSTEP 7.1 Commercial UI & Navigation Tests: ${passed} passed, ${failed} failed`,
);
if (failed > 0) {
  process.exit(1);
}
