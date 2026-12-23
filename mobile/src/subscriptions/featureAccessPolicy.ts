/**
 * Centrally Configured Free & Premium Feature Access Policy (STEP 7.9, Section 2).
 *
 * Invariants:
 * - Never advertises unimplemented features.
 * - Never restricts safety guidance, tracking warnings, privacy settings,
 *   account deletion, or user access to personal records.
 * - Keeps monetization enforcement disabled until store products & production
 *   billing are explicitly approved and configured.
 */

import {
  FeatureKey,
  SubscriptionStatus,
  type FeatureAccessDecision,
  type SubscriptionEntitlement,
} from './subscriptionTypes.ts';

export interface FeaturePolicyDefinition {
  key: FeatureKey;
  label: string;
  tier: 'FREE' | 'PREMIUM';
  neverRestrictable: boolean;
  description: string;
}

export const FEATURE_ACCESS_REGISTRY: Readonly<
  Record<FeatureKey, FeaturePolicyDefinition>
> = {
  [FeatureKey.EXERCISE_TRACKERS_10]: {
    key: FeatureKey.EXERCISE_TRACKERS_10,
    label: 'All 10 Exercise Trackers',
    tier: 'FREE',
    neverRestrictable: false,
    description: 'On-device MediaPipe pose tracking for all 10 implemented exercises.',
  },
  [FeatureKey.BASIC_CAMERA_READINESS]: {
    key: FeatureKey.BASIC_CAMERA_READINESS,
    label: 'Camera Readiness & Framing Guidance',
    tier: 'FREE',
    neverRestrictable: true,
    description: 'Real-time camera setup and landmark visibility guidance.',
  },
  [FeatureKey.VOICE_COACHING]: {
    key: FeatureKey.VOICE_COACHING,
    label: 'Voice Coaching',
    tier: 'FREE',
    neverRestrictable: false,
    description: 'Spoken repetition counts, rest timers, and tracking cues.',
  },
  [FeatureKey.CORE_GUIDED_WORKOUTS]: {
    key: FeatureKey.CORE_GUIDED_WORKOUTS,
    label: 'Core Guided Workouts',
    tier: 'FREE',
    neverRestrictable: false,
    description: 'Guided home workout templates and custom workout builder.',
  },
  [FeatureKey.BASIC_WORKOUT_HISTORY]: {
    key: FeatureKey.BASIC_WORKOUT_HISTORY,
    label: 'Local Workout History',
    tier: 'FREE',
    neverRestrictable: true,
    description: 'Access to your saved workout summaries and history.',
  },
  [FeatureKey.BASIC_RECOMMENDATIONS]: {
    key: FeatureKey.BASIC_RECOMMENDATIONS,
    label: 'Basic Recommendations',
    tier: 'FREE',
    neverRestrictable: false,
    description: 'Equipment-compatible daily workout suggestions.',
  },
  [FeatureKey.ACHIEVEMENTS_AND_REMINDERS]: {
    key: FeatureKey.ACHIEVEMENTS_AND_REMINDERS,
    label: 'Achievements & Local Reminders',
    tier: 'FREE',
    neverRestrictable: false,
    description: 'Milestones, XP levels, weekly challenges, and local reminders.',
  },
  [FeatureKey.SAFETY_AND_TRACKING_WARNINGS]: {
    key: FeatureKey.SAFETY_AND_TRACKING_WARNINGS,
    label: 'Safety & Tracking Warnings',
    tier: 'FREE',
    neverRestrictable: true,
    description: 'Pain guidance, recovery disclaimers, and 2D tracking warnings.',
  },
  [FeatureKey.PRIVACY_AND_ACCOUNT_DELETION]: {
    key: FeatureKey.PRIVACY_AND_ACCOUNT_DELETION,
    label: 'Privacy & Account Controls',
    tier: 'FREE',
    neverRestrictable: true,
    description: 'Privacy controls, sign-out, and server-side account deletion.',
  },
  [FeatureKey.PERSONAL_RECORDS_ACCESS]: {
    key: FeatureKey.PERSONAL_RECORDS_ACCESS,
    label: 'Personal Records Access',
    tier: 'FREE',
    neverRestrictable: true,
    description: 'Full user access to their own verified personal records.',
  },
  [FeatureKey.ADVANCED_TRAINING_PLANS]: {
    key: FeatureKey.ADVANCED_TRAINING_PLANS,
    label: 'Advanced Personalized Training Plans',
    tier: 'PREMIUM',
    neverRestrictable: false,
    description: 'Adaptive weekly schedules with progression suggestions and day swapping.',
  },
  [FeatureKey.EXTENDED_COACHING_REPORTS]: {
    key: FeatureKey.EXTENDED_COACHING_REPORTS,
    label: 'Extended Coaching Reports',
    tier: 'PREMIUM',
    neverRestrictable: false,
    description: 'Detailed weekly coaching summaries and multi-metric contextual guidance.',
  },
  [FeatureKey.DETAILED_HISTORICAL_TRENDS]: {
    key: FeatureKey.DETAILED_HISTORICAL_TRENDS,
    label: 'Detailed Historical Performance Trends',
    tier: 'PREMIUM',
    neverRestrictable: false,
    description: 'Per-exercise historical charts, consistency metrics, and plan adherence.',
  },
  [FeatureKey.PERSONALIZED_AI_COACH]: {
    key: FeatureKey.PERSONALIZED_AI_COACH,
    label: 'Personalized AI Fitness Coach (Alex & Maya)',
    tier: 'PREMIUM',
    neverRestrictable: false,
    description:
      'Choose your AI coach, customize coaching style, and get tailored between-set and post-workout insights.',
  },
  [FeatureKey.PREMIUM_VOICE_COACH]: {
    key: FeatureKey.PREMIUM_VOICE_COACH,
    label: 'Premium Dynamic Voice Coaching',
    tier: 'PREMIUM',
    neverRestrictable: false,
    description:
      'Natural studio-quality voice feedback with configurable speed, style, and feedback frequency.',
  },
};

