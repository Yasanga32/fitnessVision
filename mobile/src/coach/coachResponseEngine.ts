/**
 * Deterministic Local Rule-Based Coach Provider (STEP 7.6, Section 5).
 *
 * Implements `ICoachProvider` 100% offline using verified local context from
 * STEP 7.4 recommendations and STEP 7.5 analytics.
 * - Never claims to be a generative LLM or medical professional.
 * - Never fabricates workouts, PRs, calories, weight loss, or strength gains.
 * - Applies centralized `applyCoachSafetyPolicy` and `validateCoachActions`
 *   before returning any response.
 */

import { defaultExerciseRegistry } from '../exercises/registry.ts';
import {
  CoachActionType,
  CoachConfidence,
  CoachIntent,
  CoachSafetyStatus,
  type CoachAction,
  type CoachContext,
  type CoachEvidence,
  type CoachResponse,
  type ICoachProvider,
} from './coachTypes.ts';
import {
  resolveCoachIntent,
  SUGGESTED_COACH_QUESTIONS,
} from './coachIntentResolver.ts';
import { applyCoachSafetyPolicy } from './coachSafetyPolicy.ts';
import { validateCoachActions } from './coachActionResolver.ts';

export class LocalRuleBasedCoachProvider implements ICoachProvider {
  public readonly providerName = 'fitnessVision Local Rule-Based Coach';
  public readonly providerKind = 'LOCAL_RULE_BASED' as const;
  public readonly isOffline = true;

