/**
 * Native RevenueCat SDK Adapter (`react-native-purchases@8.9.0`) (STEP 7.9, Section 3).
 *
 * Isolated from Node 22 unit tests. Gracefully handles missing public SDK keys
 * and unavailable native modules without crashing Guest Mode or offline workouts.
 */

import { Platform } from 'react-native';
import Purchases, {
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesPackage,
} from 'react-native-purchases';
import {
  SubscriptionPlan,
  SubscriptionStatus,
  type ISubscriptionAdapter,
  type PurchaseResult,
  type RestorePurchaseResult,
  type SubscriptionEntitlement,
  type SubscriptionProduct,
} from './subscriptionTypes';
import {
  resolveSubscriptionConfig,
  type SubscriptionConfig,
} from './subscriptionConfig';
import { createFreeEntitlement } from './entitlementEngine';

export class RevenueCatAdapter implements ISubscriptionAdapter {
  public readonly backendName = 'revenuecat-react-native-purchases';
  public readonly isSimulatedDevAdapter = false;
  private readonly config: SubscriptionConfig;
  private configured = false;
  private cachedPackages = new Map<string, PurchasesPackage>();

  constructor(config: SubscriptionConfig = resolveSubscriptionConfig()) {
    this.config = config;
  }

  private getPlatformApiKey(): string | null {
    if (Platform.OS === 'android') return this.config.androidPublicKey;
    if (Platform.OS === 'ios') return this.config.iosPublicKey;
    return null;
  }

  public get isAvailable(): boolean {
    return (
      this.config.isConfigured &&
      this.getPlatformApiKey() !== null &&
      (Platform.OS === 'android' || Platform.OS === 'ios')
    );
  }

  private mapCustomerInfo(
    accountId: string,
    info: CustomerInfo,
  ): SubscriptionEntitlement {
    const active = info.entitlements.active[this.config.entitlementId];
    if (active && active.isActive) {
      const expiresAtMs = active.expirationDate
        ? Date.parse(active.expirationDate)
        : null;
      const hasBillingIssue = Boolean(active.billingIssueDetectedAt);
      const plan =
        active.productIdentifier === this.config.annualProductId
          ? SubscriptionPlan.PRO_ANNUAL
          : SubscriptionPlan.PRO_MONTHLY;
      return {
        entitlementId: this.config.entitlementId,
        accountId,
        status: hasBillingIssue
          ? SubscriptionStatus.BILLING_ISSUE
          : SubscriptionStatus.PREMIUM_ACTIVE,
        plan,
        isActive: !hasBillingIssue,
        productId: active.productIdentifier,
        expiresAtMs:
          expiresAtMs !== null && Number.isFinite(expiresAtMs)
            ? expiresAtMs
            : null,
        verifiedAtMs: Date.now(),
        willRenew: active.willRenew,
        managementUrl: info.managementURL ?? null,
      };
    }

    const all = info.entitlements.all[this.config.entitlementId];
    if (all && !all.isActive) {
      return {
        ...createFreeEntitlement(
          accountId,
          this.config.entitlementId,
          SubscriptionStatus.PREMIUM_EXPIRED,
        ),
        productId: all.productIdentifier,
        expiresAtMs: all.expirationDate ? Date.parse(all.expirationDate) : null,
        verifiedAtMs: Date.now(),
        managementUrl: info.managementURL ?? null,
      };
    }

    return createFreeEntitlement(accountId, this.config.entitlementId);
  }

  public async configureForAccount(accountId: string | null): Promise<void> {
    const apiKey = this.getPlatformApiKey();
    if (!apiKey) return;
    if (!this.configured) {
      Purchases.configure({
        apiKey,
        appUserID: accountId ?? undefined,
      });
      this.configured = true;
    } else if (accountId) {
      await Purchases.logIn(accountId);
    }
  }

