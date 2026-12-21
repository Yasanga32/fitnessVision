/**
 * STEP 7.11 — Deterministic Synthetic JS Benchmark Suite.
 *
 * Measures wall-clock JavaScript execution times in Node.js (distinct from
 * physical-device camera FPS, GPU inference, native memory, or battery drain).
 */

import { ExerciseTrackerManager } from '../src/exercises/exerciseManager.ts';
import {
  ExerciseId,
  ExerciseTrackingMode,
} from '../src/types/exercise.ts';
import type { Landmark } from '../src/types/pose.ts';
import {
  WORKOUT_SCHEMA_VERSION,
  type WorkoutHistoryEntry,
} from '../src/types/workout.ts';
import {
  computeProgressSummary,
  resolveAnalyticsDateRange,
} from '../src/analytics/progressAnalytics.ts';
import { AnalyticsDateRangePreset } from '../src/analytics/analyticsTypes.ts';
import { computePersonalRecords } from '../src/analytics/personalRecords.ts';
import { computeTrainingConsistency } from '../src/analytics/trainingConsistency.ts';
import { generateRecommendations } from '../src/recommendations/recommendationEngine.ts';
import { DEFAULT_RECOMMENDATION_PREFERENCES } from '../src/recommendations/recommendationTypes.ts';
import { INITIAL_WORKOUT_PROGRAMS } from '../src/workouts/workoutPrograms.ts';
import { evaluateAchievements } from '../src/gamification/achievementEngine.ts';
import { buildPlannedNotifications } from '../src/notifications/notificationScheduler.ts';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../src/notifications/notificationTypes.ts';
import { WorkoutRepository } from '../src/workouts/workoutRepository.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';

