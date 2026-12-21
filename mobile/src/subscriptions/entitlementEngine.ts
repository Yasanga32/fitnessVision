/**
 * Offline Entitlement Evaluation & Expiry Guard (STEP 7.9, Section 5).
 *
 * - Never grants Premium indefinitely when verification is unavailable.
 * - Respects known `expiresAtMs` and bounded offline cache TTL (72 hours).
 * - Rejects simulated development entitlements in production mode.
 */

import {
  SubscriptionPlan,
  SubscriptionStatus,
  type SubscriptionEntitlement,
} from './subscriptionTypes.ts';

export const MAX_OFFLINE_ENTITLEMENT_CACHE_MS = 72 * 3_600_000; // 72 hours

export function createFreeEntitlement(
  accountId: string | null = null,
  entitlementId = 'pro',
  status: SubscriptionStatus = SubscriptionStatus.FREE,
): SubscriptionEntitlement {
  return {
    entitlementId,
    accountId,
    status,
    plan: SubscriptionPlan.FREE,
    isActive: false,
    productId: null,
    expiresAtMs: null,
    verifiedAtMs: null,
    willRenew: false,
    managementUrl: null,
  };
}

/**
 * Evaluates a cached entitlement offline at `nowMs`.
 * - Expired entitlements transition immediately to `PREMIUM_EXPIRED`.
 * - Stale caches older than 72h transition to `UNKNOWN` (`isActive: false`)
 *   so access is never extended indefinitely without verification.
 */
export function evaluateCachedEntitlement(params: {
  cached: SubscriptionEntitlement | null;
  expectedAccountId: string | null;
  nowMs: number;
  allowSimulatedInDev?: boolean;
}): SubscriptionEntitlement {
  const {
    cached,
    expectedAccountId,
    nowMs,
    allowSimulatedInDev = false,
  } = params;

  if (!expectedAccountId || !cached) {
    return createFreeEntitlement(expectedAccountId);
  }

  // Strict account isolation
  if (cached.accountId !== expectedAccountId) {
    return createFreeEntitlement(expectedAccountId);
  }

  // Reject simulated dev entitlements in production
  if (cached.isSimulatedDevOnly && !allowSimulatedInDev) {
    return createFreeEntitlement(expectedAccountId);
  }

  if (cached.status === SubscriptionStatus.PREMIUM_ACTIVE) {
    // 1. Respect known expiration timestamp
    if (cached.expiresAtMs !== null && nowMs >= cached.expiresAtMs) {
      return {
        ...cached,
        status: SubscriptionStatus.PREMIUM_EXPIRED,
        isActive: false,
      };
    }

    // 2. Enforce bounded offline cache age (never extend indefinitely)
    if (
      cached.verifiedAtMs === null ||
      nowMs - cached.verifiedAtMs > MAX_OFFLINE_ENTITLEMENT_CACHE_MS
    ) {
      return {
        ...cached,
        status: SubscriptionStatus.UNKNOWN,
        isActive: false,
      };
    }

    return cached;
  }

  return {
    ...cached,
    isActive: false,
  };
}
