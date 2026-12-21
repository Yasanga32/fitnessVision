/**
 * Account-Scoped Bounded Subscription Entitlement Cache Repository (STEP 7.9, Section 5).
 *
 * - Stores cached entitlements strictly under `.account.<accountId>`.
 * - Never persists simulated dev purchases as real purchases.
 * - Clears immediately on sign-out and recovers gracefully from corrupted JSON.
 */

import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  SUBSCRIPTION_SCHEMA_VERSION,
  SUBSCRIPTION_STORAGE_KEY,
  type SubscriptionEntitlement,
} from './subscriptionTypes.ts';
import {
  createFreeEntitlement,
  evaluateCachedEntitlement,
} from './entitlementEngine.ts';

interface CachedEntitlementEnvelope {
  schemaVersion: typeof SUBSCRIPTION_SCHEMA_VERSION;
  savedAtMs: number;
  entitlement: SubscriptionEntitlement;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class SubscriptionRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;

  constructor(options: { storage?: KeyValueStorage; clock?: () => number } = {}) {
    this.storage = options.storage ?? createDefaultWorkoutStorage();
    this.clock = options.clock ?? (() => Date.now());
  }

  private getKey(accountId: string): string {
    return `${SUBSCRIPTION_STORAGE_KEY}.account.${accountId}`;
  }

  public async loadCachedEntitlement(
    accountId: string | null,
  ): Promise<SubscriptionEntitlement> {
    if (!accountId) {
      return createFreeEntitlement(null);
    }
    try {
      const raw = await this.storage.getItem(this.getKey(accountId));
      if (!raw) return createFreeEntitlement(accountId);
      const parsed: unknown = JSON.parse(raw);
      if (
        !isRecord(parsed) ||
        parsed.schemaVersion !== SUBSCRIPTION_SCHEMA_VERSION ||
        !isRecord(parsed.entitlement)
      ) {
        await this.storage.removeItem(this.getKey(accountId));
        return createFreeEntitlement(accountId);
      }
      const ent = parsed.entitlement as unknown as SubscriptionEntitlement;
      return evaluateCachedEntitlement({
        cached: ent,
        expectedAccountId: accountId,
        nowMs: this.clock(),
        allowSimulatedInDev: false,
      });
    } catch {
      return createFreeEntitlement(accountId);
    }
  }

  public async saveCachedEntitlement(
    accountId: string,
    entitlement: SubscriptionEntitlement,
  ): Promise<void> {
    // Never persist simulated development test purchases as real entitlements
    if (entitlement.isSimulatedDevOnly) {
      return;
    }
    if (entitlement.accountId !== accountId) {
      return;
    }
    const envelope: CachedEntitlementEnvelope = {
      schemaVersion: SUBSCRIPTION_SCHEMA_VERSION,
      savedAtMs: this.clock(),
      entitlement,
    };
    await this.storage.setItem(this.getKey(accountId), JSON.stringify(envelope));
  }

  public async clearCachedEntitlement(accountId: string | null): Promise<void> {
    if (!accountId) return;
    try {
      await this.storage.removeItem(this.getKey(accountId));
    } catch {
      // Best-effort cleanup
    }
  }
}
