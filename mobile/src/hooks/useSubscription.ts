/**
 * React Subscription & Entitlement Hook (STEP 7.9).
 *
 * - Never blocks active workouts, camera setup, countdowns, or recovery.
 * - Uses `RevenueCatAdapter` in the mobile app (never enables mock entitlements
 *   in production).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FeatureKey,
  type FeatureAccessDecision,
  type PurchaseResult,
  type RestorePurchaseResult,
  type SubscriptionEntitlement,
  type SubscriptionProduct,
} from '../subscriptions/subscriptionTypes';
import {
  resolveSubscriptionConfig,
  type SubscriptionConfig,
} from '../subscriptions/subscriptionConfig';
import { evaluateFeatureAccess } from '../subscriptions/featureAccessPolicy';
import { createFreeEntitlement } from '../subscriptions/entitlementEngine';
import { SubscriptionService } from '../subscriptions/subscriptionService';
import { RevenueCatAdapter } from '../subscriptions/revenueCatAdapter';

export interface UseSubscriptionParams {
  accountId?: string | null;
  isSessionProtected: boolean;
  hasPendingWorkoutRecovery: boolean;
}

export interface UseSubscriptionResult {
  config: SubscriptionConfig;
  entitlement: SubscriptionEntitlement;
  products: readonly SubscriptionProduct[];
  isLoading: boolean;
  lastError: string | null;
  canShowPaywall: boolean;
  checkFeature: (key: FeatureKey) => FeatureAccessDecision;
  refresh: () => Promise<void>;
  purchase: (productId: string) => Promise<PurchaseResult>;
  restorePurchases: () => Promise<RestorePurchaseResult>;
}

export function useSubscription(
  params: UseSubscriptionParams,
): UseSubscriptionResult {
  const { accountId = null, isSessionProtected, hasPendingWorkoutRecovery } =
    params;

  const configRef = useRef<SubscriptionConfig>(resolveSubscriptionConfig());
  const serviceRef = useRef<SubscriptionService | null>(null);
  if (serviceRef.current === null) {
    serviceRef.current = new SubscriptionService({
      adapter: new RevenueCatAdapter(configRef.current),
      isProduction: true,
    });
  }

  const [entitlement, setEntitlement] = useState<SubscriptionEntitlement>(() =>
    createFreeEntitlement(accountId),
  );
  const [products, setProducts] = useState<SubscriptionProduct[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setLastError(null);
    void (async () => {
      const ent = await serviceRef.current!.switchAccount(accountId);
      const off = await serviceRef.current!.loadOfferings();
      if (!mounted) return;
      setEntitlement(ent);
      setProducts(off.ok ? off.products : []);
      setIsLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [accountId]);

  const checkFeature = useCallback(
    (featureKey: FeatureKey): FeatureAccessDecision =>
      evaluateFeatureAccess({
        featureKey,
        entitlement,
        monetizationEnforcementEnabled:
          configRef.current.monetizationEnforcementEnabled,
        allowSimulatedInDev: false,
      }),
    [entitlement],
  );

  const refresh = useCallback(async () => {
    setIsLoading(true);
    const updated = await serviceRef.current!.refreshEntitlement(accountId);
    if (updated) setEntitlement(updated);
    setIsLoading(false);
  }, [accountId]);

  const purchase = useCallback(async (productId: string) => {
    setLastError(null);
    const res = await serviceRef.current!.purchase(productId);
    setEntitlement(res.entitlement);
    if (res.error) setLastError(res.error);
    return res;
  }, []);

  const restorePurchases = useCallback(async () => {
    setLastError(null);
    const res = await serviceRef.current!.restore();
    setEntitlement(res.entitlement);
    if (res.error) setLastError(res.error);
    return res;
  }, []);

  return {
    config: configRef.current,
    entitlement,
    products,
    isLoading,
    lastError,
    canShowPaywall: !isSessionProtected && !hasPendingWorkoutRecovery,
    checkFeature,
    refresh,
    purchase,
    restorePurchases,
  };
}
