/**
 * Daily Briefing, Post-Workout Coaching, Weekly Coaching Report & Live Exercise
 * Cue Controller (STEP 7.6, Sections 7, 8, 9 & 10).
 *
 * Pure deterministic helpers + lightweight rate-limited live cue controller
 * (priority, cooldown, debounce, duplicate suppression, and expiration).
 */

import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type { PersonalRecord } from '../analytics/analyticsTypes.ts';
import { getIsoDayIndex } from '../recommendations/trainingPlanGenerator.ts';
import { validateCoachActions } from './coachActionResolver.ts';
import {
  CoachActionType,
  LiveCuePriority,
  type CoachAction,
  type CoachContext,
  type DailyCoachingBrief,
  type LiveCoachingCue,
  type PostWorkoutCoachingSummary,
  type WeeklyCoachingReport,
} from './coachTypes.ts';

// ---------------------------------------------------------------------------
// 1. Daily Coaching Briefing (Section 8)
// ---------------------------------------------------------------------------

export function buildDailyCoachingBrief(
  context: CoachContext,
  recentMilestoneLabel?: string | null,
): DailyCoachingBrief {
  const { recommendation, analytics, builtAtMs } = context;
  const todayRec = recommendation.todayRecommendation;
  const recovery = recommendation.recovery;
  const latestPr = analytics.personalRecords[0] ?? null;
  const recentPrText =
    latestPr && builtAtMs - latestPr.achievedAtMs <= 7 * 86_400_000
      ? `Recent PR: ${latestPr.displayName} (${latestPr.value} ${latestPr.unit})`
      : (!recovery.painReported && recentMilestoneLabel ? recentMilestoneLabel : null);

  const recoveryNote =
    recovery.level === 'UNKNOWN'
      ? 'Recovery status unknown (no recent workouts or self-reported feedback yet).'
      : recovery.guidance[0] ?? recovery.disclaimer;

  if (recommendation.isRestDayToday) {
    const nextAction: CoachAction = {
      id: 'brief_open_plan',
      type: CoachActionType.OPEN_WEEKLY_PLAN,
      label: 'Review Weekly Plan',
    };
    return {
      generatedAtMs: builtAtMs,
      title: recovery.painReported ? 'Rest & Recovery Priority' : 'Planned Rest Day',
      summary:
        recommendation.restDayMessage ??
        'Today is a rest day in your weekly plan.',
      isRestDay: true,
      recommendedProgramId: null,
      recommendedProgramName: null,
      suggestedIntensity: 'REST',
      reasons: [recoveryNote],
      recoveryNote,
      recentAchievement: recentPrText,
      nextAction,
    };
  }

  const candidateActions: CoachAction[] = todayRec
    ? [
        {
          id: `brief_start_${todayRec.program.id}`,
          type: CoachActionType.OPEN_RECOMMENDED_WORKOUT,
          label: `Start ${todayRec.program.name}`,
          programId: todayRec.program.id,
        },
      ]
    : [];
  const validated = validateCoachActions(candidateActions, context);

  return {
    generatedAtMs: builtAtMs,
    title: todayRec
      ? `Today: ${todayRec.program.name}`
      : 'Ready for Your Next Workout',
    summary: todayRec
      ? `Recommended at ${todayRec.suggestedIntensity.toLowerCase()} intensity (~${todayRec.program.estimatedDurationMin} min).`
      : 'Choose a compatible workout from the Workouts tab to get started.',
    isRestDay: false,
    recommendedProgramId: todayRec?.program.id ?? null,
    recommendedProgramName: todayRec?.program.name ?? null,
    suggestedIntensity: todayRec?.suggestedIntensity ?? 'MODERATE',
    reasons: todayRec ? todayRec.reasons.slice(0, 2).map((r) => `${r.label}: ${r.detail}`) : [],
    recoveryNote,
    recentAchievement: recentPrText,
    nextAction: validated[0] ?? null,
  };
}

// ---------------------------------------------------------------------------
// 2. Post-Workout Coaching Summary (Section 9)
// ---------------------------------------------------------------------------

