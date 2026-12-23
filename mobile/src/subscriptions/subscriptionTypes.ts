/**
 * Strongly Typed Subscription & Entitlement Contracts (STEP 7.9).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 */

export const SUBSCRIPTION_SCHEMA_VERSION = 1 as const;
export const SUBSCRIPTION_STORAGE_KEY =
  'fitnessVision.subscriptionCache.v1' as const;

export const SubscriptionPlan = {
  FREE: 'FREE',
  PRO_MONTHLY: 'PRO_MONTHLY',
  PRO_ANNUAL: 'PRO_ANNUAL',
} as const;

export type SubscriptionPlan =
  (typeof SubscriptionPlan)[keyof typeof SubscriptionPlan];

export const SubscriptionStatus = {
  FREE: 'FREE',
  PREMIUM_ACTIVE: 'PREMIUM_ACTIVE',
  PREMIUM_EXPIRED: 'PREMIUM_EXPIRED',
  BILLING_ISSUE: 'BILLING_ISSUE',
  PENDING: 'PENDING',
  UNKNOWN: 'UNKNOWN',
  UNAVAILABLE: 'UNAVAILABLE',
} as const;

export type SubscriptionStatus =
  (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus];

export const FeatureKey = {
  // Always-Free & Safety-Critical Features
  EXERCISE_TRACKERS_10: 'EXERCISE_TRACKERS_10',
  BASIC_CAMERA_READINESS: 'BASIC_CAMERA_READINESS',
  VOICE_COACHING: 'VOICE_COACHING',
  CORE_GUIDED_WORKOUTS: 'CORE_GUIDED_WORKOUTS',
  BASIC_WORKOUT_HISTORY: 'BASIC_WORKOUT_HISTORY',
  BASIC_RECOMMENDATIONS: 'BASIC_RECOMMENDATIONS',
  ACHIEVEMENTS_AND_REMINDERS: 'ACHIEVEMENTS_AND_REMINDERS',
  SAFETY_AND_TRACKING_WARNINGS: 'SAFETY_AND_TRACKING_WARNINGS',
  PRIVACY_AND_ACCOUNT_DELETION: 'PRIVACY_AND_ACCOUNT_DELETION',
  PERSONAL_RECORDS_ACCESS: 'PERSONAL_RECORDS_ACCESS',
  // Proposed Premium Features (enforced only when monetization is explicitly enabled)
  ADVANCED_TRAINING_PLANS: 'ADVANCED_TRAINING_PLANS',
  EXTENDED_COACHING_REPORTS: 'EXTENDED_COACHING_REPORTS',
  DETAILED_HISTORICAL_TRENDS: 'DETAILED_HISTORICAL_TRENDS',
  PERSONALIZED_AI_COACH: 'PERSONALIZED_AI_COACH',
  PREMIUM_VOICE_COACH: 'PREMIUM_VOICE_COACH',
} as const;

export type FeatureKey = (typeof FeatureKey)[keyof typeof FeatureKey];

export interface SubscriptionProduct {
  productId: string;
  plan: SubscriptionPlan;
  billingPeriod: 'MONTHLY' | 'ANNUAL';
  title: string;
  description: string;
  /** Store-provided localized price string ONLY (never hardcoded production price). */
  localizedPriceString: string;
  currencyCode: string | null;
}

export interface SubscriptionEntitlement {
  entitlementId: string;
  accountId: string | null;
  status: SubscriptionStatus;
  plan: SubscriptionPlan;
  isActive: boolean;
  productId: string | null;
  expiresAtMs: number | null;
  verifiedAtMs: number | null;
  willRenew: boolean;
  managementUrl: string | null;
  /** True ONLY for development/test mock adapter results; rejected in production. */
  isSimulatedDevOnly?: boolean;
}

export interface FeatureAccessDecision {
  featureKey: FeatureKey;
  tier: 'FREE' | 'PREMIUM';
  allowed: boolean;
  enforcementEnabled: boolean;
  neverRestrictable: boolean;
  reason: string;
}

export type PurchaseOutcome =
  | 'SUCCESS'
  | 'CANCELLED'
  | 'PENDING'
  | 'UNAVAILABLE'
  | 'REQUIRES_AUTH'
  | 'FAILED';

export interface PurchaseResult {
  outcome: PurchaseOutcome;
  entitlement: SubscriptionEntitlement;
  isSimulated?: boolean;
  error?: string;
}

export type RestoreOutcome =
  | 'RESTORED'
  | 'NOTHING_TO_RESTORE'
  | 'UNAVAILABLE'
  | 'REQUIRES_AUTH'
  | 'FAILED';

export interface RestorePurchaseResult {
  outcome: RestoreOutcome;
  entitlement: SubscriptionEntitlement;
  error?: string;
}

export interface ISubscriptionAdapter {
  readonly backendName: string;
  readonly isAvailable: boolean;
  readonly isSimulatedDevAdapter: boolean;
  configureForAccount(accountId: string | null): Promise<void>;
  getOfferings(): Promise<{
    ok: boolean;
    products: SubscriptionProduct[];
    error?: string;
  }>;
  getEntitlement(accountId: string): Promise<{
    ok: boolean;
    entitlement: SubscriptionEntitlement;
    error?: string;
  }>;
  purchaseProduct(
    accountId: string,
    productId: string,
  ): Promise<PurchaseResult>;
  restorePurchases(accountId: string): Promise<RestorePurchaseResult>;
  logOut(): Promise<void>;
}
