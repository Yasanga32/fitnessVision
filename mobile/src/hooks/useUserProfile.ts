/**
 * React hook for local UserProfile hydration, onboarding progress, updates,
 * preference resets, and onboarding restart (STEP 7.2).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  OnboardingStatus,
  type UserPreferences,
  type UserProfile,
} from '../types/profile';
import { UserProfileRepository } from '../profile/userProfileRepository';
import { shouldShowOnboardingOnLaunch } from '../profile/profilePersonalization';

export interface UseUserProfileParams {
  hasPendingWorkoutRecovery: boolean;
  accountId?: string | null;
  repository?: UserProfileRepository;
}

export interface UseUserProfileResult {
  profile: UserProfile | null;
  isHydrated: boolean;
  profileError: string | null;
  showOnboarding: boolean;
  storageInfo: { backendName: string; isPersistent: boolean };
  saveOnboardingStep: (
    stepIndex: number,
    preferencesPatch?: Partial<UserPreferences>,
    displayName?: string | null,
  ) => Promise<void>;
  completeOnboarding: (
    preferences: UserPreferences,
    displayName?: string | null,
  ) => Promise<void>;
  skipOnboarding: () => Promise<void>;
  updateProfile: (patch: Partial<UserProfile>) => Promise<boolean>;
  resetPreferences: () => Promise<boolean>;
  restartOnboarding: () => Promise<void>;
}

export function useUserProfile(
  params: UseUserProfileParams,
): UseUserProfileResult {
  const { hasPendingWorkoutRecovery, accountId = null, repository: injectedRepo } = params;
  const repoRef = useRef<UserProfileRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current = injectedRepo ?? new UserProfileRepository(undefined, undefined, accountId);
  }

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [manualOnboardingOpen, setManualOnboardingOpen] =
    useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    repoRef.current!.setAccountNamespace(accountId);
    const hydrate = async () => {
      const res = await repoRef.current!.loadProfile();
      if (!mounted) return;
      setProfile(res.profile);
      setProfileError(res.error ?? null);
      setIsHydrated(true);
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, [accountId]);

  const saveOnboardingStep = useCallback(
    async (
      stepIndex: number,
      preferencesPatch?: Partial<UserPreferences>,
      displayName?: string | null,
    ) => {
      const res = await repoRef.current!.saveOnboardingProgress(
        stepIndex,
        preferencesPatch,
        displayName,
      );
      setProfile(res.profile);
      setProfileError(res.error ?? null);
    },
    [],
  );

  const completeOnboarding = useCallback(
    async (preferences: UserPreferences, displayName?: string | null) => {
      const res = await repoRef.current!.updateProfile({
        displayName,
        preferences,
        onboardingStatus: OnboardingStatus.COMPLETED,
        onboardingStepIndex: 5,
      });
      setProfile(res.profile);
      setProfileError(res.error ?? null);
      setManualOnboardingOpen(false);
    },
    [],
  );

  const skipOnboarding = useCallback(async () => {
    const res = await repoRef.current!.updateProfile({
      onboardingStatus: OnboardingStatus.SKIPPED,
    });
    setProfile(res.profile);
    setProfileError(res.error ?? null);
    setManualOnboardingOpen(false);
  }, []);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>): Promise<boolean> => {
      const res = await repoRef.current!.updateProfile(patch);
      setProfile(res.profile);
      setProfileError(res.error ?? null);
      return res.ok;
    },
    [],
  );

  const resetPreferences = useCallback(async (): Promise<boolean> => {
    const res = await repoRef.current!.resetPreferences();
    setProfile(res.profile);
    setProfileError(res.error ?? null);
    return res.ok;
  }, []);

  const restartOnboarding = useCallback(async () => {
    const res = await repoRef.current!.updateProfile({
      onboardingStatus: OnboardingStatus.IN_PROGRESS,
      onboardingStepIndex: 0,
    });
    setProfile(res.profile);
    setProfileError(res.error ?? null);
    setManualOnboardingOpen(true);
  }, []);

  const showOnboarding =
    isHydrated &&
    (manualOnboardingOpen ||
      shouldShowOnboardingOnLaunch(profile, hasPendingWorkoutRecovery));

  return {
    profile,
    isHydrated,
    profileError,
    showOnboarding,
    storageInfo: repoRef.current!.getStorageInfo(),
    saveOnboardingStep,
    completeOnboarding,
    skipOnboarding,
    updateProfile,
    resetPreferences,
    restartOnboarding,
  };
}