export function buildPostWorkoutCoachingSummary(params: {
  completedEntry: WorkoutHistoryEntry;
  allCompletedHistory: readonly WorkoutHistoryEntry[];
  personalRecords: readonly PersonalRecord[];
}): PostWorkoutCoachingSummary | null {
  const { completedEntry, allCompletedHistory, personalRecords } = params;
  const s = completedEntry?.summary;
  if (!s || s.status !== 'COMPLETED') {
    // Never generate completed-workout reports for unfinished/cancelled sessions
    return null;
  }

  const isFirstWorkout = allCompletedHistory.length <= 1;
  const newPersonalRecords = personalRecords
    .filter((pr) => pr.workoutId === completedEntry.id)
    .map((pr) => `${pr.displayName}: ${pr.value} ${pr.unit}`);

  // Comparable previous session with the same programId
  const previousSameProgram = allCompletedHistory.find(
    (e) =>
      e.id !== completedEntry.id &&
      s.programId &&
      e.summary.programId === s.programId &&
      e.summary.finishedAtMs < s.finishedAtMs,
  );

  let comparisonNote: string | null = null;
  if (previousSameProgram) {
    const repDiff = s.totalReps - previousSameProgram.summary.totalReps;
    if (repDiff > 0) {
      comparisonNote = `Recorded ${repDiff} more AI-tracked rep(s) than your previous ${s.programName ?? s.name} session.`;
    } else if (repDiff === 0) {
      comparisonNote = `Matched your previous ${s.programName ?? s.name} tracked repetition total (${s.totalReps}).`;
    } else {
      comparisonNote = `Completed ${s.totalReps} AI-tracked reps compared with ${previousSameProgram.summary.totalReps} last time.`;
    }
  } else if (isFirstWorkout) {
    comparisonNote =
      'Great start — this first completed workout establishes your personal local baseline.';
  }

  const availValues = s.exercises
    .map((ex) => ex.performanceSummary?.overallMeasurementAvailabilityRatio)
    .filter((v): v is number => typeof v === 'number');
  const avgAvail =
    availValues.length > 0
      ? availValues.reduce((a, b) => a + b, 0) / availValues.length
      : null;

  const trackingQualityNote =
    avgAvail === null
      ? 'Camera measurement availability was not recorded for this session.'
      : avgAvail < 0.7
        ? `Camera landmark availability averaged ${Math.round(avgAvail * 100)}% — try brighter lighting or wider framing next session.`
        : `Camera landmark availability averaged ${Math.round(avgAvail * 100)}% across tracked exercises.`;

  const manualNote =
    (s.totalManualReps ?? 0) > 0 || (s.totalManualHoldDurationSec ?? 0) > 0
      ? ' Manually recorded sets are tracked separately from camera-verified sets.'
      : '';

  return {
    workoutId: completedEntry.id,
    workoutName: s.programName ?? s.name,
    completedExercisesCount: s.exercises.filter(
      (ex) => !ex.skipped && ex.completedSetsCount > 0,
    ).length,
    completedSetsCount: s.totalCompletedSets,
    trackedReps: s.totalReps,
    manualReps: s.totalManualReps ?? 0,
    trackedHoldSec: Math.round((s.totalHoldDurationSec ?? 0) * 10) / 10,
    manualHoldSec: Math.round((s.totalManualHoldDurationSec ?? 0) * 10) / 10,
    durationMs: s.totalElapsedMs,
    isFirstWorkout,
    newPersonalRecords,
    comparisonNote,
    trackingQualityNote: `${trackingQualityNote}${manualNote}`,
    nextStepNote:
      'Log optional difficulty feedback on Home so future recommendations adapt conservatively.',
  };
}

// ---------------------------------------------------------------------------
// 3. Weekly Coaching Report (Section 10)
// ---------------------------------------------------------------------------

export function buildWeeklyCoachingReport(
  context: CoachContext,
): WeeklyCoachingReport {
  const { recommendation, analytics, builtAtMs } = context;
  const plan = recommendation.weeklyPlan;
  const adh = analytics.planAdherence;
  const c = analytics.consistency;
  const dayIdx = getIsoDayIndex(builtAtMs); // 0=Mon..6=Sun
  const isPartialWeek = dayIdx < 6;

  const weekPrCount = analytics.personalRecords.filter(
    (pr) => builtAtMs - pr.achievedAtMs <= 7 * 86_400_000,
  ).length;

  const adherenceNote =
    adh.adherencePercent !== null
      ? `${adh.adherencePercent}% elapsed plan adherence (${adh.completedPlannedSessions}/${adh.plannedElapsedSessions} elapsed; ${adh.restDays} rest day(s) excluded).`
      : (adh.insufficientDataReason ??
        'No historical plan adherence data available.');

  const tq = analytics.trackingQuality;
  const trackingQualityNote =
    tq.averageAvailabilityRatio !== null
      ? `Average 2D landmark availability: ${Math.round(tq.averageAvailabilityRatio * 100)}%.`
      : 'No 2D landmark availability summaries recorded yet.';

  const nextWeekFocus =
    recommendation.recovery.painReported
      ? 'Prioritize rest and recovery; do not train through pain.'
      : c.currentWeekGoalMet
        ? 'Weekly goal met — keep your steady schedule and planned rest days next week.'
        : `Aim for ${plan.daysPerWeek} consistent workout day(s) spaced with planned rest days.`;

  return {
    generatedAtMs: builtAtMs,
    weekStartIso: plan.weekStartIso,
    isPartialWeek,
    completedWorkouts: c.currentWeekWorkouts,
    activeDays: analytics.summary.activeTrainingDays,
    totalDurationMs: analytics.summary.totalTrainingDurationMs,
    totalReps: analytics.summary.totalRepetitions,
    totalHoldSec: analytics.summary.totalTimedHoldSec,
    personalRecordsCount: weekPrCount,
    adherencePercent: adh.adherencePercent,
    adherenceNote,
    trackingQualityNote,
    nextWeekFocus,
  };
}

