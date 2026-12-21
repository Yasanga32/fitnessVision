/**
 * Automated Verification Suite — STEP 7.9: Subscription & Premium Architecture.
 *
 * Run with:
 *   node --experimental-strip-types __tests__/subscriptions.test.ts
 *
 * NOTE: Uses development-only `MockSubscriptionAdapter` and in-memory storage.
 * Live Google Play / App Store sandbox purchases and RevenueCat dashboard
 * verification are NOT simulated as live-verified here.
 */

import assert from 'node:assert/strict';

import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import {
  FeatureKey,
  SubscriptionPlan,
  SubscriptionStatus,
  type SubscriptionEntitlement,
} from '../src/subscriptions/subscriptionTypes.ts';
import {
  isForbiddenRevenueCatSecretKey,
  resolveSubscriptionConfig,
} from '../src/subscriptions/subscriptionConfig.ts';
import { evaluateFeatureAccess } from '../src/subscriptions/featureAccessPolicy.ts';
import {
  createFreeEntitlement,
  evaluateCachedEntitlement,
  MAX_OFFLINE_ENTITLEMENT_CACHE_MS,
} from '../src/subscriptions/entitlementEngine.ts';
import { SubscriptionRepository } from '../src/subscriptions/subscriptionRepository.ts';
import {
  MockSubscriptionAdapter,
  SubscriptionService,
} from '../src/subscriptions/subscriptionService.ts';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.message : err);
  }
}