function makeSyntheticLandmarks(phase: number): Landmark[] {
  const bend = Math.sin(phase) * 0.15;
  const lms: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
    presence: 0.95,
  }));
  lms[11] = { x: 0.5, y: 0.25 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[12] = { x: 0.51, y: 0.25 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[13] = { x: 0.5, y: 0.38 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[14] = { x: 0.51, y: 0.38 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[15] = { x: 0.5, y: 0.5 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[16] = { x: 0.51, y: 0.5 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[23] = { x: 0.5, y: 0.52 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[24] = { x: 0.51, y: 0.52 + bend, z: 0, visibility: 0.98, presence: 0.98 };
  lms[25] = { x: 0.54, y: 0.72, z: 0, visibility: 0.98, presence: 0.98 };
  lms[26] = { x: 0.55, y: 0.72, z: 0, visibility: 0.98, presence: 0.98 };
  lms[27] = { x: 0.5, y: 0.92, z: 0, visibility: 0.98, presence: 0.98 };
  lms[28] = { x: 0.51, y: 0.92, z: 0, visibility: 0.98, presence: 0.98 };
  return lms;
}

function makeLargeHistory(count: number, nowMs: number): WorkoutHistoryEntry[] {
  const entries: WorkoutHistoryEntry[] = [];
  for (let i = 0; i < count; i++) {
    const finishedAtMs = nowMs - i * 86_400_000 * 0.5;
    entries.push({
      schemaVersion: WORKOUT_SCHEMA_VERSION,
      id: `bench_w_${i}`,
      savedAtMs: finishedAtMs,
      summary: {
        schemaVersion: WORKOUT_SCHEMA_VERSION,
        workoutId: `bench_w_${i}`,
        name: `Benchmark Workout ${i}`,
        programId: INITIAL_WORKOUT_PROGRAMS[i % INITIAL_WORKOUT_PROGRAMS.length].id,
        programName: INITIAL_WORKOUT_PROGRAMS[i % INITIAL_WORKOUT_PROGRAMS.length].name,
        status: 'COMPLETED',
        startedAtMs: finishedAtMs - 900_000,
        finishedAtMs,
        totalElapsedMs: 900_000,
        activeSetDurationMs: 600_000,
        restDurationMs: 300_000,
        pausedDurationMs: 0,
        totalCompletedSets: 6,
        totalCancelledSets: 0,
        totalReps: 60,
        totalHoldDurationSec: 45,
        exercises: [
          {
            instanceId: `inst_sq_${i}`,
            exerciseId: ExerciseId.SQUAT,
            displayName: 'Squat',
            trackingMode: ExerciseTrackingMode.REPETITIONS,
            selectedSide: null,
            targetSets: 3,
            targetRepsPerSet: 12,
            completedSetsCount: 3,
            cancelledSetsCount: 0,
            totalReps: 36,
            sets: [],
          },
          {
            instanceId: `inst_pl_${i}`,
            exerciseId: ExerciseId.PLANK,
            displayName: 'Forearm Plank',
            trackingMode: ExerciseTrackingMode.HOLD_DURATION,
            selectedSide: null,
            targetSets: 2,
            targetRepsPerSet: 0,
            targetHoldDurationSec: 30,
            completedSetsCount: 2,
            cancelledSetsCount: 0,
            totalReps: 0,
            totalHoldDurationSec: 45,
            sets: [],
          },
        ],
        repCountDisclaimer: 'AI-tracked benchmark.',
      },
    });
  }
  return entries;
}

async function runBenchmarks(): Promise<void> {
  const nowMs = Date.UTC(2026, 11, 21, 15, 0, 0);
  const dims = { width: 720, height: 1280 };
  const allExercises = [
    ExerciseId.SQUAT,
    ExerciseId.PUSH_UP,
    ExerciseId.BICEP_CURL,
    ExerciseId.PLANK,
    ExerciseId.GLUTE_BRIDGE,
    ExerciseId.LUNGE,
    ExerciseId.CALF_RAISE,
    ExerciseId.JUMPING_JACK,
    ExerciseId.SHOULDER_PRESS,
    ExerciseId.LATERAL_RAISE,
  ] as const;

  console.log(`\n=== fitnessVision STEP 7.11 Synthetic JS Benchmarks (Node ${process.version}, ${process.platform}/${process.arch}) ===\n`);

  // 1. All 10 Exercise Trackers: 1,800 frames each (18,000 total frames)
  const manager = new ExerciseTrackerManager({ initialExerciseId: ExerciseId.SQUAT });
  const prebuiltFrames = Array.from({ length: 1800 }, (_, i) => makeSyntheticLandmarks(i * 0.1));
  const tTrackStart = performance.now();
  for (const id of allExercises) {
    manager.selectExercise(id);
    for (let i = 0; i < 1800; i++) {
      manager.update({
        landmarks: prebuiltFrames[i],
        frameDimensions: dims,
        jointAngles: [],
        timestampSec: (i + 1) / 30,
      });
    }
  }
  const tTrackMs = performance.now() - tTrackStart;
  console.log(
    `1. All 10 trackers (18,000 frames total): ${tTrackMs.toFixed(1)} ms (${(tTrackMs / 18000).toFixed(4)} ms/frame, ${Math.round(18000 / (tTrackMs / 1000))} synthetic frames/sec)`,
  );

  // 2. Large workout history (500 workouts) analytics aggregation
  const history500 = makeLargeHistory(500, nowMs);
  const tAnalyticsStart = performance.now();
  const range = resolveAnalyticsDateRange(AnalyticsDateRangePreset.ALL_TIME, nowMs);
  computeProgressSummary({
    filteredWorkouts: history500,
    dateRange: range,
    feedbackHistory: [],
    hasPlanHistory: false,
  });
  const prs500 = computePersonalRecords({
    completedWorkouts: history500,
    feedbackHistory: [],
  });
  const consistency500 = computeTrainingConsistency({
    completedWorkouts: history500,
    targetDaysPerWeek: 3,
    nowMs,
  });
  const tAnalyticsMs = performance.now() - tAnalyticsStart;
  console.log(`2. Analytics aggregation (500 workouts): ${tAnalyticsMs.toFixed(2)} ms`);

  // 3. Recommendation engine on 500 workouts
  const tRecStart = performance.now();
  const rec = generateRecommendations({
    profile: null,
    history: history500,
    feedbackHistory: [],
    programs: INITIAL_WORKOUT_PROGRAMS,
    preferences: DEFAULT_RECOMMENDATION_PREFERENCES,
    dismissedProgramIds: [],
    acceptedProgressionIds: [],
    existingPlan: null,
    nowMs,
  });
  const tRecMs = performance.now() - tRecStart;
  console.log(`3. Recommendation engine (500 workouts): ${tRecMs.toFixed(2)} ms`);

  // 4. Gamification 15 achievements rebuild on 500 workouts
  const tGamStart = performance.now();
  evaluateAchievements({
    completedWorkouts: history500,
    personalRecords: prs500,
    consistency: consistency500,
    feedbackHistory: [],
    activePlan: rec.weeklyPlan,
    existingUnlockTimestamps: {},
    nowMs,
  });
  const tGamMs = performance.now() - tGamStart;
  console.log(`4. Gamification 15 achievements rebuild (500 workouts): ${tGamMs.toFixed(2)} ms`);

  // 5. Notification planning
  const tNotifStart = performance.now();
  buildPlannedNotifications({
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: true },
    accountId: null,
    weeklyPlan: rec.weeklyPlan,
    completedWorkouts: history500,
    recovery: rec.recovery,
    currentWeekGoalMet: false,
    nowMs,
  });
  const tNotifMs = performance.now() - tNotifStart;
  console.log(`5. Notification schedule planning (500 workouts): ${tNotifMs.toFixed(2)} ms`);

  // 6. Storage serialization & hydration roundtrip (500 workouts)
  const storage = new InMemoryKeyValueStorage();
  const tSerStart = performance.now();
  const json = JSON.stringify({
    schemaVersion: WORKOUT_SCHEMA_VERSION,
    updatedAtMs: nowMs,
    entries: history500,
  });
  await storage.setItem('fitnessVision.workoutHistory.v1', json);
  const repo = new WorkoutRepository({ storage });
  const hydrated = await repo.loadWorkoutHistory();
  const tSerMs = performance.now() - tSerStart;
  console.log(
    `6. Storage serialize + validate + hydrate (500 workouts, ${(json.length / 1024).toFixed(1)} KB): ${tSerMs.toFixed(2)} ms (${hydrated.entries.length} entries)`,
  );
  console.log('');
}

void runBenchmarks();
