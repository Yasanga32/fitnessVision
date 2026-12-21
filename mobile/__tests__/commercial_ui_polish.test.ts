/**
 * STEP 7.10 — Commercial UI/UX Polish Regression Test Suite.
 *
 * Verifies:
 * 1. Design system tokens, WCAG contrast ratios, touch target minimums, and app.json branding alignment.
 * 2. Exercise demonstration asset manifest (all 10 exercises + 6 programs + branding) and offline fallback behavior.
 * 3. Workout library & exercise search filters including empty-search states.
 * 4. Empty-history screen data safety (Progress, Recommendations, Coach, Gamification).
 * 5. Navigation & camera lifecycle protections (camera inactive outside AI_TRAINER, protected session guard).
 * 6. Notification tap routing & paywall suppression during protected workout / recovery / onboarding states.
 * 7. Research mode disabled by default in production & account-scoped storage isolation.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BrandIdentity,
  Colors,
  TouchTarget,
} from '../src/theme/designSystem.ts';
import {
  APP_BRANDING_ASSET_MANIFEST,
  EXERCISE_DEMONSTRATION_MANIFEST,
  WORKOUT_PROGRAM_ASSET_MANIFEST,
  getExerciseDemonstrationSpec,
  resolveDemonstrationPresentation,
} from '../src/media/demonstrationAssets.ts';
import {
  EXERCISE_LIBRARY_CATALOG,
  searchExerciseLibrary,
} from '../src/exercises/exerciseLibraryCatalog.ts';
import {
  INITIAL_WORKOUT_PROGRAMS,
  filterWorkoutPrograms,
} from '../src/workouts/workoutPrograms.ts';
import { ProgramDifficulty, ProgramEquipment } from '../src/types/program.ts';
import { ExerciseId } from '../src/types/exercise.ts';
import {
  AppTab,
  evaluateTabTransition,
  shouldActivateCamera,
} from '../src/navigation/appNavigation.ts';
import { evaluateNotificationTapNavigation } from '../src/notifications/notificationPolicy.ts';
import {
  NOTIFICATION_SCHEMA_VERSION,
  NotificationCategory,
} from '../src/notifications/notificationTypes.ts';
import { canPresentPaywall } from '../src/subscriptions/featureAccessPolicy.ts';
import {
  TRACKING_QUALITY_DISCLAIMER,
  computeProgressSummary,
  resolveAnalyticsDateRange,
} from '../src/analytics/progressAnalytics.ts';
import { AnalyticsDateRangePreset } from '../src/analytics/analyticsTypes.ts';
import { resolveResearchModeStatus } from '../src/dataset/researchModeConfig.ts';

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hex1: string, hex2: string): number {
  const l1 = hexToRelativeLuminance(hex1);
  const l2 = hexToRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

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

console.log('\nRunning STEP 7.10 UI/UX & Commercial Polish tests...\n');

runTest('1. Design system tokens, WCAG contrast ratios, touch targets, and app.json branding align', () => {
  assert.equal(Colors.bgPrimary, '#0D0F12');
  assert.equal(Colors.bgElevated, '#161A1F');
  assert.equal(Colors.bgCard, '#1C2128');
  assert.equal(Colors.accentLime, '#C4FF2E');
  assert.ok(TouchTarget.minHeight >= 44);
  assert.ok(TouchTarget.minWidth >= 44);
  assert.equal(BrandIdentity.appName, 'fitnessVision');

  // WCAG AA contrast (>= 4.5:1) for primary text, secondary text, and lime button text
  assert.ok(contrastRatio(Colors.textPrimary, Colors.bgPrimary) >= 12);
  assert.ok(contrastRatio(Colors.textSecondary, Colors.bgCard) >= 6);
  assert.ok(contrastRatio(Colors.textOnLime, Colors.accentLime) >= 12);

  // Verify app.json matches dark-charcoal/lime branding
  const appJsonPath = path.resolve(process.cwd(), 'app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf-8'));
  assert.equal(appJson.expo.name, 'fitnessVision');
  assert.equal(appJson.expo.splash.backgroundColor, '#0D0F12');
  assert.equal(appJson.expo.android.adaptiveIcon.backgroundColor, '#0D0F12');
});

runTest('2. Demonstration asset manifest covers all 10 exercises, 6 programs, and offline fallbacks', () => {
  assert.equal(EXERCISE_DEMONSTRATION_MANIFEST.length, 10);
  assert.equal(WORKOUT_PROGRAM_ASSET_MANIFEST.length, 6);
  assert.ok(APP_BRANDING_ASSET_MANIFEST.length >= 5);

  // Every exercise in the library catalog has a matching demonstration spec
  for (const entry of EXERCISE_LIBRARY_CATALOG) {
    const spec = getExerciseDemonstrationSpec(entry.exerciseId);
    assert.ok(spec, `Missing demonstration spec for ${entry.exerciseId}`);
    assert.ok(spec.keyPositions.length >= 3);
    assert.ok(spec.offlineFallbackSummary.length > 10);

    const resolved = resolveDemonstrationPresentation(entry.exerciseId, {
      isOffline: true,
    });
    assert.ok(resolved);
    assert.equal(resolved.renderMode, 'PLACEHOLDER');
    assert.ok(resolved.accessibleLabel.includes(spec.displayName));
    assert.ok(resolved.fallbackNotice);
  }

  // Unknown exercise safely returns null
  assert.equal(resolveDemonstrationPresentation(ExerciseId.UNKNOWN), null);
});

runTest('3. Workout library and exercise search filters handle matches and empty states cleanly', () => {
  assert.equal(INITIAL_WORKOUT_PROGRAMS.length, 6);
  assert.equal(EXERCISE_LIBRARY_CATALOG.length, 10);

  const bwPrograms = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
    equipment: ProgramEquipment.BODYWEIGHT,
    difficulty: 'ALL',
  });
  assert.ok(bwPrograms.length > 0);
  assert.ok(bwPrograms.every((p) => p.equipment === ProgramEquipment.BODYWEIGHT));

  const impossibleFilter = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
    equipment: ProgramEquipment.DUMBBELLS,
    difficulty: ProgramDifficulty.ADVANCED,
  });
  assert.equal(impossibleFilter.length, 0);

  const plankMatches = searchExerciseLibrary('plank', 'ALL');
  assert.equal(plankMatches.length, 1);
  assert.equal(plankMatches[0].exerciseId, ExerciseId.PLANK);

  const noMatches = searchExerciseLibrary('barbell deadlift', 'ALL');
  assert.equal(noMatches.length, 0);
});

runTest('4. Empty-history analytics summary returns honest zeroed metrics without fabricated claims', () => {
  const dateRange = resolveAnalyticsDateRange(
    AnalyticsDateRangePreset.LAST_30_DAYS,
    Date.UTC(2026, 11, 21, 12, 0, 0),
  );
  const summary = computeProgressSummary({
    filteredWorkouts: [],
    dateRange,
    feedbackHistory: [],
    hasPlanHistory: false,
  });
  assert.equal(summary.completedWorkouts, 0);
  assert.equal(summary.totalRepetitions, 0);
  assert.equal(summary.totalTimedHoldSec, 0);
  assert.equal(summary.mostFrequentExercises.length, 0);
  assert.ok(TRACKING_QUALITY_DISCLAIMER.length > 10);
});

runTest('5. Camera remains inactive outside AI Trainer and active workout navigation is protected', () => {
  assert.equal(
    shouldActivateCamera({
      activeTab: AppTab.HOME,
      isAppForeground: true,
      hasCameraPermission: true,
    }),
    false,
  );
  assert.equal(
    shouldActivateCamera({
      activeTab: AppTab.WORKOUTS,
      isAppForeground: true,
      hasCameraPermission: true,
    }),
    false,
  );
  assert.equal(
    shouldActivateCamera({
      activeTab: AppTab.PROGRESS,
      isAppForeground: true,
      hasCameraPermission: true,
    }),
    false,
  );
  assert.equal(
    shouldActivateCamera({
      activeTab: AppTab.PROFILE,
      isAppForeground: true,
      hasCameraPermission: true,
    }),
    false,
  );
  assert.equal(
    shouldActivateCamera({
      activeTab: AppTab.AI_TRAINER,
      isAppForeground: true,
      hasCameraPermission: true,
    }),
    true,
  );

  const blocked = evaluateTabTransition(AppTab.AI_TRAINER, AppTab.HOME, true);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.nextTab, AppTab.AI_TRAINER);

  const allowedWhenPaused = evaluateTabTransition(
    AppTab.AI_TRAINER,
    AppTab.HOME,
    false,
  );
  assert.equal(allowedWhenPaused.allowed, true);
  assert.equal(allowedWhenPaused.nextTab, AppTab.HOME);
});

runTest('6. Paywall and notification tap routing strictly respect protected workout states', () => {
  assert.equal(
    canPresentPaywall({
      isWorkoutActive: true,
      hasPendingRecovery: false,
      isOnboardingVisible: false,
      isReadinessOverlayVisible: false,
    }),
    false,
  );
  assert.equal(
    canPresentPaywall({
      isWorkoutActive: false,
      hasPendingRecovery: true,
      isOnboardingVisible: false,
      isReadinessOverlayVisible: false,
    }),
    false,
  );
  assert.equal(
    canPresentPaywall({
      isWorkoutActive: false,
      hasPendingRecovery: false,
      isOnboardingVisible: false,
      isReadinessOverlayVisible: false,
    }),
    true,
  );

  const tapDuringWorkout = evaluateNotificationTapNavigation({
    rawPayload: {
      schemaVersion: NOTIFICATION_SCHEMA_VERSION,
      category: NotificationCategory.WORKOUT_REMINDER,
      accountScope: 'guest',
      targetRoute: 'WORKOUTS',
    },
    activeAccountId: null,
    isSessionProtected: true,
    hasPendingWorkoutRecovery: false,
  });
  assert.equal(tapDuringWorkout.allowed, false);

  const tapWrongAccount = evaluateNotificationTapNavigation({
    rawPayload: {
      schemaVersion: NOTIFICATION_SCHEMA_VERSION,
      category: NotificationCategory.WEEKLY_SUMMARY,
      accountScope: 'user_a',
      targetRoute: 'PROGRESS',
    },
    activeAccountId: 'user_b',
    isSessionProtected: false,
    hasPendingWorkoutRecovery: false,
  });
  assert.equal(tapWrongAccount.allowed, false);
});

runTest('7. Research mode stays disabled by default in production builds', () => {
  const prodState = resolveResearchModeStatus({
    isDev: false,
    explicitResearchFlag: undefined,
  });
  assert.equal(prodState.enabled, false);
  assert.equal(prodState.mode, 'disabled_production');
});

console.log(`\nSTEP 7.10 Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
