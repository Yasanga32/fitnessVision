/**
 * React Hook for Offline Contextual Fitness Coach (STEP 7.6).
 *
 * - Runs completely offline using `LocalRuleBasedCoachProvider`.
 * - Enforces account-scoped generation guards so stale async responses after
 *   account switching or sign-out are immediately discarded.
 * - Keeps heavy context/analytics aggregation outside camera-frame loops.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UserProfile } from '../types/profile';
import type { WorkoutHistoryEntry } from '../types/workout';
import type {
  RecommendationResult,
  UserTrainingFeedback,
} from '../recommendations/recommendationTypes';
import { AnalyticsDateRangePreset } from '../analytics/analyticsTypes';
import { computeProgressAnalyticsSnapshot } from './useProgressAnalytics';
import {
  type CoachMessage,
  type CoachPreferences,
  type CoachResponse,
  type CoachStateEnvelope,
  type DailyCoachingBrief,
  type ICoachProvider,
  type LiveCoachingCue,
  type PostWorkoutCoachingSummary,
  type WeeklyCoachingReport,
} from '../coach/coachTypes';
import { buildCoachContext } from '../coach/coachContextBuilder';
import { LocalRuleBasedCoachProvider } from '../coach/coachResponseEngine';
import {
  buildDailyCoachingBrief,
  buildPostWorkoutCoachingSummary,
  buildWeeklyCoachingReport,
  LiveExerciseCoachController,
  type LiveCueInput,
} from '../coach/coachReports';
import {
  CoachRepository,
  createDefaultCoachEnvelope,
} from '../coach/coachRepository';

export interface UseFitnessCoachParams {
  accountId?: string | null;
  profile: UserProfile | null;
  recommendation: RecommendationResult;
  history: readonly WorkoutHistoryEntry[];
  feedbackHistory: readonly UserTrainingFeedback[];
  targetDaysPerWeek: number;
  provider?: ICoachProvider;
  repository?: CoachRepository;
}

export interface UseFitnessCoachResult {
  messages: readonly CoachMessage[];
  preferences: CoachPreferences;
  dailyBrief: DailyCoachingBrief;
  weeklyReport: WeeklyCoachingReport;
  latestPostWorkoutSummary: PostWorkoutCoachingSummary | null;
  isBusy: boolean;
  providerName: string;
  askCoach: (query: string) => Promise<CoachResponse | null>;
  clearConversation: () => Promise<void>;
  setLiveCoachingEnabled: (enabled: boolean) => Promise<void>;
  evaluateLiveCue: (input: Omit<LiveCueInput, 'enabled'>) => LiveCoachingCue | null;
  resetLiveCues: () => void;
}

export function useFitnessCoach(
  params: UseFitnessCoachParams,
): UseFitnessCoachResult {
  const {
    accountId = null,
    profile,
    recommendation,
    history,
    feedbackHistory,
    targetDaysPerWeek,
    provider: injectedProvider,
    repository: injectedRepo,
  } = params;

  const providerRef = useRef<ICoachProvider>(
    injectedProvider ?? new LocalRuleBasedCoachProvider(),
  );
  const repoRef = useRef<CoachRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current =
      injectedRepo ?? new CoachRepository({ accountNamespace: accountId });
  }
  const liveCtrlRef = useRef<LiveExerciseCoachController>(
    new LiveExerciseCoachController(),
  );
  const accountGenerationRef = useRef<number>(0);

  const [envelope, setEnvelope] = useState<CoachStateEnvelope>(() =>
    createDefaultCoachEnvelope(),
  );
  const [isBusy, setIsBusy] = useState<boolean>(false);

  // Switch account namespace cleanly & invalidate any in-flight responses
  useEffect(() => {
    accountGenerationRef.current += 1;
    const gen = accountGenerationRef.current;
    let mounted = true;
    repoRef.current!.setAccountNamespace(accountId);
    liveCtrlRef.current.reset();
    void repoRef.current!.loadState().then((res) => {
      if (!mounted || accountGenerationRef.current !== gen) return;
      setEnvelope(res.state);
    });
    return () => {
      mounted = false;
    };
  }, [accountId]);

  const analyticsSnapshot = useMemo(
    () =>
      computeProgressAnalyticsSnapshot({
        history,
        feedbackHistory,
        activePlan: recommendation.weeklyPlan,
        targetDaysPerWeek,
        dateRangePreset: AnalyticsDateRangePreset.LAST_30_DAYS,
      }),
    [history, feedbackHistory, recommendation.weeklyPlan, targetDaysPerWeek],
  );

  const coachContext = useMemo(
    () =>
      buildCoachContext({
        accountId,
        profile,
        recommendation,
        analytics: analyticsSnapshot,
        history,
        feedbackHistory,
      }),
    [accountId, profile, recommendation, analyticsSnapshot, history, feedbackHistory],
  );

  const dailyBrief = useMemo(
    () => buildDailyCoachingBrief(coachContext),
    [coachContext],
  );

  const weeklyReport = useMemo(
    () => buildWeeklyCoachingReport(coachContext),
    [coachContext],
  );

  const latestPostWorkoutSummary = useMemo(() => {
    const newest = history.find((e) => e.summary.status === 'COMPLETED');
    if (!newest) return null;
    return buildPostWorkoutCoachingSummary({
      completedEntry: newest,
      allCompletedHistory: history.filter((e) => e.summary.status === 'COMPLETED'),
      personalRecords: analyticsSnapshot.personalRecords,
    });
  }, [history, analyticsSnapshot.personalRecords]);

  const askCoach = useCallback(
    async (rawQuery: string): Promise<CoachResponse | null> => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return null;
      const gen = accountGenerationRef.current;
      setIsBusy(true);
      try {
        const now = Date.now();
        const response = await providerRef.current.respond(trimmed, coachContext);
        if (accountGenerationRef.current !== gen) {
          // Account switched or signed out mid-flight — discard stale response!
          return null;
        }
        const userMsg: CoachMessage = {
          id: `msg_user_${now}`,
          role: 'USER',
          text: trimmed,
          createdAtMs: now,
        };
        const coachMsg: CoachMessage = {
          id: `msg_coach_${now + 1}`,
          role: 'COACH',
          text: response.message,
          createdAtMs: now + 1,
          response,
        };
        const nextEnv: CoachStateEnvelope = {
          ...envelope,
          conversation: {
            ...envelope.conversation,
            messages: [...envelope.conversation.messages, userMsg, coachMsg],
          },
        };
        const saved = await repoRef.current!.saveState(nextEnv);
        if (accountGenerationRef.current === gen) {
          setEnvelope(saved.state);
        }
        return response;
      } finally {
        if (accountGenerationRef.current === gen) {
          setIsBusy(false);
        }
      }
    },
    [coachContext, envelope],
  );

  const clearConversation = useCallback(async () => {
    const res = await repoRef.current!.clearConversation();
    setEnvelope(res.state);
  }, []);

  const setLiveCoachingEnabled = useCallback(
    async (enabled: boolean) => {
      if (!enabled) {
        liveCtrlRef.current.reset();
      }
      const saved = await repoRef.current!.saveState({
        ...envelope,
        preferences: { ...envelope.preferences, liveCoachingEnabled: enabled },
      });
      setEnvelope(saved.state);
    },
    [envelope],
  );

  const evaluateLiveCue = useCallback(
    (input: Omit<LiveCueInput, 'enabled'>): LiveCoachingCue | null =>
      liveCtrlRef.current.evaluate({
        ...input,
        enabled: envelope.preferences.liveCoachingEnabled,
      }),
    [envelope.preferences.liveCoachingEnabled],
  );

  const resetLiveCues = useCallback(() => {
    liveCtrlRef.current.reset();
  }, []);

  return {
    messages: envelope.conversation.messages,
    preferences: envelope.preferences,
    dailyBrief,
    weeklyReport,
    latestPostWorkoutSummary,
    isBusy,
    providerName: providerRef.current.providerName,
    askCoach,
    clearConversation,
    setLiveCoachingEnabled,
    evaluateLiveCue,
    resetLiveCues,
  };
}