  public async getOfferings(): Promise<{
    ok: boolean;
    products: SubscriptionProduct[];
    error?: string;
  }> {
    if (!this.isAvailable) {
      return { ok: false, products: [], error: this.config.reason ?? 'Unavailable.' };
    }
    try {
      const offerings = await Purchases.getOfferings();
      const current = offerings.current;
      if (!current || current.availablePackages.length === 0) {
        return { ok: true, products: [] };
      }
      this.cachedPackages.clear();
      const products: SubscriptionProduct[] = current.availablePackages.map(
        (pkg) => {
          this.cachedPackages.set(pkg.product.identifier, pkg);
          const isAnnual =
            pkg.packageType === 'ANNUAL' ||
            pkg.product.identifier === this.config.annualProductId;
          return {
            productId: pkg.product.identifier,
            plan: isAnnual
              ? SubscriptionPlan.PRO_ANNUAL
              : SubscriptionPlan.PRO_MONTHLY,
            billingPeriod: isAnnual ? 'ANNUAL' : 'MONTHLY',
            title: pkg.product.title,
            description: pkg.product.description,
            localizedPriceString: pkg.product.priceString,
            currencyCode: pkg.product.currencyCode ?? null,
          };
        },
      );
      return { ok: true, products };
    } catch (err) {
      return {
        ok: false,
        products: [],
        error: err instanceof Error ? err.message : 'Unable to load store offerings.',
      };
    }
  }

  public async getEntitlement(accountId: string): Promise<{
    ok: boolean;
    entitlement: SubscriptionEntitlement;
    error?: string;
  }> {
    if (!this.isAvailable) {
      return {
        ok: false,
        entitlement: createFreeEntitlement(
          accountId,
          this.config.entitlementId,
          SubscriptionStatus.UNAVAILABLE,
        ),
        error: this.config.reason ?? 'Unavailable.',
      };
    }
    try {
      const info = await Purchases.getCustomerInfo();
      return { ok: true, entitlement: this.mapCustomerInfo(accountId, info) };
    } catch (err) {
      return {
        ok: false,
        entitlement: createFreeEntitlement(
          accountId,
          this.config.entitlementId,
          SubscriptionStatus.UNKNOWN,
        ),
        error: err instanceof Error ? err.message : 'Failed to fetch entitlement.',
      };
    }
  }

  public async purchaseProduct(
    accountId: string,
    productId: string,
  ): Promise<PurchaseResult> {
    if (!this.isAvailable) {
      return {
        outcome: 'UNAVAILABLE',
        entitlement: createFreeEntitlement(
          accountId,
          this.config.entitlementId,
          SubscriptionStatus.UNAVAILABLE,
        ),
        error: this.config.reason ?? 'Billing unavailable.',
      };
    }
    const pkg = this.cachedPackages.get(productId);
    if (!pkg) {
      return {
        outcome: 'UNAVAILABLE',
        entitlement: createFreeEntitlement(accountId, this.config.entitlementId),
        error: 'Selected product is currently unavailable from the store.',
      };
    }
    try {
      const { customerInfo } = await Purchases.purchasePackage(pkg);
      return {
        outcome: 'SUCCESS',
        entitlement: this.mapCustomerInfo(accountId, customerInfo),
      };
    } catch (err: unknown) {
      const rcErr = err as { code?: string; userCancelled?: boolean; message?: string };
      if (
        rcErr?.userCancelled ||
        rcErr?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
      ) {
        return {
          outcome: 'CANCELLED',
          entitlement: createFreeEntitlement(accountId, this.config.entitlementId),
        };
      }
      if (rcErr?.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
        return {
          outcome: 'PENDING',
          entitlement: createFreeEntitlement(
            accountId,
            this.config.entitlementId,
            SubscriptionStatus.PENDING,
          ),
          error: 'Payment is pending store confirmation.',
        };
      }
      return {
        outcome: 'FAILED',
        entitlement: createFreeEntitlement(accountId, this.config.entitlementId),
        error: rcErr?.message ?? 'Store purchase failed.',
      };
    }
  }

  public async restorePurchases(
    accountId: string,
  ): Promise<RestorePurchaseResult> {
    if (!this.isAvailable) {
      return {
        outcome: 'UNAVAILABLE',
        entitlement: createFreeEntitlement(
          accountId,
          this.config.entitlementId,
          SubscriptionStatus.UNAVAILABLE,
        ),
        error: this.config.reason ?? 'Billing unavailable.',
      };
    }
    try {
      const info = await Purchases.restorePurchases();
      const ent = this.mapCustomerInfo(accountId, info);
      return {
        outcome: ent.isActive ? 'RESTORED' : 'NOTHING_TO_RESTORE',
        entitlement: ent,
      };
    } catch (err) {
      return {
        outcome: 'FAILED',
        entitlement: createFreeEntitlement(accountId, this.config.entitlementId),
        error: err instanceof Error ? err.message : 'Restore failed.',
      };
    }
  }

  public async logOut(): Promise<void> {
    if (!this.configured) return;
    try {
      await Purchases.logOut();
    } catch {
      // Ignore if already anonymous
    }
  }
}
