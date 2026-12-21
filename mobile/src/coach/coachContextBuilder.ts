/**
 * Bounded Local Coaching Context Builder (STEP 7.6, Section 3).
 *
 * Constructs `CoachContext` strictly from authorized local repositories.
 * Never includes authentication tokens, raw camera frames, raw pose landmarks,
 * research datasets, or another account's data.
 */

import type { UserProfile } from '../types/profile.ts';
import type { WorkoutHistoryEntry } from '../types/workout.ts';
import type {
  RecommendationResult,
  UserTrainingFeedback,
} from '../recommendations/recommendationTypes.ts';
import type { ProgressAnalyticsSnapshot } from '../analytics/analyticsTypes.ts';
import type { CoachContext } from './coachTypes.ts';

const MAX_CONTEXT_RECENT_WORKOUTS = 5;
const MAX_CONTEXT_RECENT_FEEDBACK = 5;

export function buildCoachContext(params: {
  accountId: string | null;
  profile: UserProfile | null;
  recommendation: RecommendationResult;
  analytics: ProgressAnalyticsSnapshot;
  history: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
  nowMs?: number;
}): CoachContext {
  const nowMs = params.nowMs ?? Date.now();
  const completedOnly = params.history
    .filter((e) => e?.summary?.status === 'COMPLETED')
    .slice(0, MAX_CONTEXT_RECENT_WORKOUTS);

  const recentFeedback = params.feedbackHistory.slice(
    0,
    MAX_CONTEXT_RECENT_FEEDBACK,
  );

  const missingDataNotes: string[] = [];
  if (!params.profile) {
    missingDataNotes.push('No saved local profile preferences yet.');
  }
  if (completedOnly.length === 0) {
    missingDataNotes.push('No completed workouts recorded yet.');
  }
  if (recentFeedback.length === 0) {
    missingDataNotes.push('No optional post-workout feedback recorded yet.');
  }
  if (!params.analytics.planAdherence.hasHistoricalPlan) {
    missingDataNotes.push('No historical weekly plan adherence data available.');
  }
  if (!params.analytics.summary.dataAvailability.hasTrackingQualityData) {
    missingDataNotes.push('No camera measurement-availability summaries recorded yet.');
  }

  return {
    builtAtMs: nowMs,
    accountScope: params.accountId ? 'AUTHENTICATED' : 'GUEST',
    profile: params.profile,
    recommendation: params.recommendation,
    analytics: params.analytics,
    recentWorkouts: completedOnly,
    recentFeedback,
    missingDataNotes,
  };
}
