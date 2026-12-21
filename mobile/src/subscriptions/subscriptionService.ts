/**
 * Subscription Service & Development-Only Mock Adapter (STEP 7.9, Sections 4, 8 & 9).
 *
 * Guarantees:
 * - Guest users remain FREE; purchase & restore require an authenticated account.
 * - Account-generation guard discards stale async entitlement responses after
 *   account switches or sign-out.
 * - Duplicate purchase callback guard prevents concurrent double-purchase calls.
 * - MockSubscriptionAdapter is strictly blocked in production mode (`isProduction: true`).
 */

import {
  SubscriptionPlan,
  SubscriptionStatus,
  type ISubscriptionAdapter,
  type PurchaseResult,
  type RestorePurchaseResult,
  type SubscriptionEntitlement,
  type SubscriptionProduct,
} from './subscriptionTypes.ts';
import {
  createFreeEntitlement,
  evaluateCachedEntitlement,
} from './entitlementEngine.ts';
import { SubscriptionRepository } from './subscriptionRepository.ts';

/**
 * Development & Automated Testing Mock Adapter ONLY (Section 9).
 * All simulated transactions are explicitly labeled `isSimulatedDevOnly: true`
 * and NEVER persisted as real purchases or accepted in production.
 */
export class MockSubscriptionAdapter implements ISubscriptionAdapter {
  public readonly backendName = 'dev-mock-subscription-adapter';
  public readonly isAvailable = true;
  public readonly isSimulatedDevAdapter = true;

  public products: SubscriptionProduct[] = [
    {
      productId: 'fitnessvision_pro_monthly',
      plan: SubscriptionPlan.PRO_MONTHLY,
      billingPeriod: 'MONTHLY',
      title: 'fitnessVision PRO Monthly (Simulated)',
      description: 'Simulated monthly development offering.',
      localizedPriceString: '$0.00 (Dev Mock)',
      currencyCode: 'USD',
    },
    {
      productId: 'fitnessvision_pro_annual',
      plan: SubscriptionPlan.PRO_ANNUAL,
      billingPeriod: 'ANNUAL',
      title: 'fitnessVision PRO Annual (Simulated)',
      description: 'Simulated annual development offering.',
      localizedPriceString: '$0.00 (Dev Mock)',
      currencyCode: 'USD',
    },
  ];

  public entitlementsByAccount = new Map<string, SubscriptionEntitlement>();
  public nextPurchaseOutcome: 'SUCCESS' | 'CANCELLED' | 'PENDING' | 'FAILED' =
    'SUCCESS';
  public delayMs = 0;

