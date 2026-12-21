/**
 * Weekly Training Plan Adherence Analytics (STEP 7.5, Section 8).
 *
 * Integrates with STEP 7.4 `WeeklyTrainingPlan`.
 * - Excludes future upcoming sessions and planned rest days from the elapsed
 *   adherence denominator.
 * - Counts manually substituted completed workouts toward adherence (tracked
 *   transparently in `substitutedCompletedSessions`).
 * - Returns `adherencePercent: null` with an explicit `insufficientDataReason`
 *   when no historical plan exists — never fabricates retroactive adherence.
 */

import {
  PlanDayStatus,
  type WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes.ts';
import type { PlanAdherenceSummary } from './analyticsTypes.ts';

export const SUBSTITUTION_ADHERENCE_POLICY =
  'Manually substituted workouts completed on a planned training day count as completed planned sessions.';

export function computePlanAdherence(
  plan: WeeklyTrainingPlan | null,
): PlanAdherenceSummary {
  if (!plan || !Array.isArray(plan.days) || plan.days.length !== 7) {
    return {
      hasHistoricalPlan: false,
      weekStartIso: null,
      plannedElapsedSessions: 0,
      completedPlannedSessions: 0,
      substitutedCompletedSessions: 0,
      missedSessions: 0,
      upcomingSessions: 0,
      restDays: 0,
      adherencePercent: null,
      substitutionPolicyNote: SUBSTITUTION_ADHERENCE_POLICY,
      insufficientDataReason:
        'No active or historical weekly training plan is available for adherence calculation.',
    };
  }

  let completedPlannedSessions = 0;
  let substitutedCompletedSessions = 0;
  let missedSessions = 0;
  let upcomingSessions = 0;
  let restDays = 0;

  for (const slot of plan.days) {
    if (slot.isRestDay) {
      restDays += 1;
      continue;
    }
    if (slot.status === PlanDayStatus.COMPLETED) {
      completedPlannedSessions += 1;
      if (slot.isManualSubstitution) {
        substitutedCompletedSessions += 1;
      }
    } else if (slot.status === PlanDayStatus.MISSED) {
      missedSessions += 1;
    } else {
      upcomingSessions += 1;
    }
  }

  // Exclude future upcoming sessions and rest days from elapsed adherence denominator
  const plannedElapsedSessions = completedPlannedSessions + missedSessions;
  const adherencePercent =
    plannedElapsedSessions > 0
      ? Math.round((completedPlannedSessions / plannedElapsedSessions) * 100)
      : null;

  return {
    hasHistoricalPlan: true,
    weekStartIso: plan.weekStartIso,
    plannedElapsedSessions,
    completedPlannedSessions,
    substitutedCompletedSessions,
    missedSessions,
    upcomingSessions,
    restDays,
    adherencePercent,
    substitutionPolicyNote: SUBSTITUTION_ADHERENCE_POLICY,
    insufficientDataReason:
      plannedElapsedSessions === 0
        ? 'No planned training sessions have elapsed yet this week.'
        : null,
  };
}
