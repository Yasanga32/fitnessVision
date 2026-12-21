/**
 * Deterministic Weekly Training Plan Generator (STEP 7.4, Section 4).
 *
 * - Builds a balanced Mon–Sun 7-day plan from compatible local workout programs.
 * - Respects `daysPerWeek` (1..6) and user-selected `preferredTrainingDays`.
 * - Tracks `SCHEDULED`, `COMPLETED`, `MISSED`, and `REST` days.
 * - NEVER increases future workout volume to compensate for missed workouts.
 * - Preserves completed workout history when regenerating future plans.
 * - Supports manual workout substitution on any scheduled day.
 */

import { TrainingDay, UserEquipmentOption } from '../types/profile.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  PlanDayStatus,
  type RecommendationPreferences,
  type RecommendedWorkout,
  type WeeklyPlanDaySlot,
  type WeeklyTrainingPlan,
} from './recommendationTypes.ts';

export const ORDERED_TRAINING_DAYS: readonly TrainingDay[] = [
  TrainingDay.MON,
  TrainingDay.TUE,
  TrainingDay.WED,
  TrainingDay.THU,
  TrainingDay.FRI,
  TrainingDay.SAT,
  TrainingDay.SUN,
];

/** Default balanced spacing patterns for 1..6 days/week when user didn't pick specific days. */
const DEFAULT_DAY_PATTERNS: Record<number, readonly number[]> = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 4, 5],
  6: [0, 1, 2, 3, 4, 5],
};

/** Returns 0 (MON) .. 6 (SUN) in UTC for deterministic date behavior across timezones. */
export function getIsoDayIndex(timestampMs: number): number {
  const d = new Date(timestampMs);
  const utcDay = d.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  return utcDay === 0 ? 6 : utcDay - 1;
}

