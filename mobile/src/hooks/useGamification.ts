/**
 * Offline Gamification Orchestrator & React Hook (STEP 7.7).
 *
 * - Runs outside camera-frame processing loops.
 * - Celebrates each milestone AT MOST ONCE and NEVER during `isSessionProtected`
 *   (camera setup, countdowns, or active sets).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkoutHistoryEntry } from '../types/workout';
import type {
  RecommendationResult,
  UserTrainingFeedback,
} from '../recommendations/recommendationTypes';
import { AnalyticsDateRangePreset } from '../analytics/analyticsTypes';
import { computeProgressAnalyticsSnapshot } from './useProgressAnalytics';
import {
  AchievementStatus,
  WeeklyChallengeStatus,
  type GamificationPreferences,
  type GamificationProfile,
  type GamificationSummary,
  type MilestoneEvent,
} from '../gamification/gamificationTypes';
import { computeUserLevel } from '../gamification/levelSystem';
import { computeDeterministicXPEvents } from '../gamification/xpEngine';
import { evaluateAchievements } from '../gamification/achievementEngine';
import { buildWeeklyChallenges } from '../gamification/challengeEngine';
import {
  createDefaultGamificationProfile,
  GamificationRepository,
} from '../gamification/gamificationRepository';

export function computeGamificationSummary(params: {
  completedWorkouts: readonly WorkoutHistoryEntry[];
  recommendation: RecommendationResult;
  feedbackHistory: readonly UserTrainingFeedback[];
  targetDaysPerWeek: number;
  storedProfile: GamificationProfile;
  nowMs?: number;
}): GamificationSummary {
  const nowMs = params.nowMs ?? Date.now();
  const analytics = computeProgressAnalyticsSnapshot({
    history: params.completedWorkouts,
    feedbackHistory: params.feedbackHistory,
    activePlan: params.recommendation.weeklyPlan,
    targetDaysPerWeek: params.targetDaysPerWeek,
    dateRangePreset: AnalyticsDateRangePreset.ALL_TIME,
    nowMs,
  });

  const weeklyChallenges = buildWeeklyChallenges({
    recommendation: params.recommendation,
    consistency: analytics.consistency,
    completedWorkouts: params.completedWorkouts,
    feedbackHistory: params.feedbackHistory,
    nowMs,
  });

  const { events: xpEvents, totalXp } = computeDeterministicXPEvents({
    completedWorkouts: params.completedWorkouts,
    personalRecords: analytics.personalRecords,
    consistency: analytics.consistency,
    weeklyChallenges,
  });

  const level = computeUserLevel(totalXp);

  const achievements = evaluateAchievements({
    completedWorkouts: params.completedWorkouts,
    personalRecords: analytics.personalRecords,
    consistency: analytics.consistency,
    feedbackHistory: params.feedbackHistory,
    activePlan: params.recommendation.weeklyPlan,
    existingUnlockTimestamps: params.storedProfile.achievementUnlockTimestamps,
    nowMs,
  });

  const unlocked = achievements.filter(
    (a) => a.status === AchievementStatus.UNLOCKED,
  );
  const recentAchievement =
    unlocked.length > 0
      ? [...unlocked].sort(
          (a, b) => (b.unlockedAtMs ?? 0) - (a.unlockedAtMs ?? 0),
        )[0]
      : null;

  const acknowledgedSet = new Set(params.storedProfile.acknowledgedMilestoneIds);
  const unacknowledgedMilestones: MilestoneEvent[] = [];

  if (level.level >= 2) {
    const lvlId = `milestone_level_${level.level}`;
    if (!acknowledgedSet.has(lvlId)) {
      unacknowledgedMilestones.push({
        id: lvlId,
        kind: 'LEVEL_UP',
        title: `Level ${level.level} Reached (${level.tierName})`,
        detail: `You reached ${totalXp} engagement XP.`,
        xpDelta: 0,
        createdAtMs: nowMs,
      });
    }
  }

  for (const ach of unlocked) {
    const achMilestoneId = `milestone_${ach.definition.id}`;
    if (!acknowledgedSet.has(achMilestoneId)) {
      unacknowledgedMilestones.push({
        id: achMilestoneId,
        kind: 'ACHIEVEMENT',
        title: `Achievement Unlocked: ${ach.definition.name}`,
        detail: ach.definition.description,
        xpDelta: 0,
        createdAtMs: ach.unlockedAtMs ?? nowMs,
      });
    }
  }

  for (const ch of weeklyChallenges) {
    if (ch.status === WeeklyChallengeStatus.COMPLETED) {
      const chMilestoneId = `milestone_${ch.id}`;
      if (!acknowledgedSet.has(chMilestoneId)) {
        unacknowledgedMilestones.push({
          id: chMilestoneId,
          kind: 'CHALLENGE',
          title: `Weekly Challenge Completed`,
          detail: `${ch.title} (+${ch.xpReward} XP)`,
          xpDelta: ch.xpReward,
          createdAtMs: nowMs,
        });
      }
    }
  }

  const latestWorkout = params.completedWorkouts.find(
    (w) => w?.summary?.status === 'COMPLETED',
  );
  const latestWorkoutXpEarned = latestWorkout
    ? xpEvents
        .filter((e) => e.sourceId === latestWorkout.id)
        .reduce((sum, e) => sum + e.xpAmount, 0)
    : 0;

  return {
    enabled: params.storedProfile.preferences.enabled,
    level,
    totalXp,
    xpEvents,
    achievements,
    unlockedCount: unlocked.length,
    totalAchievementsCount: achievements.length,
    recentAchievement,
    weeklyChallenges,
    primaryChallenge: weeklyChallenges[0] ?? null,
    weeklyGoalStreakWeeks: analytics.consistency.weeklyGoalStreakWeeks,
    unacknowledgedMilestones,
    latestWorkoutXpEarned,
  };
}

export interface UseGamificationParams {
  accountId?: string | null;
  history: readonly WorkoutHistoryEntry[];
  recommendation: RecommendationResult;
  feedbackHistory: readonly UserTrainingFeedback[];
  targetDaysPerWeek: number;
  isSessionProtected: boolean;
  repository?: GamificationRepository;
}

export interface UseGamificationResult {
  summary: GamificationSummary;
  preferences: GamificationPreferences;
  activeCelebration: MilestoneEvent | null;
  dismissCelebration: (milestoneId: string) => Promise<void>;
  setGamificationEnabled: (enabled: boolean) => Promise<void>;
  setCelebrationsEnabled: (enabled: boolean) => Promise<void>;
}

export function useGamification(
  params: UseGamificationParams,
): UseGamificationResult {
  const {
    accountId = null,
    history,
    recommendation,
    feedbackHistory,
    targetDaysPerWeek,
    isSessionProtected,
    repository: injectedRepo,
  } = params;

  const repoRef = useRef<GamificationRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current =
      injectedRepo ?? new GamificationRepository({ accountNamespace: accountId });
  }

  const [profile, setProfile] = useState<GamificationProfile>(() =>
    createDefaultGamificationProfile(),
  );

  useEffect(() => {
    let mounted = true;
    repoRef.current!.setAccountNamespace(accountId);
    void repoRef.current!.loadProfile().then((res) => {
      if (mounted) setProfile(res.profile);
    });
    return () => {
      mounted = false;
    };
  }, [accountId]);

  const summary = useMemo<GamificationSummary>(
    () =>
      computeGamificationSummary({
        completedWorkouts: history,
        recommendation,
        feedbackHistory,
        targetDaysPerWeek,
        storedProfile: profile,
      }),
    [history, recommendation, feedbackHistory, targetDaysPerWeek, profile],
  );

  // Never display celebration overlays during camera setup, countdowns, or active sets
  const activeCelebration =
    profile.preferences.enabled &&
    profile.preferences.celebrationsEnabled &&
    !isSessionProtected &&
    summary.unacknowledgedMilestones.length > 0
      ? summary.unacknowledgedMilestones[0]
      : null;

  const dismissCelebration = useCallback(async (milestoneId: string) => {
    const res = await repoRef.current!.acknowledgeMilestone(milestoneId);
    setProfile(res.profile);
  }, []);

  const setGamificationEnabled = useCallback(async (enabled: boolean) => {
    const res = await repoRef.current!.updateProfile((cur) => ({
      ...cur,
      preferences: { ...cur.preferences, enabled },
    }));
    setProfile(res.profile);
  }, []);

  const setCelebrationsEnabled = useCallback(async (celebrationsEnabled: boolean) => {
    const res = await repoRef.current!.updateProfile((cur) => ({
      ...cur,
      preferences: { ...cur.preferences, celebrationsEnabled },
    }));
    setProfile(res.profile);
  }, []);

  return {
    summary,
    preferences: profile.preferences,
    activeCelebration,
    dismissCelebration,
    setGamificationEnabled,
    setCelebrationsEnabled,
  };
}
