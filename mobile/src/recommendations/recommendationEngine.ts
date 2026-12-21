/**
 * Top-Level Pure Recommendation Engine Orchestrator (STEP 7.4).
 *
 * Combines:
 * 1. Conservative recovery-readiness heuristic (`assessRecoveryReadiness`)
 * 2. Hard-filtered deterministic workout ranking (`rankCompatibleWorkouts`)
 * 3. Form-aware & progressive overload suggestions (`analyzeFormAndProgressions`)
 * 4. Weekly 7-day training plan (`buildWeeklyTrainingPlan`)
 *
 * 100% pure, deterministic, offline, and free of UI or storage side effects.
 */

import {
  DEFAULT_USER_PREFERENCES,
  UserEquipmentOption,
} from '../types/profile.ts';
import type { ExerciseRegistry } from '../exercises/registry.ts';
import { assessRecoveryReadiness } from './recoveryAssessment.ts';
import { rankCompatibleWorkouts } from './workoutRanking.ts';
import { analyzeFormAndProgressions } from './progressiveOverload.ts';
import {
  buildWeeklyTrainingPlan,
  getIsoDayIndex,
} from './trainingPlanGenerator.ts';
import {
  PlanDayStatus,
  RecoveryReadinessLevel,
  type RecommendationInput,
  type RecommendationResult,
} from './recommendationTypes.ts';

export function generateRecommendations(
  input: RecommendationInput,
  options: { registry?: ExerciseRegistry; forceRegeneratePlan?: boolean } = {},
): RecommendationResult {
  const {
    profile,
    history,
    programs,
    feedbackHistory,
    preferences,
    dismissedProgramIds,
    acceptedProgressionIds,
    existingPlan,
    nowMs,
  } = input;

  // 1. Recovery readiness estimate (non-medical)
  const recovery = assessRecoveryReadiness(history, feedbackHistory, nowMs);

  // 2. Hard-constrained deterministic ranking
  const ranking = rankCompatibleWorkouts({
    programs,
    preferences: profile?.preferences ?? null,
    history,
    recovery,
    feedbackHistory,
    dismissedProgramIds,
    intensityPreference: preferences.intensityPreference,
    registry: options.registry,
  });

  // 3. Form-aware signals & conservative progressive overload suggestions
  const { formSignals, progressions } = analyzeFormAndProgressions({
    history,
    feedbackHistory,
    recovery,
    acceptedProgressionIds,
  });

  // 4. Weekly 7-day plan
  const effectiveEquipment =
    profile?.preferences.availableEquipment ??
    DEFAULT_USER_PREFERENCES.availableEquipment;

  const weeklyPlan = buildWeeklyTrainingPlan({
    rankedWorkouts: ranking.ranked,
    preferences: {
      ...preferences,
      preferredTrainingDays:
        preferences.preferredTrainingDays.length > 0
          ? preferences.preferredTrainingDays
          : (profile?.preferences.preferredTrainingDays ?? []),
    },
    availableEquipment: effectiveEquipment as UserEquipmentOption,
    history,
    existingPlan,
    nowMs,
    forceRegenerate: options.forceRegeneratePlan,
  });

  // 5. Today's recommendation & rest-day messaging
  const todayIdx = getIsoDayIndex(nowMs);
  const todaySlot = weeklyPlan.days[todayIdx] ?? null;
  const isScheduledRestDay = todaySlot ? todaySlot.isRestDay : false;
  const isRestDayToday =
    isScheduledRestDay ||
    recovery.level === RecoveryReadinessLevel.REST_RECOMMENDED;

  let restDayMessage: string | null = null;
  if (recovery.painReported) {
    restDayMessage =
      'Rest day recommended: you recently reported pain. Do not train through pain; rest and seek qualified medical advice if pain persists.';
  } else if (recovery.level === RecoveryReadinessLevel.REST_RECOMMENDED) {
    restDayMessage =
      'Rest day recommended based on your recent training density and self-reported recovery feedback.';
  } else if (isScheduledRestDay) {
    restDayMessage =
      todaySlot?.status === PlanDayStatus.COMPLETED
        ? 'Scheduled rest day (you already completed a bonus workout today).'
        : 'Scheduled rest day in your weekly plan. Light mobility or rest helps sustain consistency.';
  }

  // Pick today's recommendation: match today's planned program if scheduled, else top ranked
  const plannedTodayRec =
    todaySlot && !todaySlot.isRestDay && todaySlot.programId
      ? ranking.ranked.find((r) => r.program.id === todaySlot.programId) ?? null
      : null;

  const todayRecommendation =
    plannedTodayRec ?? (ranking.ranked.length > 0 ? ranking.ranked[0] : null);

  const alternatives = ranking.ranked.filter(
    (r) => !todayRecommendation || r.program.id !== todayRecommendation.program.id,
  );

  return {
    generatedAtMs: nowMs,
    todayRecommendation,
    rankedWorkouts: ranking.ranked,
    alternatives,
    isRestDayToday,
    restDayMessage,
    weeklyPlan,
    recovery,
    progressions,
    formSignals,
    usedFallback: ranking.usedFallback,
    fallbackReason: ranking.fallbackReason,
  };
}