/** Returns YYYY-MM-DD of the Monday starting the ISO week containing `timestampMs`. */
export function getWeekStartIso(timestampMs: number): string {
  const dayIdx = getIsoDayIndex(timestampMs);
  const d = new Date(timestampMs);
  const mondayMs =
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
    dayIdx * 86_400_000;
  const mon = new Date(mondayMs);
  const yyyy = mon.getUTCFullYear();
  const mm = String(mon.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(mon.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function resolveTrainingDayIndices(
  daysPerWeek: number,
  preferredDays: readonly TrainingDay[],
): Set<number> {
  const targetCount = Math.max(1, Math.min(6, Math.floor(daysPerWeek)));
  const selected = new Set<number>();

  for (const day of preferredDays) {
    const idx = ORDERED_TRAINING_DAYS.indexOf(day);
    if (idx >= 0 && selected.size < targetCount) {
      selected.add(idx);
    }
  }

  // Fill any remaining days using the balanced spacing pattern
  const pattern = DEFAULT_DAY_PATTERNS[targetCount] ?? DEFAULT_DAY_PATTERNS[3];
  for (const idx of pattern) {
    if (selected.size >= targetCount) break;
    selected.add(idx);
  }
  for (let i = 0; i < 7 && selected.size < targetCount; i += 1) {
    selected.add(i);
  }

  return selected;
}

export function buildWeeklyTrainingPlan(params: {
  rankedWorkouts: readonly RecommendedWorkout[];
  preferences: RecommendationPreferences;
  availableEquipment: UserEquipmentOption;
  history: readonly WorkoutHistoryEntry[];
  existingPlan: WeeklyTrainingPlan | null;
  nowMs: number;
  forceRegenerate?: boolean;
}): WeeklyTrainingPlan {
  const {
    rankedWorkouts,
    preferences,
    availableEquipment,
    history,
    existingPlan,
    nowMs,
    forceRegenerate = false,
  } = params;

  const weekStartIso = getWeekStartIso(nowMs);
  const todayIdx = getIsoDayIndex(nowMs);
  const trainingDaySet = resolveTrainingDayIndices(
    preferences.daysPerWeek,
    preferences.preferredTrainingDays,
  );

  // Map completed workouts from this week by day index
  const completedByDayIdx = new Map<number, WorkoutHistoryEntry>();
  for (const entry of history) {
    if (entry.summary.status !== 'COMPLETED') continue;
    if (getWeekStartIso(entry.summary.finishedAtMs) !== weekStartIso) continue;
    const idx = getIsoDayIndex(entry.summary.finishedAtMs);
    if (!completedByDayIdx.has(idx)) {
      completedByDayIdx.set(idx, entry);
    }
  }

  const preserveSameWeekSubstitutions =
    !forceRegenerate &&
    existingPlan !== null &&
    existingPlan.weekStartIso === weekStartIso;

  let rotationCursor = 0;
  const days: WeeklyPlanDaySlot[] = ORDERED_TRAINING_DAYS.map((day, idx) => {
    const completedEntry = completedByDayIdx.get(idx) ?? null;
    const prevSlot = preserveSameWeekSubstitutions
      ? existingPlan.days[idx] ?? null
      : null;

    if (!trainingDaySet.has(idx)) {
      return {
        day,
        dayIndex: idx,
        isRestDay: true,
        programId: completedEntry?.summary.programId ?? null,
        programName: completedEntry
          ? (completedEntry.summary.programName ?? completedEntry.summary.name)
          : null,
        estimatedDurationMin: 0,
        status: completedEntry ? PlanDayStatus.COMPLETED : PlanDayStatus.REST,
        completedWorkoutId: completedEntry?.id ?? null,
        isManualSubstitution: false,
      };
    }

    // Preserve manual substitution if the substituted program is still compatible
    let chosenProgram =
      prevSlot && prevSlot.isManualSubstitution && prevSlot.programId
        ? rankedWorkouts.find((w) => w.program.id === prevSlot.programId)?.program ??
          null
        : null;
    const isManualSubstitution = chosenProgram !== null;

    if (!chosenProgram && rankedWorkouts.length > 0) {
      chosenProgram =
        rankedWorkouts[rotationCursor % rankedWorkouts.length].program;
      rotationCursor += 1;
    }

    let status: PlanDayStatus = PlanDayStatus.SCHEDULED;
    if (completedEntry) {
      status = PlanDayStatus.COMPLETED;
    } else if (idx < todayIdx) {
      // Mark past uncompleted training day as MISSED without inflating future days
      status = PlanDayStatus.MISSED;
    }

    return {
      day,
      dayIndex: idx,
      isRestDay: false,
      programId: chosenProgram?.id ?? null,
      programName: chosenProgram?.name ?? null,
      estimatedDurationMin: chosenProgram?.estimatedDurationMin ?? 0,
      status,
      completedWorkoutId: completedEntry?.id ?? null,
      isManualSubstitution,
    };
  });

  const completedCount = days.filter((d) => d.status === PlanDayStatus.COMPLETED).length;
  const scheduledCount = days.filter((d) => !d.isRestDay).length;
  const missedCount = days.filter((d) => d.status === PlanDayStatus.MISSED).length;

  const coverageNote =
    availableEquipment === UserEquipmentOption.NO_EQUIPMENT
      ? 'Built from compatible bodyweight templates in the current 10-exercise library (pulling and external-load movements are not yet included).'
      : 'Built from compatible bodyweight and dumbbell templates in the current 10-exercise library; coverage reflects only currently supported trackers.';

  return {
    id: `plan_${weekStartIso}`,
    weekStartIso,
    generatedAtMs: nowMs,
    daysPerWeek: Math.max(1, Math.min(6, Math.floor(preferences.daysPerWeek))),
    preferredDays: [...preferences.preferredTrainingDays],
    days,
    completedCount,
    scheduledCount,
    missedCount,
    coverageNote,
  };
}

/**
 * Pure helper to manually substitute a compatible workout on a specific day of
 * an existing weekly plan without altering completed workout history.
 */
export function substituteWeeklyPlanDay(
  plan: WeeklyTrainingPlan,
  day: TrainingDay,
  replacement: RecommendedWorkout,
): WeeklyTrainingPlan {
  const days = plan.days.map((slot) => {
    if (slot.day !== day) return slot;
    return {
      ...slot,
      isRestDay: false,
      programId: replacement.program.id,
      programName: replacement.program.name,
      estimatedDurationMin: replacement.program.estimatedDurationMin,
      status:
        slot.status === PlanDayStatus.COMPLETED
          ? PlanDayStatus.COMPLETED
          : PlanDayStatus.SCHEDULED,
      isManualSubstitution: true,
    };
  });

  return {
    ...plan,
    days,
    scheduledCount: days.filter((d) => !d.isRestDay).length,
    completedCount: days.filter((d) => d.status === PlanDayStatus.COMPLETED).length,
    missedCount: days.filter((d) => d.status === PlanDayStatus.MISSED).length,
  };
}
