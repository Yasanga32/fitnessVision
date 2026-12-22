/**
 * Pure Deterministic Multi-Week Training Program Engine (STEP 7.10.1).
 *
 * Handles:
 * - Program enrollment, progress tracking, workout completion, and rescheduling.
 * - Interactive 7-day weekly calendar generation respecting planned rest days
 *   and existing recovery/pain restrictions.
 * - Daily workout previews with exercise order, sets, reps/hold duration,
 *   equipment, and camera view requirements.
 * - Strict validation ensuring only supported camera-tracked exercises and zero
 *   weight-loss / spot-reduction / calorie claims exist.
 */

import { toLocalCalendarDayKey } from '../analysis/workoutHistoryAnalytics.ts';
import {
  RecoveryReadinessLevel,
  type RecoveryAssessment,
} from '../recommendations/recommendationTypes.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import {
  INITIAL_WORKOUT_PROGRAMS,
  validateWorkoutProgram,
} from '../workouts/workoutPrograms.ts';
import {
  PROGRAM_ENROLLMENT_SCHEMA_VERSION,
  type DailyWorkoutPreview,
  type MultiWeekTrainingProgram,
  type ProgramDayDefinition,
  type ProgramEnrollment,
  type ProgramProgressSummary,
  type WeeklyCalendarDayCell,
} from './programTypes.ts';

const DAY_MS = 86_400_000;
const SHORT_DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const PROHIBITED_PROMISE_PATTERNS = [
  /burn\s+\d+\s*cal/i,
  /guaranteed\s+weight\s+loss/i,
  /lose\s+\d+\s*(lb|kg|pound)/i,
  /belly\s+fat/i,
  /spot\s+reduc/i,
];

function parseIsoToLocalNoonMs(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0).getTime();
}

export function addDaysToIso(dateIso: string, deltaDays: number): string {
  const baseMs = parseIsoToLocalNoonMs(dateIso);
  const d = new Date(baseMs + deltaDays * DAY_MS);
  return toLocalCalendarDayKey(d.getTime());
}

export function getScheduledDateForDay(
  enrollment: ProgramEnrollment,
  dayNumber: number,
): string {
  const override = enrollment.rescheduledDateOverrides[dayNumber];
  if (override && ISO_DATE_REGEX.test(override)) {
    return override;
  }
  return addDaysToIso(enrollment.startDateIso, dayNumber - 1);
}

export function enrollInProgram(params: {
  program: MultiWeekTrainingProgram;
  nowMs?: number;
  startDateIso?: string;
}): ProgramEnrollment {
  const nowMs = params.nowMs ?? Date.now();
  const startDateIso = params.startDateIso ?? toLocalCalendarDayKey(nowMs);
  return {
    schemaVersion: PROGRAM_ENROLLMENT_SCHEMA_VERSION,
    enrollmentId: `enr_${params.program.id}_${nowMs}`,
    programId: params.program.id,
    enrolledAtMs: nowMs,
    startDateIso,
    status: 'ACTIVE',
    completedDayNumbers: [],
    completedWorkoutIdsByDay: {},
    rescheduledDateOverrides: {},
    updatedAtMs: nowMs,
  };
}

export function computeProgramProgress(params: {
  program: MultiWeekTrainingProgram;
  enrollment: ProgramEnrollment;
}): ProgramProgressSummary {
  const { program, enrollment } = params;
  const completedSet = new Set(enrollment.completedDayNumbers);
  const workoutDays = program.days.filter((d) => d.dayType === 'WORKOUT');
  const restDays = program.days.filter((d) => d.dayType === 'REST');

  const completedWorkoutDays = workoutDays.filter((d) =>
    completedSet.has(d.dayNumber),
  ).length;

  const nextScheduledDay =
    workoutDays.find((d) => !completedSet.has(d.dayNumber)) ?? null;
  const nextScheduledDateIso = nextScheduledDay
    ? getScheduledDateForDay(enrollment, nextScheduledDay.dayNumber)
    : null;

  const completionPercent =
    workoutDays.length > 0
      ? Math.round((completedWorkoutDays / workoutDays.length) * 100)
      : 100;

  return {
    totalWorkoutDays: workoutDays.length,
    completedWorkoutDays,
    totalRestDays: restDays.length,
    completionPercent,
    nextScheduledDay,
    nextScheduledDateIso,
    isCompleted:
      workoutDays.length > 0 && completedWorkoutDays >= workoutDays.length,
  };
}

