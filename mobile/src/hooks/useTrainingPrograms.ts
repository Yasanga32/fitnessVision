/**
 * React Hook for Goal-Based Multi-Week Training Programs (STEP 7.10.1).
 *
 * Persists enrollment & progress per account, builds the interactive weekly
 * calendar, respects recovery restrictions, and automatically marks the
 * active program's matching day completed when a workout finishes.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecoveryAssessment } from '../recommendations/recommendationTypes';
import type { WorkoutHistoryEntry } from '../types/workout';
import {
  GOAL_BASED_TRAINING_PROGRAMS,
  getGoalBasedProgramById,
} from '../programs/goalBasedPrograms';
import {
  buildDailyWorkoutPreview,
  buildInteractiveWeeklyCalendar,
  computeProgramProgress,
  enrollInProgram,
  recordProgramDayCompletion,
  rescheduleProgramDay,
} from '../programs/programEngine';
import { ProgramRepository } from '../programs/programRepository';
import type {
  DailyWorkoutPreview,
  MultiWeekTrainingProgram,
  ProgramEnrollment,
  ProgramProgressSummary,
  WeeklyCalendarDayCell,
} from '../programs/programTypes';

export interface UseTrainingProgramsParams {
  accountId?: string | null;
  history: readonly WorkoutHistoryEntry[];
  recovery?: RecoveryAssessment | null;
}

export interface UseTrainingProgramsResult {
  programs: readonly MultiWeekTrainingProgram[];
  activeEnrollment: ProgramEnrollment | null;
  activeProgram: MultiWeekTrainingProgram | null;
  progress: ProgramProgressSummary | null;
  weeklyCalendar: readonly WeeklyCalendarDayCell[];
  isLoading: boolean;
  enroll: (programId: string) => Promise<void>;
  unenroll: () => Promise<void>;
  rescheduleDay: (
    dayNumber: number,
    targetDateIso: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  getDailyPreview: (
    programId: string,
    dayNumber: number,
    dateIso: string,
  ) => DailyWorkoutPreview | null;
}

export function useTrainingPrograms(
  params: UseTrainingProgramsParams,
): UseTrainingProgramsResult {
  const { accountId = null, history, recovery = null } = params;

  const repoRef = useRef<ProgramRepository | null>(null);
  if (!repoRef.current) {
    repoRef.current = new ProgramRepository({ accountId });
  }

  const [activeEnrollment, setActiveEnrollment] =
    useState<ProgramEnrollment | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const generationRef = useRef(0);

  // Hydrate account-scoped enrollment when active account changes
  useEffect(() => {
    const gen = ++generationRef.current;
    repoRef.current!.setAccountId(accountId);
    setActiveEnrollment(null);
    setIsLoading(true);
    void repoRef.current!.loadState().then((res) => {
      if (generationRef.current !== gen) return;
      setActiveEnrollment(res.envelope.activeEnrollment);
      setIsLoading(false);
    });
  }, [accountId]);

  const activeProgram = useMemo(
    () =>
      activeEnrollment
        ? getGoalBasedProgramById(activeEnrollment.programId)
        : null,
    [activeEnrollment],
  );

  const progress = useMemo(
    () =>
      activeProgram && activeEnrollment
        ? computeProgramProgress({
            program: activeProgram,
            enrollment: activeEnrollment,
          })
        : null,
    [activeProgram, activeEnrollment],
  );

  // Automatically record completion when the newest completed workout matches
  // the next scheduled workout in the active enrolled program.
  const lastProcessedWorkoutIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newest = history[0];
    if (
      !newest ||
      newest.summary.status !== 'COMPLETED' ||
      !activeProgram ||
      !activeEnrollment ||
      activeEnrollment.status !== 'ACTIVE' ||
      !progress?.nextScheduledDay
    ) {
      return;
    }
    if (lastProcessedWorkoutIdRef.current === newest.id) return;
    const alreadyRecorded = Object.values(
      activeEnrollment.completedWorkoutIdsByDay,
    ).includes(newest.id);
    if (alreadyRecorded) {
      lastProcessedWorkoutIdRef.current = newest.id;
      return;
    }

    if (
      newest.summary.programId &&
      newest.summary.programId === progress.nextScheduledDay.workoutProgramId
    ) {
      lastProcessedWorkoutIdRef.current = newest.id;
      const updated = recordProgramDayCompletion({
        program: activeProgram,
        enrollment: activeEnrollment,
        dayNumber: progress.nextScheduledDay.dayNumber,
        workoutId: newest.id,
      });
      setActiveEnrollment(updated);
      void repoRef.current!.saveActiveEnrollment(updated);
    }
  }, [history, activeProgram, activeEnrollment, progress]);

  const weeklyCalendar = useMemo(
    () =>
      buildInteractiveWeeklyCalendar({
        program: activeProgram,
        enrollment: activeEnrollment,
        history,
        recovery,
      }),
    [activeProgram, activeEnrollment, history, recovery],
  );

  const enroll = useCallback(async (programId: string) => {
    const prog = getGoalBasedProgramById(programId);
    if (!prog) return;
    const enrollment = enrollInProgram({ program: prog });
    setActiveEnrollment(enrollment);
    await repoRef.current!.saveActiveEnrollment(enrollment);
  }, []);

  const unenroll = useCallback(async () => {
    setActiveEnrollment(null);
    await repoRef.current!.saveActiveEnrollment(null);
  }, []);

  const rescheduleDay = useCallback(
    async (dayNumber: number, targetDateIso: string) => {
      if (!activeProgram || !activeEnrollment) {
        return { ok: false, error: 'No active enrolled program.' };
      }
      const res = rescheduleProgramDay({
        program: activeProgram,
        enrollment: activeEnrollment,
        dayNumber,
        targetDateIso,
      });
      if (res.ok) {
        setActiveEnrollment(res.enrollment);
        await repoRef.current!.saveActiveEnrollment(res.enrollment);
      }
      return { ok: res.ok, error: res.error };
    },
    [activeProgram, activeEnrollment],
  );

  const getDailyPreview = useCallback(
    (programId: string, dayNumber: number, dateIso: string) => {
      const prog = getGoalBasedProgramById(programId);
      if (!prog) return null;
      return buildDailyWorkoutPreview({ program: prog, dayNumber, dateIso });
    },
    [],
  );

  return {
    programs: GOAL_BASED_TRAINING_PROGRAMS,
    activeEnrollment,
    activeProgram,
    progress,
    weeklyCalendar,
    isLoading,
    enroll,
    unenroll,
    rescheduleDay,
    getDailyPreview,
  };
}