  private async maybeDelay() {
    if (this.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.delayMs));
    }
  }

  public async configureForAccount(): Promise<void> {
    await this.maybeDelay();
  }

  public async getOfferings() {
    await this.maybeDelay();
    return { ok: true, products: [...this.products] };
  }

  public async getEntitlement(accountId: string) {
    await this.maybeDelay();
    const existing =
      this.entitlementsByAccount.get(accountId) ??
      createFreeEntitlement(accountId);
    return { ok: true, entitlement: existing };
  }

  public async purchaseProduct(
    accountId: string,
    productId: string,
  ): Promise<PurchaseResult> {
    await this.maybeDelay();
    if (this.nextPurchaseOutcome === 'CANCELLED') {
      return {
        outcome: 'CANCELLED',
        entitlement: createFreeEntitlement(accountId),
        isSimulated: true,
      };
    }
    if (this.nextPurchaseOutcome === 'PENDING') {
      return {
        outcome: 'PENDING',
        entitlement: createFreeEntitlement(
          accountId,
          'pro',
          SubscriptionStatus.PENDING,
        ),
        isSimulated: true,
      };
    }
    if (this.nextPurchaseOutcome === 'FAILED') {
      return {
        outcome: 'FAILED',
        entitlement: createFreeEntitlement(accountId),
        isSimulated: true,
        error: 'Simulated store purchase failure.',
      };
    }

    const now = Date.now();
    const plan = productId.includes('annual')
      ? SubscriptionPlan.PRO_ANNUAL
      : SubscriptionPlan.PRO_MONTHLY;
    const ent: SubscriptionEntitlement = {
      entitlementId: 'pro',
      accountId,
      status: SubscriptionStatus.PREMIUM_ACTIVE,
      plan,
      isActive: true,
      productId,
      expiresAtMs: now + 30 * 86_400_000,
      verifiedAtMs: now,
      willRenew: true,
      managementUrl: 'https://play.google.com/store/account/subscriptions',
      isSimulatedDevOnly: true,
    };
    this.entitlementsByAccount.set(accountId, ent);
    return { outcome: 'SUCCESS', entitlement: ent, isSimulated: true };
  }

  public async restorePurchases(
    accountId: string,
  ): Promise<RestorePurchaseResult> {
    await this.maybeDelay();
    const ent = this.entitlementsByAccount.get(accountId);
    if (ent && ent.isActive) {
      return { outcome: 'RESTORED', entitlement: ent };
    }
    return {
      outcome: 'NOTHING_TO_RESTORE',
      entitlement: createFreeEntitlement(accountId),
    };
  }

  public async logOut(): Promise<void> {
    await this.maybeDelay();
  }
}

export class SubscriptionService {
  private readonly adapter: ISubscriptionAdapter;
  private readonly repository: SubscriptionRepository;
  private readonly isProduction: boolean;
  private readonly clock: () => number;

  private activeAccountId: string | null = null;
  private generation = 0;
  private inFlightPurchaseKey: string | null = null;

  constructor(options: {
    adapter: ISubscriptionAdapter;
    repository?: SubscriptionRepository;
    isProduction?: boolean;
    clock?: () => number;
  }) {
    this.adapter = options.adapter;
    this.repository = options.repository ?? new SubscriptionRepository();
    this.isProduction = options.isProduction ?? true;
    this.clock = options.clock ?? (() => Date.now());
  }

  public isAdapterAllowed(): boolean {
    if (this.isProduction && this.adapter.isSimulatedDevAdapter) {
      return false;
    }
    return this.adapter.isAvailable;
  }

  /**
   * Switches subscription identity to `accountId` (or clears on sign-out).
   * Discards any in-flight entitlement responses for the previous account.
   */
  public async switchAccount(
    nextAccountId: string | null,
  ): Promise<SubscriptionEntitlement> {
    const prevAccountId = this.activeAccountId;
    this.generation += 1;
    const gen = this.generation;
    this.activeAccountId = nextAccountId;
    this.inFlightPurchaseKey = null;

    if (prevAccountId && prevAccountId !== nextAccountId) {
      await this.repository.clearCachedEntitlement(prevAccountId);
      if (this.isAdapterAllowed()) {
        await this.adapter.logOut().catch(() => {});
      }
    }

    if (!nextAccountId) {
      return createFreeEntitlement(null);
    }

    const cached = await this.repository.loadCachedEntitlement(nextAccountId);
    if (!this.isAdapterAllowed()) {
      return createFreeEntitlement(
        nextAccountId,
        'pro',
        SubscriptionStatus.UNAVAILABLE,
      );
    }

    await this.adapter.configureForAccount(nextAccountId);
    if (this.generation !== gen || this.activeAccountId !== nextAccountId) {
      return createFreeEntitlement(this.activeAccountId);
    }

    const live = await this.refreshEntitlement(nextAccountId);
    return live ?? cached;
  }

  public async loadOfferings(): Promise<{
    ok: boolean;
    products: SubscriptionProduct[];
    error?: string;
  }> {
    if (!this.isAdapterAllowed()) {
      return {
        ok: false,
        products: [],
        error: 'Store billing is not configured in this build.',
      };
    }
    return this.adapter.getOfferings();
  }