export function recordProgramDayCompletion(params: {
  program: MultiWeekTrainingProgram;
  enrollment: ProgramEnrollment;
  dayNumber: number;
  workoutId: string;
  nowMs?: number;
}): ProgramEnrollment {
  const { program, enrollment, dayNumber, workoutId } = params;
  const nowMs = params.nowMs ?? Date.now();
  const day = program.days.find((d) => d.dayNumber === dayNumber);
  if (!day || day.dayType !== 'WORKOUT') {
    return enrollment;
  }
  if (enrollment.completedDayNumbers.includes(dayNumber)) {
    return enrollment;
  }

  const nextCompleted = [...enrollment.completedDayNumbers, dayNumber].sort(
    (a, b) => a - b,
  );
  const nextMap = {
    ...enrollment.completedWorkoutIdsByDay,
    [dayNumber]: workoutId,
  };

  const totalWorkouts = program.days.filter(
    (d) => d.dayType === 'WORKOUT',
  ).length;
  const isNowCompleted = nextCompleted.length >= totalWorkouts;

  return {
    ...enrollment,
    completedDayNumbers: nextCompleted,
    completedWorkoutIdsByDay: nextMap,
    status: isNowCompleted ? 'COMPLETED' : enrollment.status,
    updatedAtMs: nowMs,
  };
}

export function rescheduleProgramDay(params: {
  program: MultiWeekTrainingProgram;
  enrollment: ProgramEnrollment;
  dayNumber: number;
  targetDateIso: string;
  nowMs?: number;
}): { ok: boolean; enrollment: ProgramEnrollment; error?: string } {
  const { program, enrollment, dayNumber, targetDateIso } = params;
  const nowMs = params.nowMs ?? Date.now();

  if (!ISO_DATE_REGEX.test(targetDateIso)) {
    return { ok: false, enrollment, error: 'Invalid target date format (expected YYYY-MM-DD).' };
  }
  const day = program.days.find((d) => d.dayNumber === dayNumber);
  if (!day) {
    return { ok: false, enrollment, error: 'Program day not found.' };
  }
  if (day.dayType === 'REST') {
    return { ok: false, enrollment, error: 'Planned rest days cannot be converted into workouts.' };
  }
  if (enrollment.completedDayNumbers.includes(dayNumber)) {
    return { ok: false, enrollment, error: 'Completed workouts cannot be rescheduled.' };
  }

  return {
    ok: true,
    enrollment: {
      ...enrollment,
      rescheduledDateOverrides: {
        ...enrollment.rescheduledDateOverrides,
        [dayNumber]: targetDateIso,
      },
      updatedAtMs: nowMs,
    },
  };
}

export function buildDailyWorkoutPreview(params: {
  program: MultiWeekTrainingProgram;
  dayNumber: number;
  dateIso: string;
}): DailyWorkoutPreview | null {
  const { program, dayNumber, dateIso } = params;
  const day = program.days.find((d) => d.dayNumber === dayNumber);
  if (!day || day.dayType !== 'WORKOUT' || !day.workoutProgramId) {
    return null;
  }
  const workoutProgram = INITIAL_WORKOUT_PROGRAMS.find(
    (w) => w.id === day.workoutProgramId,
  );
  if (!workoutProgram) {
    return null;
  }

  const viewSet = new Set<string>();
  for (const ex of workoutProgram.exercises) {
    for (const v of ex.preferredCameraViews) {
      viewSet.add(v);
    }
  }

  return {
    programId: program.id,
    programName: program.name,
    dayNumber: day.dayNumber,
    dateIso,
    title: day.title,
    workoutProgram,
    estimatedDurationMin: workoutProgram.estimatedDurationMin,
    equipment: workoutProgram.equipment,
    exercises: workoutProgram.exercises,
    cameraViewsSummary: Array.from(viewSet),
    isProvisional: true,
    mediaPlaceholderNote: program.mediaPlaceholderLabel,
  };
}

/**
 * Builds an interactive 7-day Monday–Sunday calendar strip around `referenceDateMs`.
 * Integrates enrolled program schedule, completed local history, planned rest days,
 * and existing recovery/pain restrictions (`REST_RECOMMENDED`).
 */
