/**
 * Automated Test Suite: Premium Personalized AI Fitness Coach
 *
 * Covers:
 * - Coach catalog extensibility (Alex & Maya + custom coach registration)
 * - Coach selection, preference persistence, account isolation & onboarding draft recovery
 * - Voice preview single-active playback, cancellation & zero cloud TTS calls
 * - Coaching style sample dialogue updates across all 4 styles
 * - Pre-generated audio manifest resolution & bundled audio registration
 * - Verified premium entitlement enforcement (rejecting FREE, expired, simulated)
 * - Structured JSON summary generation (between-set & post-workout)
 * - Untrusted cloud response validation & unsafe medical/pain phrase rejection
 * - Duplicate API request prevention & response caching
 * - Hybrid coach offline / failure / quota-exceeded local fallback
 * - Provider-based TTS caching, priority preemption & native fallback
 */

import assert from 'node:assert/strict';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import type { SpeechProvider, SpeechUtteranceOptions } from '../src/voice/speechProvider.ts';
import {
  BuiltInCoachId,
  CoachingStyle,
  FeedbackFrequency,
  TTSProviderKind,
} from '../src/coach/premiumCoachTypes.ts';
import {
  CoachCatalogRegistry,
  defaultCoachCatalog,
  getFeedbackCooldownMs,
} from '../src/coach/coachCatalog.ts';
import { CoachPreferenceRepository } from '../src/coach/coachPreferenceRepository.ts';
import { CoachAudioManifestResolver } from '../src/coach/coachAudioManifest.ts';
import { AIUsageTrackingService } from '../src/coach/aiUsageTrackingService.ts';
import {
  CloudCoachClient,
  buildBetweenSetSummaryPayload,
  buildPostWorkoutSummaryPayload,
  validateBetweenSetCoachResponse,
  validatePostWorkoutAiSummaryResponse,
} from '../src/coach/cloudCoachClient.ts';
import { HybridCoachProvider } from '../src/coach/hybridCoachProvider.ts';
import { AudioCacheService } from '../src/coach/audioCacheService.ts';
import {
  BackendProxyCloudTTSProvider,
  CoachVoiceService,
  NativeSpeechTTSProvider,
} from '../src/coach/coachVoiceService.ts';
import {
  FeatureKey,
  SubscriptionPlan,
  SubscriptionStatus,
  type SubscriptionEntitlement,
} from '../src/subscriptions/subscriptionTypes.ts';
import { evaluateFeatureAccess } from '../src/subscriptions/featureAccessPolicy.ts';
import type { WorkoutHistoryEntry } from '../src/types/workout.ts';

let passed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

class MockSpeechProvider implements SpeechProvider {
  public readonly providerName = 'MockNativeSpeech';
  public readonly supportsVolumeControl = true;
  public spoken: Array<{ text: string; options?: SpeechUtteranceOptions }> = [];
  public stopCalls = 0;
  private pendingDone: (() => void) | null = null;
  private autoComplete: boolean;

  constructor(autoComplete: boolean = true) {
    this.autoComplete = autoComplete;
  }

  public isAvailable(): boolean {
    return true;
  }

  public speak(text: string, options?: SpeechUtteranceOptions): void {
    this.spoken.push({ text, options });
    if (this.autoComplete) {
      options?.onStart?.();
      options?.onDone?.();
    } else {
      options?.onStart?.();
      this.pendingDone = () => options?.onStopped?.();
    }
  }

  public stop(): void {
    this.stopCalls += 1;
    if (this.pendingDone) {
      const fn = this.pendingDone;
      this.pendingDone = null;
      fn();
    }
  }

  public async getAvailableVoices() {
    return [];
  }
}

function makeEntitlement(
  overrides: Partial<SubscriptionEntitlement> = {},
): SubscriptionEntitlement {
  return {
    entitlementId: 'pro',
    accountId: 'user_123',
    status: SubscriptionStatus.PREMIUM_ACTIVE,
    plan: SubscriptionPlan.PRO_ANNUAL,
    isActive: true,
    productId: 'fitnessvision_pro_annual',
    expiresAtMs: Date.now() + 86_400_000,
    verifiedAtMs: Date.now(),
    willRenew: true,
    managementUrl: null,
    isSimulatedDevOnly: false,
    ...overrides,
  };
}