  public async refreshEntitlement(
    accountId: string | null = this.activeAccountId,
  ): Promise<SubscriptionEntitlement | null> {
    if (!accountId) return createFreeEntitlement(null);
    const gen = this.generation;
    if (!this.isAdapterAllowed()) {
      return createFreeEntitlement(
        accountId,
        'pro',
        SubscriptionStatus.UNAVAILABLE,
      );
    }

    try {
      const res = await this.adapter.getEntitlement(accountId);
      if (this.generation !== gen || this.activeAccountId !== accountId) {
        return null; // Stale async response discarded!
      }
      if (!res.ok) {
        return this.repository.loadCachedEntitlement(accountId);
      }
      const evaluated = evaluateCachedEntitlement({
        cached: res.entitlement,
        expectedAccountId: accountId,
        nowMs: this.clock(),
        allowSimulatedInDev: !this.isProduction,
      });
      await this.repository.saveCachedEntitlement(accountId, evaluated);
      return evaluated;
    } catch {
      if (this.generation !== gen || this.activeAccountId !== accountId) {
        return null;
      }
      return this.repository.loadCachedEntitlement(accountId);
    }
  }

  public async purchase(productId: string): Promise<PurchaseResult> {
    const accountId = this.activeAccountId;
    if (!accountId) {
      return {
        outcome: 'REQUIRES_AUTH',
        entitlement: createFreeEntitlement(null),
        error: 'Please sign in to an account before subscribing.',
      };
    }
    if (!this.isAdapterAllowed()) {
      return {
        outcome: 'UNAVAILABLE',
        entitlement: createFreeEntitlement(
          accountId,
          'pro',
          SubscriptionStatus.UNAVAILABLE,
        ),
        error: 'Store billing is not configured in this build.',
      };
    }
    const lockKey = `${accountId}::${productId}`;
    if (this.inFlightPurchaseKey === lockKey) {
      return {
        outcome: 'PENDING',
        entitlement: createFreeEntitlement(
          accountId,
          'pro',
          SubscriptionStatus.PENDING,
        ),
        error: 'Purchase is already in progress.',
      };
    }

    const gen = this.generation;
    this.inFlightPurchaseKey = lockKey;
    try {
      const result = await this.adapter.purchaseProduct(accountId, productId);
      if (this.generation !== gen || this.activeAccountId !== accountId) {
        return {
          outcome: 'CANCELLED',
          entitlement: createFreeEntitlement(this.activeAccountId),
          error: 'Account changed during purchase.',
        };
      }
      if (result.outcome === 'SUCCESS') {
        await this.repository.saveCachedEntitlement(accountId, result.entitlement);
      }
      return result;
    } finally {
      if (this.inFlightPurchaseKey === lockKey) {
        this.inFlightPurchaseKey = null;
      }
    }
  }

  public async restore(): Promise<RestorePurchaseResult> {
    const accountId = this.activeAccountId;
    if (!accountId) {
      return {
        outcome: 'REQUIRES_AUTH',
        entitlement: createFreeEntitlement(null),
        error: 'Sign in to restore purchases linked to your account.',
      };
    }
    if (!this.isAdapterAllowed()) {
      return {
        outcome: 'UNAVAILABLE',
        entitlement: createFreeEntitlement(
          accountId,
          'pro',
          SubscriptionStatus.UNAVAILABLE,
        ),
        error: 'Store billing is not configured in this build.',
      };
    }
    const gen = this.generation;
    const result = await this.adapter.restorePurchases(accountId);
    if (this.generation !== gen || this.activeAccountId !== accountId) {
      return {
        outcome: 'FAILED',
        entitlement: createFreeEntitlement(this.activeAccountId),
        error: 'Account changed during restore.',
      };
    }
    if (result.outcome === 'RESTORED') {
      await this.repository.saveCachedEntitlement(accountId, result.entitlement);
    }
    return result;
  }
}