export function buildInteractiveWeeklyCalendar(params: {
  program: MultiWeekTrainingProgram | null;
  enrollment: ProgramEnrollment | null;
  history: readonly WorkoutHistoryEntry[];
  recovery?: RecoveryAssessment | null;
  referenceDateMs?: number;
}): WeeklyCalendarDayCell[] {
  const nowMs = params.referenceDateMs ?? Date.now();
  const todayIso = toLocalCalendarDayKey(nowMs);
  const refDate = new Date(parseIsoToLocalNoonMs(todayIso));
  const dow = refDate.getDay(); // 0=Sun..6=Sat
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const mondayIso = addDaysToIso(todayIso, mondayOffset);

  const completedDateSet = new Set<string>();
  for (const entry of params.history) {
    if (entry?.summary?.status === 'COMPLETED') {
      completedDateSet.add(toLocalCalendarDayKey(entry.summary.finishedAtMs));
    }
  }

  // Map scheduled ISO date -> ProgramDayDefinition for active enrollment
  const scheduledByDate = new Map<string, ProgramDayDefinition>();
  const completedDayNumbers = new Set(
    params.enrollment?.completedDayNumbers ?? [],
  );
  if (params.program && params.enrollment) {
    for (const day of params.program.days) {
      const iso = getScheduledDateForDay(params.enrollment, day.dayNumber);
      // Prefer an uncompleted workout day if two days collide on the same rescheduled date
      const existing = scheduledByDate.get(iso);
      if (
        !existing ||
        (day.dayType === 'WORKOUT' && !completedDayNumbers.has(day.dayNumber))
      ) {
        scheduledByDate.set(iso, day);
      }
    }
  }

  const recoveryRequiresRest =
    params.recovery?.level === RecoveryReadinessLevel.REST_RECOMMENDED;

  const cells: WeeklyCalendarDayCell[] = [];
  for (let i = 0; i < 7; i++) {
    const dateIso = addDaysToIso(mondayIso, i);
    const d = new Date(parseIsoToLocalNoonMs(dateIso));
    const isToday = dateIso === todayIso;
    const scheduledDay = scheduledByDate.get(dateIso) ?? null;

    const workoutProgram =
      scheduledDay?.workoutProgramId
        ? INITIAL_WORKOUT_PROGRAMS.find(
            (w) => w.id === scheduledDay.workoutProgramId,
          ) ?? null
        : null;

    const isCompleted =
      (scheduledDay !== null && completedDayNumbers.has(scheduledDay.dayNumber)) ||
      completedDateSet.has(dateIso);

    const isRecoveryRestricted =
      isToday && recoveryRequiresRest && scheduledDay?.dayType === 'WORKOUT';

    cells.push({
      dateIso,
      dayShortLabel: SHORT_DAY_LABELS[d.getDay()],
      dayOfMonth: d.getDate(),
      isToday,
      programDayNumber: scheduledDay?.dayNumber ?? null,
      dayType: scheduledDay ? scheduledDay.dayType : 'UNSCHEDULED',
      title: scheduledDay
        ? isRecoveryRestricted
          ? 'Recovery Rest Recommended'
          : scheduledDay.title
        : isCompleted
          ? 'Completed Workout'
          : 'Open Day',
      focusNote: scheduledDay
        ? isRecoveryRestricted
          ? params.recovery?.guidance?.[0] ??
            'Recent fatigue or pain feedback indicates a rest day today.'
          : scheduledDay.focusNote
        : 'No program session scheduled.',
      workoutProgram: isRecoveryRestricted ? null : workoutProgram,
      isCompleted,
      isRecoveryRestricted,
      restReason: isRecoveryRestricted
        ? params.recovery?.guidance?.[0] ??
          'Rest recommended based on recovery status.'
        : scheduledDay?.restGuidance ?? null,
    });
  }

  return cells;
}

