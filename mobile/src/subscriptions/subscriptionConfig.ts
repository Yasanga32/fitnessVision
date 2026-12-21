/**
 * Environment-Based RevenueCat & Subscription Configuration (STEP 7.9, Section 3).
 *
 * Security invariants:
 * - Zero hardcoded SDK keys, store secrets, or production prices.
 * - Rejects privileged RevenueCat secret keys (`sk_...`).
 * - Monetization enforcement defaults to `false` until store products and
 *   production billing are configured and approved.
 */

export interface SubscriptionConfig {
  readonly isConfigured: boolean;
  readonly androidPublicKey: string | null;
  readonly iosPublicKey: string | null;
  readonly entitlementId: string;
  readonly monthlyProductId: string;
  readonly annualProductId: string;
  readonly monetizationEnforcementEnabled: boolean;
  readonly privacyPolicyUrl: string;
  readonly termsOfServiceUrl: string;
  readonly reason: string | null;
}

export interface SubscriptionEnvSource {
  EXPO_PUBLIC_REVENUECAT_ANDROID_KEY?: string;
  EXPO_PUBLIC_REVENUECAT_IOS_KEY?: string;
  EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID?: string;
  EXPO_PUBLIC_RC_PRODUCT_MONTHLY?: string;
  EXPO_PUBLIC_RC_PRODUCT_ANNUAL?: string;
  EXPO_PUBLIC_MONETIZATION_ENFORCEMENT?: string;
}

export function isForbiddenRevenueCatSecretKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.startsWith('sk_') || trimmed.toLowerCase().includes('secret');
}

function readDefaultEnv(): SubscriptionEnvSource {
  const maybeProcess = (
    globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  const env = maybeProcess?.env ?? {};
  return {
    EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
    EXPO_PUBLIC_REVENUECAT_IOS_KEY: env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
    EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID: env.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID,
    EXPO_PUBLIC_RC_PRODUCT_MONTHLY: env.EXPO_PUBLIC_RC_PRODUCT_MONTHLY,
    EXPO_PUBLIC_RC_PRODUCT_ANNUAL: env.EXPO_PUBLIC_RC_PRODUCT_ANNUAL,
    EXPO_PUBLIC_MONETIZATION_ENFORCEMENT: env.EXPO_PUBLIC_MONETIZATION_ENFORCEMENT,
  };
}

export function resolveSubscriptionConfig(
  envSource: SubscriptionEnvSource = readDefaultEnv(),
): SubscriptionConfig {
  const rawAndroid = (envSource.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '').trim();
  const rawIos = (envSource.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '').trim();
  const entitlementId =
    (envSource.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID ?? '').trim() || 'pro';
  const monthlyProductId =
    (envSource.EXPO_PUBLIC_RC_PRODUCT_MONTHLY ?? '').trim() ||
    'fitnessvision_pro_monthly';
  const annualProductId =
    (envSource.EXPO_PUBLIC_RC_PRODUCT_ANNUAL ?? '').trim() ||
    'fitnessvision_pro_annual';

  // Monetization enforcement stays DISABLED unless explicitly turned on
  const monetizationEnforcementEnabled =
    envSource.EXPO_PUBLIC_MONETIZATION_ENFORCEMENT === 'true';

  const privacyPolicyUrl = 'https://fitnessvision.app/privacy';
  const termsOfServiceUrl = 'https://fitnessvision.app/terms';

  if (
    (rawAndroid && isForbiddenRevenueCatSecretKey(rawAndroid)) ||
    (rawIos && isForbiddenRevenueCatSecretKey(rawIos))
  ) {
    return {
      isConfigured: false,
      androidPublicKey: null,
      iosPublicKey: null,
      entitlementId,
      monthlyProductId,
      annualProductId,
      monetizationEnforcementEnabled: false,
      privacyPolicyUrl,
      termsOfServiceUrl,
      reason:
        'Rejected privileged RevenueCat secret key in mobile configuration. Use only public platform SDK keys.',
    };
  }

  const hasAnyKey = rawAndroid.length > 0 || rawIos.length > 0;
  return {
    isConfigured: hasAnyKey,
    androidPublicKey: rawAndroid || null,
    iosPublicKey: rawIos || null,
    entitlementId,
    monthlyProductId,
    annualProductId,
    monetizationEnforcementEnabled,
    privacyPolicyUrl,
    termsOfServiceUrl,
    reason: hasAnyKey
      ? null
      : 'Store billing is not configured yet. All implemented features remain accessible while monetization enforcement is disabled.',
  };
}