  public async respond(
    query: string,
    context: CoachContext,
  ): Promise<CoachResponse> {
    const nowMs = context.builtAtMs;
    const { intent, exerciseId } = resolveCoachIntent(query);

    const { recommendation, analytics, profile } = context;
    const todayRec = recommendation.todayRecommendation;
    const recovery = recommendation.recovery;
    const summary = analytics.summary;

    let headline = 'Offline Fitness Coach';
    let message = '';
    const observations: string[] = [];
    const evidence: CoachEvidence[] = [];
    const limitations: string[] = [
      'Responses are generated offline by deterministic rules using your local workout log (not a generative LLM or medical advice).',
    ];
    let actions: CoachAction[] = [];
    let suggestedFollowUps: string[] = [
      'What should I train today?',
      'Am I making progress?',
      'Show my training plan',
    ];
    let confidence: CoachConfidence =
      summary.completedWorkouts > 0
        ? CoachConfidence.HIGH
        : profile
          ? CoachConfidence.MODERATE
          : CoachConfidence.INSUFFICIENT_DATA;

    switch (intent) {
      case CoachIntent.TRAIN_TODAY: {
        if (recommendation.isRestDayToday && recommendation.restDayMessage) {
          headline = 'Rest Day Recommended Today';
          message = recommendation.restDayMessage;
          observations.push(
            `Recovery estimate: ${recovery.level.replace(/_/g, ' ')}.`,
          );
          evidence.push({
            source: 'recoveryAssessment',
            label: 'Recent 7-day workouts',
            value: String(recovery.recentWorkoutsLast7Days),
            unit: 'workouts',
            timestampMs: nowMs,
          });
          actions.push({
            id: 'act_open_plan',
            type: CoachActionType.OPEN_WEEKLY_PLAN,
            label: 'View Weekly Plan',
          });
        } else if (todayRec) {
          headline = `Today's Recommendation: ${todayRec.program.name}`;
          message = `Suggested ${todayRec.suggestedIntensity.toLowerCase()} intensity (~${todayRec.program.estimatedDurationMin} min, ${todayRec.program.equipment.toLowerCase()}).`;
          for (const r of todayRec.reasons.slice(0, 3)) {
            observations.push(`${r.label}: ${r.detail}`);
          }
          evidence.push({
            source: 'recommendationEngine',
            label: 'Ranking score',
            value: `${todayRec.score}/100`,
            timestampMs: recommendation.generatedAtMs,
          });
          actions.push(
            {
              id: `act_start_${todayRec.program.id}`,
              type: CoachActionType.OPEN_RECOMMENDED_WORKOUT,
              label: `Start ${todayRec.program.name}`,
              programId: todayRec.program.id,
            },
            {
              id: 'act_alt',
              type: CoachActionType.REQUEST_ALTERNATIVE_WORKOUT,
              label: 'See Alternative',
            },
          );
        } else {
          headline = 'No Compatible Workout Found';
          message =
            recommendation.fallbackReason ??
            'Update your equipment preferences to view compatible home templates.';
          confidence = CoachConfidence.INSUFFICIENT_DATA;
        }
        suggestedFollowUps = [
          'Why was this workout recommended?',
          'Should I rest today?',
          'Show my training plan',
        ];
        break;
      }

      case CoachIntent.WHY_RECOMMENDED: {
        if (todayRec) {
          headline = `Why ${todayRec.program.name} Was Selected`;
          message = `${todayRec.program.name} scored ${todayRec.score}/100 among equipment-compatible templates.`;
          for (const r of todayRec.reasons) {
            observations.push(`${r.label}: ${r.detail}`);
          }
          evidence.push({
            source: 'workoutRanking',
            label: 'Goal + Experience + Duration fit',
            value: `${todayRec.scoreBreakdown.goalScore + todayRec.scoreBreakdown.experienceScore + todayRec.scoreBreakdown.durationScore}/70`,
          });
          actions.push({
            id: `act_open_${todayRec.program.id}`,
            type: CoachActionType.OPEN_RECOMMENDED_WORKOUT,
            label: `Start ${todayRec.program.name}`,
            programId: todayRec.program.id,
          });
        } else {
          headline = 'No Active Recommendation';
          message = 'No compatible workout is currently selected.';
          confidence = CoachConfidence.INSUFFICIENT_DATA;
        }
        break;
      }

      case CoachIntent.PROGRESS_CHECK: {
        if (summary.completedWorkouts < 2) {
          headline = 'Not Enough History Yet';
          message = `You have ${summary.completedWorkouts} completed workout(s) in the selected range. Complete at least 2 workouts so we can compare comparable trends.`;
          confidence = CoachConfidence.INSUFFICIENT_DATA;
        } else {
          headline = `Progress Overview (${summary.dateRange.label})`;
          message = `You completed ${summary.completedWorkouts} workout(s), ${summary.totalCompletedSets} sets, ${summary.totalRepetitions} AI-tracked reps, and ${summary.totalTimedHoldSec}s of timed holds across ${summary.activeTrainingDays} active day(s).`;
          for (const ins of analytics.insights.slice(0, 3)) {
            observations.push(`${ins.title}: ${ins.detail}`);
          }
          evidence.push(
            {
              source: 'progressAnalytics',
              label: 'Completed workouts',
              value: String(summary.completedWorkouts),
              unit: 'workouts',
            },
            {
              source: 'progressAnalytics',
              label: 'Weekly frequency',
              value: String(summary.weeklyTrainingFrequency),
              unit: 'workouts/wk',
            },
          );
        }
        actions.push({
          id: 'act_progress',
          type: CoachActionType.OPEN_PROGRESS,
          label: 'Open Progress Analytics',
        });
        break;
      }

      case CoachIntent.PERSONAL_RECORDS: {
        const prs = analytics.personalRecords;
        if (prs.length === 0) {
          headline = 'No Verified Personal Records Yet';
          message =
            'Complete reliably tracked sets (≥70% landmark availability) to record verified personal records.';
          confidence = CoachConfidence.INSUFFICIENT_DATA;
        } else {
          headline = `Your Personal Records (${prs.length})`;
          message = `Top verified record: ${prs[0].displayName} — ${prs[0].value} ${prs[0].unit} (${prs[0].recordType.replace(/_/g, ' ').toLowerCase()}).`;
          for (const pr of prs.slice(0, 4)) {
            observations.push(
              `${pr.displayName}: ${pr.value} ${pr.unit} (${pr.recordType.replace(/_/g, ' ').toLowerCase()})`,
            );
            evidence.push({
              source: 'personalRecords',
              label: `${pr.displayName} ${pr.recordType}`,
              value: String(pr.value),
              unit: pr.unit,
              timestampMs: pr.achievedAtMs,
            });
          }
        }
        actions.push({
          id: 'act_pr_progress',
          type: CoachActionType.OPEN_PROGRESS,
          label: 'View All Personal Records',
        });
        break;
      }

      case CoachIntent.REST_TODAY: {
        headline =
          recovery.level === 'REST_RECOMMENDED'
            ? 'Rest Day Recommended'
            : recovery.level === 'REDUCE_INTENSITY'
              ? 'Lighter Intensity Suggested'
              : recovery.level === 'UNKNOWN'
                ? 'Recovery Status Unknown'
                : 'Ready for Planned Training';
        message =
          recovery.guidance[0] ??
          'Listen to how your body feels and respect scheduled rest days.';
        if (recovery.unknownFactors.length > 0) {
          observations.push(
            `Unknown factors: ${recovery.unknownFactors.join('; ')}.`,
          );
        }
        evidence.push({
          source: 'recoveryAssessment',
          label: 'Workouts in last 48h / 7d',
          value: `${recovery.recentWorkoutsLast48Hours} / ${recovery.recentWorkoutsLast7Days}`,
          unit: 'workouts',
        });
        limitations.push(recovery.disclaimer);
        break;
      }

      case CoachIntent.TRAINING_FREQUENCY: {
        const days = recommendation.weeklyPlan.daysPerWeek;
        headline = `Weekly Schedule: ${days} Day(s) / Week`;
        message = `Your current weekly plan schedules ${days} training day(s) and ${7 - days} rest day(s). Over the selected range, you averaged ${summary.weeklyTrainingFrequency} workout(s)/week.`;
        actions.push({
          id: 'act_prefs',
          type: CoachActionType.OPEN_PROFILE_PREFERENCES,
          label: 'Adjust Training Frequency',
        });
        break;
      }

      case CoachIntent.IMPROVE_EXERCISE: {
        const targetId = exerciseId ?? analytics.exerciseTrends[0]?.exerciseId ?? null;
        const def = targetId ? defaultExerciseRegistry.get(targetId) : undefined;
        if (!targetId || !def || !def.isImplemented) {
          headline = 'Select a Supported Exercise';
          message =
            'Ask about any of the 10 supported exercises (squat, push-up, bicep curl, plank, glute bridge, lunge, calf raise, jumping jack, shoulder press, or lateral raise).';
          confidence = CoachConfidence.LOW;
        } else {
          const trend = analytics.exerciseTrends.find(
            (t) => t.exerciseId === targetId,
          );
          const formSig = recommendation.formSignals.find(
            (s) => s.exerciseId === targetId,
          );
          headline = `${def.displayName} Coaching Tips`;
          message =
            formSig?.suggestion ??
            `Focus on controlled range of motion and clear camera visibility (${def.supportedCameraViews.join(' or ')} view) for ${def.displayName}.`;
          if (trend) {
            observations.push(
              `Logged ${trend.totalCompletedSessions} session(s) and ${trend.totalCompletedSets} completed set(s).`,
            );
            if (trend.averageMeasurementAvailabilityRatio !== null) {
              evidence.push({
                source: 'exerciseAnalytics',
                label: 'Avg landmark availability',
                value: `${Math.round(trend.averageMeasurementAvailabilityRatio * 100)}%`,
              });
            }
          } else {
            observations.push(
              `No completed ${def.displayName} sessions recorded yet in this date range.`,
            );
          }
          actions.push({
            id: `act_ex_${targetId}`,
            type: CoachActionType.OPEN_EXERCISE_GUIDANCE,
            label: `Track ${def.displayName}`,
            exerciseId: targetId,
          });
        }
        limitations.push(
          '2D monocular camera tracking measures projected landmarks and is not a clinical form assessment.',
        );
        break;
      }

      case CoachIntent.PROGRESSION_ADVICE: {
        const progs = recommendation.progressions;
        if (progs.length === 0) {
          headline = 'Hold Steady for Now';
          message =
            recovery.painReported || recovery.level === 'REST_RECOMMENDED'
              ? 'Progression is paused based on your current recovery estimate.'
              : 'At least 2 consecutive reliably tracked sessions meeting current targets are required before suggesting a conservative progression.';
          confidence =
            summary.completedWorkouts < 2
              ? CoachConfidence.INSUFFICIENT_DATA
              : CoachConfidence.HIGH;
        } else {
          const top = progs[0];
          headline = `Progression Suggestion: ${top.displayName}`;
          message = `${top.action === 'REDUCE' ? 'Consider reducing' : 'Consider adjusting'} ${top.displayName} from ${top.currentValue} to ${top.suggestedValue} ${top.unit}. ${top.rationale}`;
          evidence.push({
            source: 'progressiveOverload',
            label: 'Evidence sessions',
            value: String(top.evidenceSessionsCount),
            unit: 'sessions',
          });
          actions.push({
            id: `act_prog_${top.id}`,
            type: CoachActionType.REVIEW_PROGRESSION_SUGGESTION,
            label: top.accepted ? 'Already Accepted' : 'Accept for Future Workouts',
            progressionId: top.id,
          });
        }
        break;
      }

      case CoachIntent.EQUIPMENT_WORKOUTS: {
        const eq = profile?.preferences.availableEquipment ?? 'NO_EQUIPMENT';
        const names = recommendation.rankedWorkouts
          .slice(0, 4)
          .map((w) => w.program.name);
        headline = `Workouts for ${eq.replace(/_/g, ' ')}`;
        message =
          names.length > 0
            ? `Compatible templates: ${names.join(', ')}.`
            : 'No compatible templates match your current equipment filter.';
        if (eq === 'DUMBBELLS_AND_BANDS') {
          limitations.push(
            'Resistance-band-specific exercise tracking is not currently supported.',
          );
        }
        actions.push({
          id: 'act_eq_prefs',
          type: CoachActionType.OPEN_PROFILE_PREFERENCES,
          label: 'Update Equipment',
        });
        break;
      }

      case CoachIntent.CONSISTENCY_CHECK: {
        const c = analytics.consistency;
        const adh = analytics.planAdherence;
        headline = 'Training Consistency Summary';
        message = `You trained on ${c.activeTrainingDays} active day(s), averaging ${c.workoutsPerWeekAverage} workout(s)/week, with a ${c.weeklyGoalStreakWeeks}-week goal streak (planned rest days are never penalized).`;
        if (adh.adherencePercent !== null) {
          observations.push(
            `Current week elapsed plan adherence: ${adh.adherencePercent}% (${adh.completedPlannedSessions}/${adh.plannedElapsedSessions}).`,
          );
        } else if (adh.insufficientDataReason) {
          observations.push(adh.insufficientDataReason);
        }
        evidence.push({
          source: 'trainingConsistency',
          label: 'Weekly goal streak',
          value: String(c.weeklyGoalStreakWeeks),
          unit: 'weeks',
        });
        actions.push({
          id: 'act_cons_prog',
          type: CoachActionType.OPEN_PROGRESS,
          label: 'Open Consistency Analytics',
        });
        break;
      }

      case CoachIntent.WEEKLY_SUMMARY: {
        const c = analytics.consistency;
        headline = `This Week (${recommendation.weeklyPlan.weekStartIso})`;
        message = `Completed ${c.currentWeekWorkouts} of ${c.targetDaysPerWeek} planned workout day(s) so far this week.`;
        observations.push(
          `Range totals: ${summary.totalRepetitions} tracked reps, ${summary.totalTimedHoldSec}s timed holds, ${analytics.personalRecords.length} total PR(s).`,
        );
        actions.push({
          id: 'act_week_prog',
          type: CoachActionType.OPEN_PROGRESS,
          label: 'View Weekly Report',
        });
        break;
      }

      case CoachIntent.POST_WORKOUT_ADVICE: {
        const latest = context.recentWorkouts[0];
        headline = 'Post-Workout Guidance';
        message = latest
          ? `Nice work completing ${latest.summary.programName ?? latest.summary.name} (${latest.summary.totalCompletedSets} sets). Hydrate, take a short cool-down, and log optional difficulty feedback on Home to calibrate future recommendations.`
          : 'After completing a workout, take a few minutes to cool down, hydrate, and record optional difficulty feedback on the Home tab.';
        break;
      }

      case CoachIntent.CAMERA_TRACKING_HELP: {
        const tq = analytics.trackingQuality;
        headline = 'Improving 2D Camera Tracking';
        message =
          'Use steady front lighting, avoid backlighting, place the phone on a stable surface, and keep required body landmarks inside the frame using the Setup readiness overlay before starting.';
        if (tq.averageAvailabilityRatio !== null) {
          observations.push(
            `Recent average landmark availability: ${Math.round(tq.averageAvailabilityRatio * 100)}% (${tq.lowConfidenceSessionsCount} lower-visibility session(s)).`,
          );
          evidence.push({
            source: 'trackingQuality',
            label: 'Avg landmark availability',
            value: `${Math.round(tq.averageAvailabilityRatio * 100)}%`,
          });
        }
        limitations.push(tq.limitationNote);
        break;
      }

      case CoachIntent.SHOW_TRAINING_PLAN: {
        const plan = recommendation.weeklyPlan;
        headline = `Weekly Plan (${plan.daysPerWeek} Days/Week)`;
        message = `Week of ${plan.weekStartIso}: ${plan.completedCount}/${plan.scheduledCount} completed${plan.missedCount > 0 ? `, ${plan.missedCount} missed (no extra volume added)` : ''}.`;
        for (const slot of plan.days.filter((d) => !d.isRestDay)) {
          observations.push(
            `${slot.day}: ${slot.programName ?? 'Workout'} (${slot.status})`,
          );
        }
        actions.push({
          id: 'act_show_plan',
          type: CoachActionType.OPEN_WEEKLY_PLAN,
          label: 'Open Weekly Plan',
        });
        break;
      }

      case CoachIntent.AMBIGUOUS:
      case CoachIntent.UNSUPPORTED:
      default: {
        headline =
          intent === CoachIntent.AMBIGUOUS
            ? 'How Can I Help Today?'
            : 'Unsupported Question (Offline Coach)';
        message =
          intent === CoachIntent.AMBIGUOUS
            ? 'Choose a topic below or ask about today’s workout, your weekly plan, personal records, recovery, or camera tracking.'
            : 'I am an offline rule-based fitness coach and cannot answer unrestricted or out-of-domain questions. Try one of the supported coaching topics below.';
        confidence = CoachConfidence.LOW;
        suggestedFollowUps = [...SUGGESTED_COACH_QUESTIONS.slice(0, 4)];
        break;
      }
    }

    const validatedActions = validateCoachActions(actions, context);

    const draft: CoachResponse = {
      id: `coach_resp_${nowMs}_${intent}`,
      intent,
      providerKind: 'LOCAL_RULE_BASED',
      safetyStatus: CoachSafetyStatus.SAFE,
      confidence,
      headline,
      message,
      observations,
      evidence,
      limitations,
      actions: validatedActions,
      suggestedFollowUps,
      generatedAtMs: nowMs,
    };

    return applyCoachSafetyPolicy(query, draft, context);
  }
}
