/**
 * React Hook for Premium Personalized AI Fitness Coach.
 *
 * Connects:
 * - `CoachPreferenceRepository` (account-scoped preferences + interrupted checkout draft)
 * - `CoachVoiceService` (single-active preview + priority cue playback + native fallback)
 * - `HybridCoachProvider` (cloud LLM between-set & post-workout coaching + offline local fallback)
 * - `AIUsageTrackingService` (per-workout & daily API/TTS cost limits)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExpoSpeechProvider } from '../voice/expoSpeechProvider';
import {
  DEFAULT_PERSONALIZED_COACH_PREFERENCES,
  type BetweenSetSummaryPayload,
  type CloudCoachStructuredResponse,
  type CoachId,
  type CoachingStyle,
  type PendingPremiumOnboardingDraft,
  type PersonalizedCoachPreferences,
  type PostWorkoutAiSummaryPayload,
  type PostWorkoutAiSummaryResponse,
} from '../coach/premiumCoachTypes';
import { defaultCoachCatalog, getFeedbackCooldownMs } from '../coach/coachCatalog';
import { CoachPreferenceRepository } from '../coach/coachPreferenceRepository';
import { AIUsageTrackingService } from '../coach/aiUsageTrackingService';
import { CloudCoachClient } from '../coach/cloudCoachClient';
import { HybridCoachProvider } from '../coach/hybridCoachProvider';
import {
  CoachVoiceService,
  NativeSpeechTTSProvider,
} from '../coach/coachVoiceService';
import {
  FeatureKey,
  type SubscriptionEntitlement,
} from '../subscriptions/subscriptionTypes';
import { evaluateFeatureAccess } from '../subscriptions/featureAccessPolicy';

export interface UsePersonalizedCoachParams {
  accountId?: string | null;
  entitlement: SubscriptionEntitlement;
  monetizationEnforcementEnabled: boolean;
  getAccessToken?: () => Promise<string | null>;
}

export interface UsePersonalizedCoachResult {
  preferences: PersonalizedCoachPreferences;
  onboardingDraft: PendingPremiumOnboardingDraft | null;
  activeCoachName: string;
  isLoading: boolean;
  activePreviewCoachId: CoachId | null;
  lastPreviewUsedFallback: boolean;
  lastBetweenSetFeedback: CloudCoachStructuredResponse | null;
  lastPostWorkoutAiSummary: PostWorkoutAiSummaryResponse | null;
  hasPersonalizedCoachAccess: boolean;
  updatePreferences: (
    patch: Partial<PersonalizedCoachPreferences>,
  ) => Promise<PersonalizedCoachPreferences>;
  saveOnboardingDraft: (
    draft: Omit<PendingPremiumOnboardingDraft, 'updatedAtMs'>,
  ) => Promise<void>;
  clearOnboardingDraft: () => Promise<void>;
  playCoachPreview: (coachId: CoachId, style: CoachingStyle) => Promise<void>;
  stopCoachPreview: () => Promise<void>;
  requestBetweenSetCoaching: (
    payload: BetweenSetSummaryPayload,
    workoutId?: string | null,
    speakResult?: boolean,
  ) => Promise<CloudCoachStructuredResponse>;
  requestPostWorkoutSummary: (
    payload: PostWorkoutAiSummaryPayload,
  ) => Promise<PostWorkoutAiSummaryResponse>;
}

export function usePersonalizedCoach(
  params: UsePersonalizedCoachParams,
): UsePersonalizedCoachResult {
  const {
    accountId = null,
    entitlement,
    monetizationEnforcementEnabled,
    getAccessToken,
  } = params;

  const repoRef = useRef<CoachPreferenceRepository | null>(null);
  if (!repoRef.current) {
    repoRef.current = new CoachPreferenceRepository();
  }

  const usageRef = useRef<AIUsageTrackingService | null>(null);
  if (!usageRef.current) {
    usageRef.current = new AIUsageTrackingService();
  }

  const cloudClientRef = useRef<CloudCoachClient | null>(null);
  if (!cloudClientRef.current) {
    cloudClientRef.current = new CloudCoachClient({
      getAccessToken,
    });
  }

  const voiceServiceRef = useRef<CoachVoiceService | null>(null);
  if (!voiceServiceRef.current) {
    voiceServiceRef.current = new CoachVoiceService({
      nativeProvider: new NativeSpeechTTSProvider(new ExpoSpeechProvider()),
      usageService: usageRef.current,
    });
  }

  const hybridProvider = useMemo(
    () =>
      new HybridCoachProvider({
        cloudClient: cloudClientRef.current,
        usageService: usageRef.current,
        monetizationEnforcementEnabled,
        allowSimulatedInDev: false,
      }),
    [monetizationEnforcementEnabled],
  );

  const [preferences, setPreferences] = useState<PersonalizedCoachPreferences>(
    DEFAULT_PERSONALIZED_COACH_PREFERENCES,
  );
  const [onboardingDraft, setOnboardingDraft] =
    useState<PendingPremiumOnboardingDraft | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activePreviewCoachId, setActivePreviewCoachId] =
    useState<CoachId | null>(null);
  const [lastPreviewUsedFallback, setLastPreviewUsedFallback] =
    useState<boolean>(true);
  const [lastBetweenSetFeedback, setLastBetweenSetFeedback] =
    useState<CloudCoachStructuredResponse | null>(null);
  const [lastPostWorkoutAiSummary, setLastPostWorkoutAiSummary] =
    useState<PostWorkoutAiSummaryResponse | null>(null);

  // Reload account-scoped preferences & onboarding draft when account changes
  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    void (async () => {
      const [loadedPrefs, loadedDraft] = await Promise.all([
        repoRef.current!.loadPreferences(accountId),
        repoRef.current!.loadOnboardingDraft(accountId),
      ]);
      if (!mounted) return;
      setPreferences(loadedPrefs);
      setOnboardingDraft(loadedDraft);
      setIsLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [accountId]);

  // Stop any playing voice preview on unmount
  useEffect(() => {
    return () => {
      void voiceServiceRef.current?.stopAll();
    };
  }, []);

  const hasPersonalizedCoachAccess = useMemo(() => {
    const decision = evaluateFeatureAccess({
      featureKey: FeatureKey.PERSONALIZED_AI_COACH,
      entitlement,
      monetizationEnforcementEnabled,
      allowSimulatedInDev: false,
    });
    return decision.allowed;
  }, [entitlement, monetizationEnforcementEnabled]);

  const updatePreferences = useCallback(
    async (patch: Partial<PersonalizedCoachPreferences>) => {
      const saved = await repoRef.current!.savePreferences(patch, accountId);
      setPreferences(saved);
      return saved;
    },
    [accountId],
  );

  const saveOnboardingDraft = useCallback(
    async (draft: Omit<PendingPremiumOnboardingDraft, 'updatedAtMs'>) => {
      const saved = await repoRef.current!.saveOnboardingDraft(
        { ...draft, updatedAtMs: Date.now() },
        accountId,
      );
      setOnboardingDraft(saved);
    },
    [accountId],
  );

  const clearOnboardingDraft = useCallback(async () => {
    await repoRef.current!.clearOnboardingDraft(accountId);
    setOnboardingDraft(null);
  }, [accountId]);

  const stopCoachPreview = useCallback(async () => {
    await voiceServiceRef.current!.stopAll();
    setActivePreviewCoachId(null);
  }, []);

  const playCoachPreview = useCallback(
    async (coachId: CoachId, style: CoachingStyle) => {
      if (activePreviewCoachId === coachId) {
        await stopCoachPreview();
        return;
      }
      setActivePreviewCoachId(coachId);
      const result = await voiceServiceRef.current!.playCoachPreview({
        coachId,
        style,
        language: preferences.language,
        speed: preferences.voiceSpeed,
        volume: preferences.voiceVolume,
      });
      setLastPreviewUsedFallback(result.isFallbackVoice);
      setActivePreviewCoachId((curr) => (curr === coachId ? null : curr));
    },
    [
      activePreviewCoachId,
      stopCoachPreview,
      preferences.language,
      preferences.voiceSpeed,
      preferences.voiceVolume,
    ],
  );

  const requestBetweenSetCoaching = useCallback(
    async (
      payload: BetweenSetSummaryPayload,
      workoutId: string | null = null,
      speakResult: boolean = true,
    ): Promise<CloudCoachStructuredResponse> => {
      const result = await hybridProvider.generateBetweenSetFeedback({
        payload,
        entitlement,
        accountId,
        workoutId,
      });
      setLastBetweenSetFeedback(result);

      if (speakResult && preferences.voiceEnabled) {
        void voiceServiceRef.current!.speak(
          {
            text: result.message,
            coachId: preferences.coachId,
            language: preferences.language,
            speed: preferences.voiceSpeed,
            volume: preferences.voiceVolume,
            priority: result.priority,
            allowCloudTts: hasPersonalizedCoachAccess,
          },
          {
            accountId,
            cooldownMs: getFeedbackCooldownMs(preferences.feedbackFrequency),
          },
        );
      }
      return result;
    },
    [
      hybridProvider,
      entitlement,
      accountId,
      preferences,
      hasPersonalizedCoachAccess,
    ],
  );

  const requestPostWorkoutSummary = useCallback(
    async (
      payload: PostWorkoutAiSummaryPayload,
    ): Promise<PostWorkoutAiSummaryResponse> => {
      const result = await hybridProvider.generatePostWorkoutSummary({
        payload,
        entitlement,
        accountId,
      });
      setLastPostWorkoutAiSummary(result);
      return result;
    },
    [hybridProvider, entitlement, accountId],
  );

  const activeCoachName = useMemo(
    () => defaultCoachCatalog.getCoachOrDefault(preferences.coachId).name,
    [preferences.coachId],
  );

  return {
    preferences,
    onboardingDraft,
    activeCoachName,
    isLoading,
    activePreviewCoachId,
    lastPreviewUsedFallback,
    lastBetweenSetFeedback,
    lastPostWorkoutAiSummary,
    hasPersonalizedCoachAccess,
    updatePreferences,
    saveOnboardingDraft,
    clearOnboardingDraft,
    playCoachPreview,
    stopCoachPreview,
    requestBetweenSetCoaching,
    requestPostWorkoutSummary,
  };
}