export function getPremiumFeatureDefinitions(): FeaturePolicyDefinition[] {
  return Object.values(FEATURE_ACCESS_REGISTRY).filter(
    (f) => f.tier === 'PREMIUM',
  );
}

export function evaluateFeatureAccess(params: {
  featureKey: FeatureKey;
  entitlement: SubscriptionEntitlement;
  monetizationEnforcementEnabled: boolean;
  allowSimulatedInDev?: boolean;
}): FeatureAccessDecision {
  const {
    featureKey,
    entitlement,
    monetizationEnforcementEnabled,
    allowSimulatedInDev = false,
  } = params;

  const def = FEATURE_ACCESS_REGISTRY[featureKey];

  if (def.neverRestrictable || def.tier === 'FREE') {
    return {
      featureKey,
      tier: def.tier,
      allowed: true,
      enforcementEnabled: monetizationEnforcementEnabled,
      neverRestrictable: def.neverRestrictable,
      reason: def.neverRestrictable
        ? 'Core safety, privacy, or personal-data feature is always free.'
        : 'Included in fitnessVision Free.',
    };
  }

  if (!monetizationEnforcementEnabled) {
    return {
      featureKey,
      tier: 'PREMIUM',
      allowed: true,
      enforcementEnabled: false,
      neverRestrictable: false,
      reason: 'Monetization enforcement is disabled during pre-billing development.',
    };
  }

  if (entitlement.isSimulatedDevOnly && !allowSimulatedInDev) {
    return {
      featureKey,
      tier: 'PREMIUM',
      allowed: false,
      enforcementEnabled: true,
      neverRestrictable: false,
      reason: 'Simulated development entitlements cannot unlock production Premium.',
    };
  }

  const hasValidPremium =
    entitlement.status === SubscriptionStatus.PREMIUM_ACTIVE &&
    entitlement.isActive;

  return {
    featureKey,
    tier: 'PREMIUM',
    allowed: hasValidPremium,
    enforcementEnabled: true,
    neverRestrictable: false,
    reason: hasValidPremium
      ? 'Unlocked with active fitnessVision PRO entitlement.'
      : 'Requires an active fitnessVision PRO membership.',
  };
}

/**
 * Pure lifecycle guard ensuring paywalls are NEVER presented during an active
 * workout, unfinished workout recovery, onboarding, or camera setup readiness.
 */
export function canPresentPaywall(state: {
  isWorkoutActive: boolean;
  hasPendingRecovery: boolean;
  isOnboardingVisible: boolean;
  isReadinessOverlayVisible: boolean;
}): boolean {
  return (
    !state.isWorkoutActive &&
    !state.hasPendingRecovery &&
    !state.isOnboardingVisible &&
    !state.isReadinessOverlayVisible
  );
}