export function validateMultiWeekProgram(program: MultiWeekTrainingProgram): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (program.durationDays !== 14 && program.durationDays !== 28) {
    errors.push(`Unsupported durationDays: ${program.durationDays}`);
  }
  if (program.days.length !== program.durationDays) {
    errors.push(
      `Expected ${program.durationDays} scheduled days, found ${program.days.length}.`,
    );
  }
  const restCount = program.days.filter((d) => d.dayType === 'REST').length;
  if (restCount < 2) {
    errors.push('Program must include planned rest days.');
  }
  const textToCheck = `${program.name} ${program.description}`;
  for (const pat of PROHIBITED_PROMISE_PATTERNS) {
    if (pat.test(textToCheck)) {
      errors.push(`Program copy contains prohibited weight-loss/calorie promise: ${pat}`);
    }
  }
  for (const day of program.days) {
    if (day.dayType === 'WORKOUT') {
      const wp = INITIAL_WORKOUT_PROGRAMS.find((w) => w.id === day.workoutProgramId);
      if (!wp) {
        errors.push(`Day ${day.dayNumber} references missing workout ${day.workoutProgramId}`);
      } else {
        const res = validateWorkoutProgram(wp);
        if (!res.valid) {
          errors.push(`Day ${day.dayNumber} invalid workout: ${res.errors.join('; ')}`);
        }
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export type ProgramJourneyDayStatus =
  | 'COMPLETED'
  | 'CURRENT'
  | 'UPCOMING'
  | 'REST'
  | 'MISSED'
  | 'RESCHEDULED';

export interface ProgramJourneyDayItem {
  readonly dayNumber: number;
  readonly weekNumber: number;
  readonly dayType: 'WORKOUT' | 'REST';
  readonly title: string;
  readonly focusNote: string;
  readonly scheduledDateIso: string | null;
  readonly status: ProgramJourneyDayStatus;
  readonly workoutProgramId: string | null;
}

export interface ProgramJourneyWeekGroup {
  readonly weekNumber: number;
  readonly label: string;
  readonly completedCount: number;
  readonly totalWorkoutCount: number;
  readonly days: readonly ProgramJourneyDayItem[];
}

/**
 * Groups a 14-day or 28-day program into weekly sections (Week 1..2 or 1..4)
 * with explicit day status: COMPLETED, CURRENT, UPCOMING, REST, MISSED, or RESCHEDULED.
 */
export function buildProgramJourneyWeeks(params: {
  program: MultiWeekTrainingProgram;
  enrollment: ProgramEnrollment | null;
  referenceDateMs?: number;
}): ProgramJourneyWeekGroup[] {
  const { program, enrollment } = params;
  const todayIso = toLocalCalendarDayKey(params.referenceDateMs ?? Date.now());
  const completedSet = new Set(enrollment?.completedDayNumbers ?? []);
  const isThisEnrolled = enrollment?.programId === program.id;

  const nextWorkoutDayNum = isThisEnrolled
    ? program.days.find(
        (d) => d.dayType === 'WORKOUT' && !completedSet.has(d.dayNumber),
      )?.dayNumber ?? null
    : program.days.find((d) => d.dayType === 'WORKOUT')?.dayNumber ?? null;

  const weekCount = Math.ceil(program.durationDays / 7);
  const groups: ProgramJourneyWeekGroup[] = [];

  for (let w = 1; w <= weekCount; w++) {
    const startIdx = (w - 1) * 7;
    const slice = program.days.slice(startIdx, startIdx + 7);
    let completedCount = 0;
    let totalWorkoutCount = 0;

    const items: ProgramJourneyDayItem[] = slice.map((day) => {
      const scheduledDateIso =
        isThisEnrolled && enrollment
          ? getScheduledDateForDay(enrollment, day.dayNumber)
          : null;
      const isRescheduled =
        isThisEnrolled &&
        Boolean(enrollment?.rescheduledDateOverrides[day.dayNumber]);

      if (day.dayType === 'WORKOUT') {
        totalWorkoutCount += 1;
      }

      let status: ProgramJourneyDayStatus;
      if (day.dayType === 'REST') {
        status = 'REST';
      } else if (isThisEnrolled && completedSet.has(day.dayNumber)) {
        status = 'COMPLETED';
        completedCount += 1;
      } else if (isRescheduled) {
        status = 'RESCHEDULED';
      } else if (day.dayNumber === nextWorkoutDayNum) {
        status = 'CURRENT';
      } else if (scheduledDateIso && scheduledDateIso < todayIso) {
        status = 'MISSED';
      } else {
        status = 'UPCOMING';
      }

      return {
        dayNumber: day.dayNumber,
        weekNumber: w,
        dayType: day.dayType,
        title: day.title,
        focusNote: day.focusNote,
        scheduledDateIso,
        status,
        workoutProgramId: day.workoutProgramId,
      };
    });

    groups.push({
      weekNumber: w,
      label: `Week ${w}`,
      completedCount,
      totalWorkoutCount,
      days: items,
    });
  }

  return groups;
}