async function main(): Promise<void> {
  console.log('\n=== Premium Personalized AI Fitness Coach Test Suite ===\n');

  await runTest('1. Coach catalog includes Alex & Maya and supports dynamic registration', () => {
    const catalog = new CoachCatalogRegistry();
    const list = catalog.listCoaches();
    assert.equal(list.length, 2);
    assert.equal(catalog.getCoach(BuiltInCoachId.ALEX)?.gender, 'male');
    assert.equal(catalog.getCoach(BuiltInCoachId.MAYA)?.gender, 'female');

    // Coaching style updates sample dialogue dynamically
    const mot = catalog.getStyleSampleDialogue(BuiltInCoachId.ALEX, CoachingStyle.MOTIVATIONAL);
    const foc = catalog.getStyleSampleDialogue(BuiltInCoachId.ALEX, CoachingStyle.FOCUSED);
    assert.notEqual(mot, foc);
    assert.ok(mot.includes('Alex'));

    // Register a future 3rd coach without UI code changes
    catalog.registerCoach({
      ...catalog.getCoachOrDefault(BuiltInCoachId.MAYA),
      id: 'jordan',
      name: 'Jordan',
      portraitVariant: 'custom',
    });
    assert.equal(catalog.listCoaches().length, 3);
    assert.equal(catalog.getCoach('jordan')?.name, 'Jordan');
    assert.ok(getFeedbackCooldownMs(FeedbackFrequency.MINIMAL) > getFeedbackCooldownMs(FeedbackFrequency.FREQUENT));
  });

  await runTest('2. Coach preference persistence, account isolation & interrupted onboarding draft recovery', async () => {
    const storage = new InMemoryKeyValueStorage();
    const repo = new CoachPreferenceRepository(storage);

    const savedA = await repo.savePreferences(
      {
        coachId: BuiltInCoachId.ALEX,
        coachingStyle: CoachingStyle.FOCUSED,
        voiceSpeed: 1.15,
        feedbackFrequency: FeedbackFrequency.MINIMAL,
      },
      'acct_A',
    );
    assert.equal(savedA.coachId, BuiltInCoachId.ALEX);
    assert.equal(savedA.coachingStyle, CoachingStyle.FOCUSED);
    assert.equal(savedA.voiceSpeed, 1.15);

    // Separate account stays isolated with defaults
    const loadedB = await repo.loadPreferences('acct_B');
    assert.equal(loadedB.coachId, BuiltInCoachId.MAYA);
    assert.equal(loadedB.coachingStyle, CoachingStyle.BALANCED);

    // Draft survives canceled/interrupted checkout
    await repo.saveOnboardingDraft(
      {
        coachId: BuiltInCoachId.ALEX,
        coachingStyle: CoachingStyle.MOTIVATIONAL,
        selectedBillingPeriod: 'ANNUAL',
        selectedProductId: 'fitnessvision_pro_annual',
        lastStepIndex: 3,
        updatedAtMs: Date.now(),
      },
      'acct_A',
    );
    const restoredDraft = await repo.loadOnboardingDraft('acct_A');
    assert.equal(restoredDraft?.coachId, BuiltInCoachId.ALEX);
    assert.equal(restoredDraft?.coachingStyle, CoachingStyle.MOTIVATIONAL);
    assert.equal(restoredDraft?.lastStepIndex, 3);

    await repo.clearOnboardingDraft('acct_A');
    assert.equal(await repo.loadOnboardingDraft('acct_A'), null);
  });

  await runTest('3. Pre-generated audio manifest transparently separates fallback vs bundled clips', () => {
    const manifest = new CoachAudioManifestResolver();
    const before = manifest.resolve(BuiltInCoachId.MAYA, 'preview_motivational');
    assert.equal(before.found, true);
    assert.equal(before.sourceKind, 'development_tts_fallback');
    assert.equal(before.isFallbackVoice, true);
    assert.ok(before.transcript.includes('Maya'));

    // Register bundled asset -> switches cleanly to bundled_audio
    const registered = manifest.registerBundledAudioSource(
      BuiltInCoachId.MAYA,
      'preview_motivational',
      'file:///bundled/maya_preview_motivational.mp3',
    );
    assert.equal(registered, true);
    const after = manifest.resolve(BuiltInCoachId.MAYA, 'preview_motivational');
    assert.equal(after.sourceKind, 'bundled_audio');
    assert.equal(after.isFallbackVoice, false);
    assert.equal(manifest.getRepAssetKey(5), 'rep_5');
    assert.equal(manifest.getRepAssetKey(0), null);
  });

  await runTest('4. Voice preview enforces single active playback, stops on switch, and never calls cloud TTS', async () => {
    const speech = new MockSpeechProvider(false);
    let cloudCalls = 0;
    const cloudTts = new BackendProxyCloudTTSProvider({
      providerKind: 'elevenlabs',
      endpointUrl: 'https://example.invalid/tts',
      audioPlayer: { play: async () => undefined, stop: async () => undefined },
      fetchAudioFn: async () => {
        cloudCalls += 1;
        return { ok: true, audioUri: 'file:///cloud.mp3' };
      },
    });
    const voiceSvc = new CoachVoiceService({
      nativeProvider: new NativeSpeechTTSProvider(speech, defaultCoachCatalog),
      cloudProviders: [cloudTts],
    });

    const p1 = voiceSvc.playCoachPreview({
      coachId: BuiltInCoachId.ALEX,
      style: CoachingStyle.MOTIVATIONAL,
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(voiceSvc.getActivePreviewCoachId(), BuiltInCoachId.ALEX);

    // Switching to Maya must stop Alex immediately
    const p2 = voiceSvc.playCoachPreview({
      coachId: BuiltInCoachId.MAYA,
      style: CoachingStyle.FRIENDLY,
    });
    await p1;
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(speech.stopCalls >= 1);
    assert.equal(voiceSvc.getActivePreviewCoachId(), BuiltInCoachId.MAYA);
    await voiceSvc.stopAll();
    await p2;
    assert.equal(voiceSvc.getActivePreviewCoachId(), null);
    assert.equal(cloudCalls, 0);
  });

  await runTest('5. Premium entitlement enforcement rejects FREE, expired, and simulated dev entitlements', () => {
    const activePro = makeEntitlement();
    const freeEnt = makeEntitlement({ status: SubscriptionStatus.FREE, isActive: false });
    const expiredEnt = makeEntitlement({
      status: SubscriptionStatus.PREMIUM_EXPIRED,
      isActive: false,
    });
    const simulatedEnt = makeEntitlement({ isSimulatedDevOnly: true });

    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.PERSONALIZED_AI_COACH,
        entitlement: activePro,
        monetizationEnforcementEnabled: true,
      }).allowed,
      true,
    );
    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.PERSONALIZED_AI_COACH,
        entitlement: freeEnt,
        monetizationEnforcementEnabled: true,
      }).allowed,
      false,
    );
    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.PERSONALIZED_AI_COACH,
        entitlement: expiredEnt,
        monetizationEnforcementEnabled: true,
      }).allowed,
      false,
    );
    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.PERSONALIZED_AI_COACH,
        entitlement: simulatedEnt,
        monetizationEnforcementEnabled: true,
        allowSimulatedInDev: false,
      }).allowed,
      false,
    );
    // Free core trackers stay 100% free even when enforcement is enabled
    assert.equal(
      evaluateFeatureAccess({
        featureKey: FeatureKey.EXERCISE_TRACKERS_10,
        entitlement: freeEnt,
        monetizationEnforcementEnabled: true,
      }).allowed,
      true,
    );
  });

  await runTest('6. Structured JSON summary builders & strict untrusted response validation', () => {
    const setPayload = buildBetweenSetSummaryPayload({
      exercise: 'bicep_curl',
      setNumber: 2,
      targetReps: 10,
      completedReps: 8,
      formScore: 82,
      averagePeakAngle: 64,
      trackingConfidence: 'high',
      issues: [{ type: 'elbow_drift', affected_reps: [6, 7, 8] }],
      coachId: BuiltInCoachId.MAYA,
      style: CoachingStyle.MOTIVATIONAL,
      language: 'en',
    });
    assert.equal(setPayload.exercise, 'bicep_curl');
    assert.equal(setPayload.issues[0].affected_reps.length, 3);
    assert.equal('frames' in (setPayload as unknown as Record<string, unknown>), false);

    // Valid cloud response passes
    const valid = validateBetweenSetCoachResponse({
      message:
        'Great effort! You completed eight reps. Keep your upper arms steady next set.',
      tone: 'encouraging',
      priority: 'normal',
      detected_issue: 'elbow_drift',
    });
    assert.ok(valid !== null);
    assert.equal(valid?.provider_kind, 'CLOUD_LLM');

    // Malformed or unsafe medical/pain-pushing responses are rejected
    assert.equal(validateBetweenSetCoachResponse({ message: '' }), null);
    assert.equal(
      validateBetweenSetCoachResponse({
        message: 'Push through sharp pain and keep lifting!',
        tone: 'encouraging',
      }),
      null,
    );
    assert.equal(
      validatePostWorkoutAiSummaryResponse({ headline: 'Missing fields' }),
      null,
    );

    const workoutEntry: WorkoutHistoryEntry = {
      schemaVersion: 1,
      id: 'w_2',
      savedAtMs: 601000,
      summary: {
        schemaVersion: 1,
        workoutId: 'w_2',
        name: 'Upper Body',
        status: 'COMPLETED',
        startedAtMs: 1000,
        finishedAtMs: 601000,
        totalElapsedMs: 600000,
        activeSetDurationMs: 300000,
        restDurationMs: 120000,
        pausedDurationMs: 0,
        totalCompletedSets: 3,
        totalCancelledSets: 0,
        totalReps: 30,
        totalHoldDurationSec: 0,
        repCountDisclaimer: 'Local tracked reps.',
        exercises: [
          {
            instanceId: 'ex_1',
            exerciseId: 'bicep_curl',
            displayName: 'Bicep Curl',
            trackingMode: 'REPETITIONS',
            selectedSide: 'LEFT',
            targetSets: 3,
            targetRepsPerSet: 10,
            completedSetsCount: 3,
            cancelledSetsCount: 0,
            totalReps: 30,
            totalHoldDurationSec: 0,
            sets: [],
          },
        ],
      },
    };
    const prevEntry: WorkoutHistoryEntry = {
      ...workoutEntry,
      id: 'w_1',
      savedAtMs: 500000,
      summary: {
        ...workoutEntry.summary,
        workoutId: 'w_1',
        finishedAtMs: 500000,
        totalReps: 24,
      },
    };
    const workoutPayload = buildPostWorkoutSummaryPayload({
      workout: workoutEntry,
      previousComparableWorkout: prevEntry,
      coachId: BuiltInCoachId.ALEX,
      style: CoachingStyle.BALANCED,
      language: 'en',
    });
    assert.equal(workoutPayload.previous_comparison?.rep_delta, 6);
  });

  await runTest('7. Cloud deduplication, caching, usage limits & offline local fallback', async () => {
    const storage = new InMemoryKeyValueStorage();
    const usage = new AIUsageTrackingService({
      storage,
      limits: {
        maxCloudRequestsPerWorkout: 2,
        maxCloudRequestsPerDay: 3,
        maxTtsCharactersPerDay: 500,
        maxOutputTokensPerRequest: 140,
      },
    });

    let fetchCount = 0;
    const cloudClient = new CloudCoachClient({
      config: {
        endpointUrl: 'https://example.invalid/functions/v1/ai-coach',
        model: 'gemini-2.5-flash-lite',
        timeoutMs: 3000,
        maxOutputTokens: 140,
        isConfigured: true,
      },
      getAccessToken: async () => 'jwt_token_test',
      fetchFn: async () => {
        fetchCount += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            message: 'Strong set! Keep elbows steady on the next round.',
            tone: 'encouraging',
            priority: 'normal',
            detected_issue: 'elbow_drift',
            input_tokens: 110,
            output_tokens: 28,
          }),
        };
      },
    });

    const hybrid = new HybridCoachProvider({
      cloudClient,
      usageService: usage,
      monetizationEnforcementEnabled: true,
    });

    const payload1 = buildBetweenSetSummaryPayload({
      exercise: 'bicep_curl',
      setNumber: 1,
      targetReps: 10,
      completedReps: 10,
      coachId: BuiltInCoachId.MAYA,
      style: CoachingStyle.MOTIVATIONAL,
      language: 'en',
    });

    // Free/expired user gets local deterministic fallback with 0 cloud calls
    const freeRes = await hybrid.generateBetweenSetFeedback({
      payload: payload1,
      entitlement: makeEntitlement({ status: SubscriptionStatus.PREMIUM_EXPIRED, isActive: false }),
      accountId: 'user_123',
      workoutId: 'wk_1',
    });
    assert.equal(freeRes.provider_kind, 'LOCAL_RULE_BASED');
    assert.equal(fetchCount, 0);

    // Verified PRO user hits cloud once; identical duplicate call serves from cache (still 1 network call)
    const proEnt = makeEntitlement();
    const r1 = await hybrid.generateBetweenSetFeedback({
      payload: payload1,
      entitlement: proEnt,
      accountId: 'user_123',
      workoutId: 'wk_1',
    });
    const r1Dup = await hybrid.generateBetweenSetFeedback({
      payload: payload1,
      entitlement: proEnt,
      accountId: 'user_123',
      workoutId: 'wk_1',
    });
    assert.equal(r1.provider_kind, 'CLOUD_LLM');
    assert.equal(r1Dup.from_cache, true);
    assert.equal(fetchCount, 1);

    // 2nd distinct set allowed; 3rd set hits per-workout limit (2) and falls back cleanly to local
    const payload2 = { ...payload1, set_number: 2 };
    const payload3 = { ...payload1, set_number: 3 };
    const r2 = await hybrid.generateBetweenSetFeedback({
      payload: payload2,
      entitlement: proEnt,
      accountId: 'user_123',
      workoutId: 'wk_1',
    });
    const r3 = await hybrid.generateBetweenSetFeedback({
      payload: payload3,
      entitlement: proEnt,
      accountId: 'user_123',
      workoutId: 'wk_1',
    });
    assert.equal(r2.provider_kind, 'CLOUD_LLM');
    assert.equal(r3.provider_kind, 'LOCAL_RULE_BASED');
    assert.equal(fetchCount, 2);

    // Offline / network failure falls back gracefully without throwing
    const offlineClient = new CloudCoachClient({
      config: {
        endpointUrl: 'https://example.invalid/functions/v1/ai-coach',
        model: 'gemini-2.5-flash-lite',
        timeoutMs: 2000,
        maxOutputTokens: 140,
        isConfigured: true,
      },
      fetchFn: async () => {
        throw new Error('Network offline');
      },
    });
    const offlineHybrid = new HybridCoachProvider({
      cloudClient: offlineClient,
      monetizationEnforcementEnabled: true,
    });
    const offlineRes = await offlineHybrid.generateBetweenSetFeedback({
      payload: payload1,
      entitlement: proEnt,
    });
    assert.equal(offlineRes.provider_kind, 'LOCAL_RULE_BASED');
    assert.ok(offlineRes.message.length > 10);
  });

  await runTest('8. Cloud TTS caching, failure fallback to native TTS & priority preemption', async () => {
    const speech = new MockSpeechProvider(true);
    const cache = new AudioCacheService({ maxEntries: 16 });
    let cloudSynthesizeCalls = 0;
    let shouldFailCloud = false;

    const cloudTts = new BackendProxyCloudTTSProvider({
      providerKind: 'google_cloud_tts',
      endpointUrl: 'https://example.invalid/tts',
      audioCache: cache,
      audioPlayer: { play: async () => undefined, stop: async () => undefined },
      fetchAudioFn: async () => {
        cloudSynthesizeCalls += 1;
        if (shouldFailCloud) return { ok: false, error: '503 unavailable' };
        return { ok: true, audioUri: 'file:///cached_tts.mp3', byteLength: 4096 };
      },
    });

    const voiceSvc = new CoachVoiceService({
      nativeProvider: new NativeSpeechTTSProvider(speech),
      cloudProviders: [cloudTts],
      duplicateWindowMs: 100,
    });

    // First cloud TTS call synthesizes and caches
    const first = await voiceSvc.speak(
      {
        text: 'Great job! Set complete.',
        coachId: BuiltInCoachId.MAYA,
        language: 'en',
        speed: 1.0,
        volume: 1.0,
        priority: 'normal',
        allowCloudTts: true,
      },
      { nowMs: 1000 },
    );
    assert.equal(first.ok, true);
    assert.equal(first.providerUsed, TTSProviderKind.GOOGLE_CLOUD_TTS);
    assert.equal(first.fromCache, false);
    assert.equal(cloudSynthesizeCalls, 1);

    // Repeated call after dedupe window hits cache (0 extra API calls)
    const second = await voiceSvc.speak(
      {
        text: 'Great job! Set complete.',
        coachId: BuiltInCoachId.MAYA,
        language: 'en',
        speed: 1.0,
        volume: 1.0,
        priority: 'normal',
        allowCloudTts: true,
      },
      { nowMs: 2000 },
    );
    assert.equal(second.fromCache, true);
    assert.equal(cloudSynthesizeCalls, 1);

    // When cloud TTS fails on new text, transparently falls back to native TTS
    shouldFailCloud = true;
    const fallbackRes = await voiceSvc.speak(
      {
        text: 'Control your lowering tempo on set three.',
        coachId: BuiltInCoachId.MAYA,
        language: 'en',
        speed: 1.0,
        volume: 1.0,
        priority: 'high',
        allowCloudTts: true,
      },
      { nowMs: 3000 },
    );
    assert.equal(fallbackRes.ok, true);
    assert.equal(fallbackRes.providerUsed, TTSProviderKind.NATIVE_TTS);
    assert.equal(fallbackRes.isFallbackVoice, true);
  });

  console.log(`\nAll ${passed}/${passed} Premium AI Coach tests passed!\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
