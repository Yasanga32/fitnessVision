/**
 * Deterministic Local Notification Planner (STEP 7.8, Sections 4, 5 & 10).
 *
 * Pure function operating on a bounded 7-day local-calendar horizon:
 * - Respects user-selected training days, reminder time, and quiet hours.
 * - Cancels / omits today's workout reminder if today's workout or the weekly
 *   goal is already completed.
 * - Suppresses workout reminders when pain is reported (safety overrides engagement).
 * - Never sends guilt-based, streak-pressuring, or speculative performance claims.
 * - Uses stable deterministic notification IDs to prevent duplicate schedules.
 */

import type { TrainingDay } from '../types/profile.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  RecoveryAssessment,
  WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes.ts';
import { toLocalCalendarDayKey } from '../analysis/workoutHistoryAnalytics.ts';
import { ORDERED_TRAINING_DAYS } from '../recommendations/trainingPlanGenerator.ts';
import { adjustTriggerForQuietHours } from './notificationPolicy.ts';
import {
  NOTIFICATION_SCHEMA_VERSION,
  NotificationCategory,
  type NotificationPreferences,
  type PlannedLocalNotification,
} from './notificationTypes.ts';

const HORIZON_DAYS = 7;

function localDateToTrainingDay(d: Date): TrainingDay {
  const dow = d.getDay(); // 0=Sun..6=Sat
  const idx = dow === 0 ? 6 : dow - 1; // 0=MON..6=SUN
  return ORDERED_TRAINING_DAYS[idx];
}

export function buildPlannedNotifications(params: {
  preferences: NotificationPreferences;
  accountId: string | null;
  weeklyPlan: WeeklyTrainingPlan;
  completedWorkouts: readonly WorkoutHistoryEntry[];
  recovery: RecoveryAssessment;
  currentWeekGoalMet: boolean;
  nowMs: number;
}): PlannedLocalNotification[] {
  const {
    preferences,
    accountId,
    weeklyPlan,
    completedWorkouts,
    recovery,
    currentWeekGoalMet,
    nowMs,
  } = params;

  if (!preferences.enabled) {
    return [];
  }

  const accountScope = accountId ?? 'guest';
  const todayKey = toLocalCalendarDayKey(nowMs);
  const completedToday = completedWorkouts.some(
    (w) =>
      w?.summary?.status === 'COMPLETED' &&
      toLocalCalendarDayKey(w.summary.finishedAtMs) === todayKey,
  );

  // Determine training days from explicit notification preference or weekly plan
  const planTrainingDays = new Set<TrainingDay>(
    weeklyPlan.days.filter((d) => !d.isRestDay).map((d) => d.day),
  );
  const activeTrainingDays =
    preferences.reminderDays.length > 0
      ? new Set<TrainingDay>(preferences.reminderDays)
      : planTrainingDays;

  const planned: PlannedLocalNotification[] = [];
  const baseDate = new Date(nowMs);
  const maxWeekly = Math.max(1, Math.min(14, preferences.maxNotificationsPerWeek));
  const dailyBudget = preferences.weeklySummaryEnabled
    ? Math.max(1, maxWeekly - 1)
    : maxWeekly;

  for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
    if (planned.length >= dailyBudget) break;

    const targetDate = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate() + offset,
      preferences.reminderHour,
      preferences.reminderMinute,
      0,
      0,
    );
    const triggerAtMs = adjustTriggerForQuietHours(
      targetDate.getTime(),
      preferences.quietHours,
    );
    if (triggerAtMs <= nowMs) {
      continue;
    }

    const dayKey = toLocalCalendarDayKey(targetDate.getTime());
    const dayCode = localDateToTrainingDay(targetDate);
    const isTrainingDay = activeTrainingDays.has(dayCode);
    const isToday = offset === 0;

    // 1. Workout Reminders (suppressed if pain reported, completed today, or weekly goal met)
    if (
      preferences.workoutRemindersEnabled &&
      isTrainingDay &&
      !recovery.painReported &&
      !(isToday && completedToday) &&
      !(isToday && currentWeekGoalMet)
    ) {
      const slot = weeklyPlan.days.find((s) => s.day === dayCode);
      const id = `fv_${accountScope}_workout_${dayKey}`;
      planned.push({
        id,
        category: NotificationCategory.WORKOUT_REMINDER,
        title: 'Planned Workout Reminder',
        body: slot?.programName
          ? `${slot.programName} is on your schedule today when you're ready.`
          : 'You have a planned home workout today when you are ready.',
        triggerAtMs,
        payload: {
          schemaVersion: NOTIFICATION_SCHEMA_VERSION,
          notificationId: id,
          category: NotificationCategory.WORKOUT_REMINDER,
          accountScope,
          targetRoute: 'WORKOUTS',
          programId: slot?.programId ?? null,
        },
      });
      continue;
    }

    // 2. Optional Recovery Reminders on planned rest days (or when pain is reported)
    if (
      preferences.recoveryRemindersEnabled &&
      (!isTrainingDay || recovery.painReported)
    ) {
      const id = `fv_${accountScope}_recovery_${dayKey}`;
      planned.push({
        id,
        category: NotificationCategory.RECOVERY_REMINDER,
        title: 'Planned Rest & Recovery Day',
        body: recovery.painReported
          ? 'Rest is prioritized while pain is reported. Take care and consult a professional if needed.'
          : 'Today is a planned rest day — recovery supports sustainable training.',
        triggerAtMs,
        payload: {
          schemaVersion: NOTIFICATION_SCHEMA_VERSION,
          notificationId: id,
          category: NotificationCategory.RECOVERY_REMINDER,
          accountScope,
          targetRoute: 'HOME',
        },
      });
    }
  }

  // 3. Weekly Summary Notification (Sunday evening, factual availability notice only)
  if (preferences.weeklySummaryEnabled && planned.length < maxWeekly) {
    const dow = baseDate.getDay(); // 0 = Sun
    const daysUntilSunday = dow === 0 ? 0 : 7 - dow;
    const sunDate = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate() + daysUntilSunday,
      19,
      0,
      0,
      0,
    );
    const sunTrigger = adjustTriggerForQuietHours(
      sunDate.getTime(),
      preferences.quietHours,
    );
    if (sunTrigger > nowMs) {
      const sunKey = toLocalCalendarDayKey(sunDate.getTime());
      const id = `fv_${accountScope}_weekly_summary_${sunKey}`;
      planned.push({
        id,
        category: NotificationCategory.WEEKLY_SUMMARY,
        title: 'Weekly Training Summary Ready',
        body: 'Open Progress to review your locally recorded workouts and weekly summary.',
        triggerAtMs: sunTrigger,
        payload: {
          schemaVersion: NOTIFICATION_SCHEMA_VERSION,
          notificationId: id,
          category: NotificationCategory.WEEKLY_SUMMARY,
          accountScope,
          targetRoute: 'PROGRESS',
        },
      });
    }
  }

  return planned.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
}