// ---------------------------------------------------------------------------
// 4. Rate-Limited Live Exercise Coaching Cue Controller (Section 7)
// ---------------------------------------------------------------------------

export interface LiveCueInput {
  nowMs: number;
  enabled: boolean;
  isTracking: boolean;
  isStale: boolean;
  reliabilityLevel: string;
  isResting: boolean;
  repJustCompleted: boolean;
  setJustCompleted?: boolean;
}

export class LiveExerciseCoachController {
  private readonly cooldownMs: number;
  private readonly cueTtlMs: number;
  private activeCue: LiveCoachingCue | null = null;
  private lastEmittedAtMs = -Infinity;
  private lastCode: string | null = null;

  constructor(options: { cooldownMs?: number; cueTtlMs?: number } = {}) {
    this.cooldownMs = options.cooldownMs ?? 5_000;
    this.cueTtlMs = options.cueTtlMs ?? 3_500;
  }

  public reset(): void {
    this.activeCue = null;
    this.lastEmittedAtMs = -Infinity;
    this.lastCode = null;
  }

  public evaluate(input: LiveCueInput): LiveCoachingCue | null {
    if (!input.enabled) {
      this.activeCue = null;
      return null;
    }

    // Expire stale active cue
    if (this.activeCue && input.nowMs >= this.activeCue.expiresAtMs) {
      this.activeCue = null;
    }

    // Determine candidate cue strictly from existing reliable tracking signals
    let candidate: { code: string; text: string; priority: LiveCuePriority } | null =
      null;

    if (!input.isTracking || input.isStale) {
      candidate = {
        code: 'TRACKING_UNAVAILABLE',
        text: 'Tracking paused — step clearly into the camera frame.',
        priority: LiveCuePriority.HIGH,
      };
    } else if (
      input.reliabilityLevel === 'UNRELIABLE' ||
      input.reliabilityLevel === 'LOW'
    ) {
      candidate = {
        code: 'LOW_VISIBILITY',
        text: 'Landmark visibility is low — adjust lighting or framing.',
        priority: LiveCuePriority.HIGH,
      };
    } else if (input.setJustCompleted) {
      candidate = {
        code: 'SET_COMPLETED',
        text: 'Set completed — take your scheduled rest.',
        priority: LiveCuePriority.MEDIUM,
      };
    } else if (input.isResting) {
      candidate = {
        code: 'REST_PERIOD',
        text: 'Rest interval active — shake out and prepare for the next set.',
        priority: LiveCuePriority.LOW,
      };
    } else if (input.repJustCompleted) {
      candidate = {
        code: 'CONTROLLED_REP',
        text: 'Nice controlled cycle — maintain steady tempo.',
        priority: LiveCuePriority.LOW,
      };
    }

    if (!candidate) {
      return this.activeCue;
    }

    // Suppress duplicate code within cooldown unless higher priority preempts
    const withinCooldown = input.nowMs - this.lastEmittedAtMs < this.cooldownMs;
    const isDuplicate = candidate.code === this.lastCode;
    const canPreempt =
      this.activeCue !== null && candidate.priority > this.activeCue.priority;

    if (withinCooldown && !canPreempt) {
      return this.activeCue;
    }
    if (isDuplicate && withinCooldown) {
      return this.activeCue;
    }

    const nextCue: LiveCoachingCue = {
      id: `cue_${candidate.code}_${input.nowMs}`,
      code: candidate.code,
      text: candidate.text,
      priority: candidate.priority,
      createdAtMs: input.nowMs,
      expiresAtMs: input.nowMs + this.cueTtlMs,
    };

    this.activeCue = nextCue;
    this.lastEmittedAtMs = input.nowMs;
    this.lastCode = candidate.code;
    return nextCue;
  }
}