async function main() {
  console.log('\nRunning STEP 7.9 Subscription & Premium Architecture tests...\n');

  // 1. Missing config & privileged secret-key rejection
  await runTest('1. Missing config degrades safely and rejects RevenueCat secret keys (sk_...)', () => {
    const empty = resolveSubscriptionConfig({});
    assert.equal(empty.isConfigured, false);
    assert.equal(empty.monetizationEnforcementEnabled, false);

    assert.equal(isForbiddenRevenueCatSecretKey('sk_live_secret123'), true);
    const rejected = resolveSubscriptionConfig({
      EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: 'sk_live_secret123',
      EXPO_PUBLIC_MONETIZATION_ENFORCEMENT: 'true',
    });
    assert.equal(rejected.isConfigured, false);
    assert.equal(rejected.monetizationEnforcementEnabled, false);
  });

  // 2. Feature access policy: enforcement disabled vs enabled, safety/privacy never restricted
  await runTest('2. Feature policy keeps safety/privacy/PRs always free and gates Premium only when enforced', () => {
    const freeEnt = createFreeEntitlement('user-A');

    // Enforcement disabled -> Premium feature still allowed during development
    const devDecision = evaluateFeatureAccess({
      featureKey: FeatureKey.ADVANCED_TRAINING_PLANS,
      entitlement: freeEnt,
      monetizationEnforcementEnabled: false,
    });
    assert.equal(devDecision.allowed, true);

    // Enforcement enabled -> Premium feature gated for Free user
    const enforcedFree = evaluateFeatureAccess({
      featureKey: FeatureKey.ADVANCED_TRAINING_PLANS,
      entitlement: freeEnt,
      monetizationEnforcementEnabled: true,
    });
    assert.equal(enforcedFree.allowed, false);

    // Safety, privacy, account deletion & personal records are NEVER restricted
    for (const key of [
      FeatureKey.SAFETY_AND_TRACKING_WARNINGS,
      FeatureKey.PRIVACY_AND_ACCOUNT_DELETION,
      FeatureKey.PERSONAL_RECORDS_ACCESS,
      FeatureKey.BASIC_CAMERA_READINESS,
    ]) {
      const dec = evaluateFeatureAccess({
        featureKey: key,
        entitlement: freeEnt,
        monetizationEnforcementEnabled: true,
      });
      assert.equal(dec.allowed, true);
      assert.equal(dec.neverRestrictable, true);
    }

    // Active verified Premium unlocks Premium features
    const activePro: SubscriptionEntitlement = {
      ...freeEnt,
      status: SubscriptionStatus.PREMIUM_ACTIVE,
      plan: SubscriptionPlan.PRO_ANNUAL,
      isActive: true,
      expiresAtMs: Date.now() + 86_400_000,
      verifiedAtMs: Date.now(),
    };
    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.DETAILED_HISTORICAL_TRENDS,
        entitlement: activePro,
        monetizationEnforcementEnabled: true,
      }).allowed,
      true,
    );
  });

  // 3. Offline entitlement expiry & bounded 72h TTL (never indefinite)
  await runTest('3. Offline entitlement engine enforces expiry and bounded 72h cache TTL', () => {
    const now = 1_000_000_000;
    const validCached: SubscriptionEntitlement = {
      entitlementId: 'pro',
      accountId: 'user-A',
      status: SubscriptionStatus.PREMIUM_ACTIVE,
      plan: SubscriptionPlan.PRO_MONTHLY,
      isActive: true,
      productId: 'fitnessvision_pro_monthly',
      expiresAtMs: now + 10 * 86_400_000,
      verifiedAtMs: now - 3_600_000,
      willRenew: true,
      managementUrl: null,
    };

    // Valid within 72h & not expired
    const okRes = evaluateCachedEntitlement({
      cached: validCached,
      expectedAccountId: 'user-A',
      nowMs: now,
    });
    assert.equal(okRes.status, SubscriptionStatus.PREMIUM_ACTIVE);
    assert.equal(okRes.isActive, true);

    // Expired timestamp -> PREMIUM_EXPIRED
    const expiredRes = evaluateCachedEntitlement({
      cached: validCached,
      expectedAccountId: 'user-A',
      nowMs: validCached.expiresAtMs! + 1,
    });
    assert.equal(expiredRes.status, SubscriptionStatus.PREMIUM_EXPIRED);
    assert.equal(expiredRes.isActive, false);

    // Stale cache > 72h -> UNKNOWN (never indefinite offline Premium)
    const staleRes = evaluateCachedEntitlement({
      cached: validCached,
      expectedAccountId: 'user-A',
      nowMs: validCached.verifiedAtMs! + MAX_OFFLINE_ENTITLEMENT_CACHE_MS + 1,
    });
    assert.equal(staleRes.status, SubscriptionStatus.UNKNOWN);
    assert.equal(staleRes.isActive, false);

    // Cross-account mismatch -> FREE
    const crossAccount = evaluateCachedEntitlement({
      cached: validCached,
      expectedAccountId: 'user-B',
      nowMs: now,
    });
    assert.equal(crossAccount.isActive, false);
  });

  // 4. Production mock-adapter isolation
  await runTest('4. Production mode strictly blocks MockSubscriptionAdapter and simulated entitlements', async () => {
    const mock = new MockSubscriptionAdapter();
    const prodService = new SubscriptionService({
      adapter: mock,
      repository: new SubscriptionRepository({ storage: new InMemoryKeyValueStorage() }),
      isProduction: true,
    });
    assert.equal(prodService.isAdapterAllowed(), false);

    await prodService.switchAccount('user-A');
    const purchase = await prodService.purchase('fitnessvision_pro_monthly');
    assert.equal(purchase.outcome, 'UNAVAILABLE');
    assert.equal(purchase.entitlement.isActive, false);

    // Simulated entitlement cannot unlock production Premium even if passed directly
    const fakeSim: SubscriptionEntitlement = {
      ...createFreeEntitlement('user-A'),
      status: SubscriptionStatus.PREMIUM_ACTIVE,
      isActive: true,
      isSimulatedDevOnly: true,
    };
    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.EXTENDED_COACHING_REPORTS,
        entitlement: fakeSim,
        monetizationEnforcementEnabled: true,
        allowSimulatedInDev: false,
      }).allowed,
      false,
    );
  });

  // 5. Dev mock purchase lifecycle: REQUIRES_AUTH, SUCCESS, CANCELLED, PENDING, RESTORE & duplicate guard
  await runTest('5. Dev purchase lifecycle handles auth gate, cancel, pending, restore, and duplicate guard', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repo = new SubscriptionRepository({ storage });
    const mock = new MockSubscriptionAdapter();
    const devService = new SubscriptionService({
      adapter: mock,
      repository: repo,
      isProduction: false,
    });

    // Guest purchase requires authentication
    const guestRes = await devService.purchase('fitnessvision_pro_monthly');
    assert.equal(guestRes.outcome, 'REQUIRES_AUTH');

    await devService.switchAccount('user-A');

    // Cancelled purchase
    mock.nextPurchaseOutcome = 'CANCELLED';
    assert.equal((await devService.purchase('fitnessvision_pro_monthly')).outcome, 'CANCELLED');

    // Pending purchase
    mock.nextPurchaseOutcome = 'PENDING';
    assert.equal((await devService.purchase('fitnessvision_pro_monthly')).outcome, 'PENDING');

    // Successful simulated purchase (must NOT be persisted as real purchase in repo)
    mock.nextPurchaseOutcome = 'SUCCESS';
    const ok = await devService.purchase('fitnessvision_pro_monthly');
    assert.equal(ok.outcome, 'SUCCESS');
    assert.equal(ok.isSimulated, true);
    const cachedAfterSim = await repo.loadCachedEntitlement('user-A');
    assert.equal(cachedAfterSim.isActive, false); // simulated never persisted!

    // Restore finds active entitlement
    const restored = await devService.restore();
    assert.equal(restored.outcome, 'RESTORED');

    // Duplicate concurrent purchase call blocked with PENDING
    mock.delayMs = 20;
    const [p1, p2] = await Promise.all([
      devService.purchase('fitnessvision_pro_annual'),
      devService.purchase('fitnessvision_pro_annual'),
    ]);
    assert.equal(p1.outcome, 'SUCCESS');
    assert.equal(p2.outcome, 'PENDING');
  });

  // 6. Account switching clears cache & discards stale async entitlement responses
  await runTest('6. Account switching clears previous cache and discards stale async responses', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repo = new SubscriptionRepository({ storage });
    const mock = new MockSubscriptionAdapter();
    mock.delayMs = 25;
    const service = new SubscriptionService({
      adapter: mock,
      repository: repo,
      isProduction: false,
    });

    await service.switchAccount('user-A');
    const inFlightRefresh = service.refreshEntitlement('user-A');
    await service.switchAccount('user-B');
    const staleResult = await inFlightRefresh;
    assert.equal(staleResult, null); // Stale response discarded!
  });

  console.log(`\nSTEP 7.9 Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
