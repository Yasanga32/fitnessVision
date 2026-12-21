/**
 * Local-Calendar Workout Activity Calendar Engine (STEP 7.5, Section 6).
 *
 * - Uses local calendar dates constructed at local noon (12:00:00) so DST
 *   transitions never shift dates across midnight.
 * - Handles month/year boundaries, leap years (e.g. Feb 29), multiple workouts
 *   on the same day, planned rest days, and missed planned workouts.
 * - Never marks unplanned rest days as failed workouts.
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import { toLocalCalendarDayKey } from '../analysis/workoutHistoryAnalytics.ts';
import {
  PlanDayStatus,
  type WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes.ts';
import type {
  ActivityCalendarDay,
  ActivityCalendarMonth,
} from './analyticsTypes.ts';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatLocalDayKey(
  year: number,
  monthZeroBased: number,
  dayOfMonth: number,
): string {
  return `${year}-${pad2(monthZeroBased + 1)}-${pad2(dayOfMonth)}`;
}

export function getDaysInMonth(year: number, monthZeroBased: number): number {
  return new Date(year, monthZeroBased + 1, 0).getDate();
}

export function navigateCalendarMonth(
  year: number,
  monthZeroBased: number,
  deltaMonths: number,
): { year: number; month: number } {
  const d = new Date(year, monthZeroBased + deltaMonths, 1, 12, 0, 0);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/**
 * Builds a Monday-start local calendar month grid (always full 7-day rows).
 */
export function buildActivityCalendarMonth(params: {
  year: number;
  month: number; // 0..11
  completedWorkouts: readonly WorkoutHistoryEntry[];
  activePlan: WeeklyTrainingPlan | null;
  nowMs: number;
}): ActivityCalendarMonth {
  const { year, month, completedWorkouts, activePlan, nowMs } = params;
  const todayKey = toLocalCalendarDayKey(nowMs);

  // Index completed workouts by local YYYY-MM-DD
  const workoutsByDay = new Map<string, WorkoutHistoryEntry[]>();
  for (const entry of completedWorkouts) {
    if (entry.summary.status !== 'COMPLETED') continue;
    const key = toLocalCalendarDayKey(entry.summary.finishedAtMs);
    const list = workoutsByDay.get(key) ?? [];
    list.push(entry);
    workoutsByDay.set(key, list);
  }

  // Index planned rest / missed days ONLY for the active plan's exact week
  const plannedRestDays = new Set<string>();
  const plannedMissedDays = new Set<string>();
  if (activePlan) {
    const [py, pm, pd] = activePlan.weekStartIso.split('-').map(Number);
    if (Number.isFinite(py) && Number.isFinite(pm) && Number.isFinite(pd)) {
      for (const slot of activePlan.days) {
        const slotDate = new Date(py, pm - 1, pd + slot.dayIndex, 12, 0, 0);
        const key = formatLocalDayKey(
          slotDate.getFullYear(),
          slotDate.getMonth(),
          slotDate.getDate(),
        );
        if (slot.isRestDay) {
          plannedRestDays.add(key);
        } else if (slot.status === PlanDayStatus.MISSED) {
          plannedMissedDays.add(key);
        }
      }
    }
  }

  const firstOfMonth = new Date(year, month, 1, 12, 0, 0);
  const firstDow = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const leadingEmptyDays = firstDow === 0 ? 6 : firstDow - 1; // Monday-start offset
  const daysInMonth = getDaysInMonth(year, month);
  const totalCells = Math.ceil((leadingEmptyDays + daysInMonth) / 7) * 7;

  const days: ActivityCalendarDay[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayOffset = i - leadingEmptyDays + 1;
    const cellDate = new Date(year, month, dayOffset, 12, 0, 0);
    const cYear = cellDate.getFullYear();
    const cMonth = cellDate.getMonth();
    const cDay = cellDate.getDate();
    const dayKey = formatLocalDayKey(cYear, cMonth, cDay);
    const dayWorkouts = workoutsByDay.get(dayKey) ?? [];

    days.push({
      dayKey,
      year: cYear,
      month: cMonth,
      dayOfMonth: cDay,
      isCurrentMonth: cMonth === month && cYear === year,
      isToday: dayKey === todayKey,
      workoutsCount: dayWorkouts.length,
      workouts: dayWorkouts,
      isPlannedRestDay: plannedRestDays.has(dayKey),
      isMissedPlannedWorkout:
        dayWorkouts.length === 0 && plannedMissedDays.has(dayKey),
    });
  }

  return {
    year,
    month,
    label: `${MONTH_NAMES[month]} ${year}`,
    days,
  };
}
