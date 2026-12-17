/**
 * Deterministic Automated Test Suite for STEP 6.1.7:
 * Real-Time Voice Feedback Infrastructure.
 *
 * Uses an injectable MockSpeechProvider and deterministic clock — no native
 * `expo-speech` execution required in Node 22. Clearly distinguishes mocked
 * provider behavior from physical-device audio playback.
 */

import {
  FeedbackEngine,
  createDefaultFeedbackRegistry,
} from '../src/feedback/index.ts';
import {
  ExerciseId,
  FeedbackAvailabilityStatus,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
  type ExerciseFrameOutput,
} from '../src/types/exercise.ts';
import {
  FeedbackCategory,
  FeedbackPriority,
  FeedbackValidationStatus,
  type FeedbackMessage,
} from '../src/types/feedback.ts';
import {
  DEFAULT_VOICE_FEEDBACK_SETTINGS,
  RepetitionAnnouncementMode,
  VOICE_PREVIEW_PHRASE,
  VOICE_SETTINGS_STORAGE_KEY,
  sanitizeVoiceFeedbackSettings,
  type DeviceVoiceInfo,
} from '../src/types/voice.ts';
import { RestTimerStatus, WorkoutSessionStatus } from '../src/types/workout.ts';
import {
  SpeechController,
  VoiceFeedbackChannel,
  VoiceSettingsRepository,
  isLanguageSupportedForVoice,
  type SpeechProvider,
  type SpeechUtteranceOptions,
} from '../src/voice/index.ts';
import { InMemoryKeyValueStorage } from '../src/workouts/workoutStorage.ts';
import { WORKOUT_HISTORY_STORAGE_KEY } from '../src/workouts/workoutRepository.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual === expected) {
    passed += 1;
  } else {
    failed += 1;
    console.error(
      `FAIL: ${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`,
    );
  }
}

interface SpokenCall {
  text: string;
  options: SpeechUtteranceOptions;
}

class MockSpeechProvider implements SpeechProvider {
  public readonly providerName = 'mock-speech';
  public readonly supportsVolumeControl = true;
  public available = true;
  public voices: DeviceVoiceInfo[] = [
    { identifier: 'en-us-1', name: 'English US 1', language: 'en-US', isLocal: true },
    { identifier: 'en-gb-1', name: 'English UK 1', language: 'en-GB', isLocal: true },
  ];
  public calls: SpokenCall[] = [];
  public stopCount = 0;
  public throwOnSpeak = false;

  public isAvailable(): boolean {
    return this.available;
  }

  public speak(text: string, options: SpeechUtteranceOptions = {}): void {
    if (this.throwOnSpeak) {
      throw new Error('Simulated native TTS crash');
    }
    this.calls.push({ text, options });
    options.onStart?.();
  }

  public stop(): void {
    this.stopCount += 1;
  }

  public async getAvailableVoices(): Promise<DeviceVoiceInfo[]> {
    return [...this.voices];
  }

  public completeLatest(): void {
    const latest = this.calls[this.calls.length - 1];
    latest?.options.onDone?.();
  }
}

function makeFeedbackMessage(overrides: Partial<FeedbackMessage> = {}): FeedbackMessage {
  return {
    semanticId: 'tracking.lost',
    eventId: 'evt_1',
    ruleId: 'global.tracking_lost',
    exerciseId: null,
    title: 'Tracking Lost',
    message: 'Tracking lost. Reposition yourself to continue.',
    category: FeedbackCategory.TRACKING_STATUS,
    priority: FeedbackPriority.CRITICAL_TRACKING,
    timestampMs: 1000,
    expiresAtMs: null,
    minDisplayUntilMs: 1000,
    availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
    measurementAvailability: {},
    trackerGeneration: 1,
    workoutId: null,
    setId: null,
    isPersistentStatus: true,
    dependsOnLiveMeasurement: false,
    visualEligible: true,
    voiceEligible: true,
    validationStatus: FeedbackValidationStatus.OPERATIONAL,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Defaults, Enable/Disable, Unavailable Provider & Policy Gating
// ---------------------------------------------------------------------------

async function testDefaultsAndDeliveryGating(): Promise<void> {
  console.log('\n--- 1. Defaults, Provider Availability & Policy Gating ---');
  let now = 1000;
  const provider = new MockSpeechProvider();
  const controller = new SpeechController({ provider, clock: () => now });
  controller.setLiveContext({ scopeKey: 'squat:1', isLiveMeasurementReliable: true });
  const channel = new VoiceFeedbackChannel({ controller, clock: () => now });

  // Disabled by default
  assertEqual(controller.getSettings().enabled, false, 'Voice disabled by default');
  assertEqual(
    controller.getSettings().repetitionAnnouncementMode,
    RepetitionAnnouncementMode.EVERY_FIVE_REPS,
    'Default rep mode is EVERY_FIVE_REPS',
  );
  assertEqual(await channel.deliver(makeFeedbackMessage()), false, 'Suppresses delivery when disabled');
  assertEqual(provider.calls.length, 0, 'No speech spoken while disabled');

  // Enable voice -> valid message delivered
  controller.updateSettings({ enabled: true });
  const ok = await channel.deliver(makeFeedbackMessage({ eventId: 'evt_track_1' }));
  assertEqual(ok, true, 'Valid tracking message delivered when enabled');
  assertEqual(provider.calls.length, 1, 'Provider spoke once');
  assertEqual(provider.calls[0].text, 'Tracking lost.', 'Short actionable tracking phrase spoken');
  provider.completeLatest();

  // Duplicate event suppressed
  now += 10_000;
  assertEqual(
    await channel.deliver(makeFeedbackMessage({ eventId: 'evt_track_1' })),
    false,
    'Duplicate eventId suppressed',
  );

  // Voice-ineligible message suppressed
  assertEqual(
    await channel.deliver(
      makeFeedbackMessage({ eventId: 'evt_vis_only', voiceEligible: false }),
    ),
    false,
    'Voice-ineligible message suppressed',
  );

  // Unapproved corrective technique message rejected even if voiceEligible=true
  assertEqual(
    await channel.deliver(
      makeFeedbackMessage({
        eventId: 'evt_unapproved',
        category: FeedbackCategory.TECHNIQUE_CORRECTION,
        validationStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
        voiceEligible: true,
      }),
    ),
    false,
    'Unapproved corrective rule suppressed at voice channel',
  );

  // Speech provider unavailable
  provider.available = false;
  assertEqual(
    await channel.deliver(makeFeedbackMessage({ eventId: 'evt_unavail' })),
    false,
    'Unavailable provider rejects delivery safely',
  );
  provider.available = true;
}

// ---------------------------------------------------------------------------
// 2. Queue, Priority Interruption, Expiry, Watchdog & Stale Callbacks
// ---------------------------------------------------------------------------

function testQueuePriorityInterruptionAndWatchdog(): void {
  console.log('\n--- 2. Queue, Priority Interruption, Expiry, Watchdog & Callbacks ---');
  let now = 5000;
  const errors: Error[] = [];
  const provider = new MockSpeechProvider();
  const controller = new SpeechController({
    provider,
    clock: () => now,
    initialSettings: { enabled: true },
    timing: { maxPendingQueueSize: 3, watchdogTimeoutMs: 5000 },
    onError: (e) => errors.push(e),
  });
  controller.setLiveContext({ scopeKey: 'squat:1', isLiveMeasurementReliable: true });

  // Speak a low-priority rep announcement
  controller.enqueue({
    eventId: 'rep_1',
    semanticId: 'rep.count',
    text: '5',
    category: FeedbackCategory.MOVEMENT_EVENT,
    priority: FeedbackPriority.NEUTRAL_OBSERVATION,
    enqueuedAtMs: now,
    expiresAtMs: now + 1000,
    dependsOnLiveMeasurement: false,
    isRepetitionCount: true,
    scopeKey: 'squat:1',
  });
  assertEqual(provider.calls.length, 1, 'Rep 5 started speaking');
  const firstCall = provider.calls[0];

  // Higher-priority tracking-loss interrupts active rep announcement!
  controller.enqueue({
    eventId: 'track_lost_1',
    semanticId: 'tracking.lost',
    text: 'Tracking lost.',
    category: FeedbackCategory.TRACKING_STATUS,
    priority: FeedbackPriority.CRITICAL_TRACKING,
    enqueuedAtMs: now,
    expiresAtMs: now + 3000,
    dependsOnLiveMeasurement: false,
    scopeKey: 'squat:1',
  });
  assertEqual(provider.stopCount, 1, 'Higher-priority tracking loss called provider.stop()');
  assertEqual(provider.calls.length, 2, 'Tracking lost began speaking immediately');
  assertEqual(provider.calls[1].text, 'Tracking lost.', 'Active speech is now Tracking lost.');

  // Stale callback from interrupted utterance #1 MUST be ignored!
  firstCall.options.onDone?.();
  assertEqual(controller.getDiagnostics().isSpeaking, true, 'Stale onDone ignored; tracking lost still active');

  // Enqueue 2 rapid rep counts while tracking lost is speaking -> latest rep coalesces!
  controller.enqueue({
    eventId: 'rep_10',
    semanticId: 'rep.count',
    text: '10',
    category: FeedbackCategory.MOVEMENT_EVENT,
    priority: FeedbackPriority.NEUTRAL_OBSERVATION,
    enqueuedAtMs: now,
    expiresAtMs: now + 1000,
    dependsOnLiveMeasurement: false,
    isRepetitionCount: true,
    scopeKey: 'squat:1',
  });
  controller.enqueue({
    eventId: 'rep_15',
    semanticId: 'rep.count',
    text: '15',
    category: FeedbackCategory.MOVEMENT_EVENT,
    priority: FeedbackPriority.NEUTRAL_OBSERVATION,
    enqueuedAtMs: now,
    expiresAtMs: now + 1000,
    dependsOnLiveMeasurement: false,
    isRepetitionCount: true,
    scopeKey: 'squat:1',
  });
  assertEqual(controller.getDiagnostics().pendingCount, 1, 'Pending reps coalesced to latest count only');

  // Complete tracking lost -> speaks coalesced '15' (not '10')
  provider.completeLatest();
  assertEqual(provider.calls[2].text, '15', 'Coalesced latest rep 15 spoken');
  provider.completeLatest();

  // Expired message rejected immediately
  const expiredAccepted = controller.enqueue({
    eventId: 'old_msg',
    semanticId: 'workout.started',
    text: 'Workout started.',
    category: FeedbackCategory.WORKOUT_EVENT,
    priority: FeedbackPriority.WORKOUT_MILESTONE,
    enqueuedAtMs: now - 5000,
    expiresAtMs: now - 1,
    dependsOnLiveMeasurement: false,
    scopeKey: 'squat:1',
  });
  assertEqual(expiredAccepted, false, 'Expired message rejected');

  // Watchdog recovers when provider never invokes onDone
  controller.enqueue({
    eventId: 'hung_msg',
    semanticId: 'workout.set_started',
    text: 'Set 1 started.',
    category: FeedbackCategory.WORKOUT_EVENT,
    priority: FeedbackPriority.WORKOUT_MILESTONE,
    enqueuedAtMs: now,
    expiresAtMs: now + 5000,
    dependsOnLiveMeasurement: false,
    scopeKey: 'squat:1',
  });
  assertEqual(controller.getDiagnostics().isSpeaking, true, 'Hung utterance active');
  now += 6000;
  assertEqual(controller.checkWatchdog(), true, 'Watchdog recovered hung utterance');
  assertEqual(controller.getDiagnostics().isSpeaking, false, 'Controller unlocked after watchdog');

  // Measurement-dependent speech cancelled immediately when reliability drops
  controller.enqueue({
    eventId: 'live_dep',
    semanticId: 'live.obs',
    text: 'Observation',
    category: FeedbackCategory.MOVEMENT_EVENT,
    priority: FeedbackPriority.NEUTRAL_OBSERVATION,
    enqueuedAtMs: now,
    expiresAtMs: now + 3000,
    dependsOnLiveMeasurement: true,
    scopeKey: 'squat:1',
  });
  assertEqual(controller.getDiagnostics().isSpeaking, true, 'Measurement-dependent utterance active');
  controller.setLiveContext({ scopeKey: 'squat:1', isLiveMeasurementReliable: false });
  assertEqual(controller.getDiagnostics().isSpeaking, false, 'Cancelled when tracking became unreliable');

  // Provider error handled gracefully without throwing
  provider.throwOnSpeak = true;
  controller.enqueue({
    eventId: 'err_msg',
    semanticId: 'workout.paused',
    text: 'Workout paused.',
    category: FeedbackCategory.WORKOUT_EVENT,
    priority: FeedbackPriority.WORKOUT_MILESTONE,
    enqueuedAtMs: now,
    expiresAtMs: now + 5000,
    dependsOnLiveMeasurement: false,
    scopeKey: 'squat:1',
  });
  assertEqual(errors.length, 1, 'Provider error surfaced to onError callback cleanly');
  assertEqual(controller.getDiagnostics().isSpeaking, false, 'Controller remains healthy after error');
  provider.throwOnSpeak = false;

  // Test voice preview works even when coaching is disabled
  controller.updateSettings({ enabled: false });
  assertEqual(controller.speakPreview(VOICE_PREVIEW_PHRASE), true, 'Voice preview plays via SpeechController');
  assertEqual(provider.calls[provider.calls.length - 1].text, VOICE_PREVIEW_PHRASE, 'Preview phrase matches');
  provider.completeLatest();
}

// ---------------------------------------------------------------------------
// 3. Repetition Modes, Free vs Managed Workout & Rest Timer Announcements
// ---------------------------------------------------------------------------

function testRepetitionsAndRestAnnouncements(): void {
  console.log('\n--- 3. Repetition Modes & Rest Timer Announcements ---');
  let now = 20_000;
  const provider = new MockSpeechProvider();
  const controller = new SpeechController({
    provider,
    clock: () => now,
    initialSettings: {
      enabled: true,
      repetitionAnnouncementMode: RepetitionAnnouncementMode.EVERY_FIVE_REPS,
      countdownEnabled: true,
    },
  });
  controller.setLiveContext({ scopeKey: 'squat:1', isLiveMeasurementReliable: true });
  const channel = new VoiceFeedbackChannel({ controller, clock: () => now });

  // Free-tracking EVERY_FIVE_REPS: reps 1..4 silent, rep 5 spoken
  for (let r = 1; r <= 4; r++) {
    assertEqual(
      channel.announceRepetition({
        repCount: r,
        exerciseId: ExerciseId.SQUAT,
        trackerGeneration: 1,
        isWorkoutActive: false,
        workoutId: null,
        setId: null,
        workoutStatus: null,
        scopeKey: 'squat:1',
      }),
      false,
      `EVERY_FIVE_REPS silent on rep ${r}`,
    );
  }
  assertEqual(
    channel.announceRepetition({
      repCount: 5,
      exerciseId: ExerciseId.SQUAT,
      trackerGeneration: 1,
      isWorkoutActive: false,
      workoutId: null,
      setId: null,
      workoutStatus: null,
      scopeKey: 'squat:1',
    }),
    true,
    'EVERY_FIVE_REPS speaks on rep 5',
  );
  provider.completeLatest();

  // Managed workout: silent during RESTING / PAUSED, speaks during ACTIVE_SET in EVERY_REP mode
  controller.updateSettings({
    repetitionAnnouncementMode: RepetitionAnnouncementMode.EVERY_REP,
  });
  assertEqual(
    channel.announceRepetition({
      repCount: 1,
      exerciseId: ExerciseId.SQUAT,
      trackerGeneration: 1,
      isWorkoutActive: true,
      workoutId: 'w1',
      setId: 's1',
      workoutStatus: WorkoutSessionStatus.RESTING,
      scopeKey: 'squat:1',
    }),
    false,
    'Managed workout rep suppressed during RESTING',
  );
  assertEqual(
    channel.announceRepetition({
      repCount: 1,
      exerciseId: ExerciseId.SQUAT,
      trackerGeneration: 1,
      isWorkoutActive: true,
      workoutId: 'w1',
      setId: 's1',
      workoutStatus: WorkoutSessionStatus.ACTIVE_SET,
      scopeKey: 'squat:1',
    }),
    true,
    'EVERY_REP announces rep 1 during ACTIVE_SET',
  );
  provider.completeLatest();

  // Duplicate rep 1 suppressed
  assertEqual(
    channel.announceRepetition({
      repCount: 1,
      exerciseId: ExerciseId.SQUAT,
      trackerGeneration: 1,
      isWorkoutActive: true,
      workoutId: 'w1',
      setId: 's1',
      workoutStatus: WorkoutSessionStatus.ACTIVE_SET,
      scopeKey: 'squat:1',
    }),
    false,
    'Duplicate rep 1 suppressed',
  );

  // OFF mode suppresses all rep announcements
  controller.updateSettings({
    repetitionAnnouncementMode: RepetitionAnnouncementMode.OFF,
  });
  assertEqual(
    channel.announceRepetition({
      repCount: 2,
      exerciseId: ExerciseId.SQUAT,
      trackerGeneration: 1,
      isWorkoutActive: true,
      workoutId: 'w1',
      setId: 's1',
      workoutStatus: WorkoutSessionStatus.ACTIVE_SET,
      scopeKey: 'squat:1',
    }),
    false,
    'OFF mode suppresses rep announcements',
  );

  // Rest timer announcements: 10s, 3-2-1 countdown, completion (at most once), foreground skip
  assertEqual(
    channel.announceRestTimer({
      restSessionKey: 'w1:rest1',
      status: RestTimerStatus.RUNNING,
      remainingSec: 10,
      configuredDurationSec: 60,
      scopeKey: 'squat:1',
    }),
    true,
    '10 seconds remaining announced',
  );
  provider.completeLatest();

  // Foreground reconcile does NOT replay countdown tick
  assertEqual(
    channel.announceRestTimer({
      restSessionKey: 'w1:rest1',
      status: RestTimerStatus.RUNNING,
      remainingSec: 3,
      configuredDurationSec: 60,
      scopeKey: 'squat:1',
      isForegroundReconcile: true,
    }),
    false,
    'Foreground reconcile skips missed countdown tick',
  );

  // Normal 2s countdown announced
  assertEqual(
    channel.announceRestTimer({
      restSessionKey: 'w1:rest1',
      status: RestTimerStatus.RUNNING,
      remainingSec: 2,
      configuredDurationSec: 60,
      scopeKey: 'squat:1',
    }),
    true,
    'Countdown 2 announced',
  );
  provider.completeLatest();

  // Rest completed announced at most once
  assertEqual(
    channel.announceRestTimer({
      restSessionKey: 'w1:rest1',
      status: RestTimerStatus.COMPLETED,
      remainingSec: 0,
      configuredDurationSec: 60,
      scopeKey: 'squat:1',
    }),
    true,
    'Rest complete announced once',
  );
  provider.completeLatest();
  assertEqual(
    channel.announceRestTimer({
      restSessionKey: 'w1:rest1',
      status: RestTimerStatus.COMPLETED,
      remainingSec: 0,
      configuredDurationSec: 60,
      scopeKey: 'squat:1',
    }),
    false,
    'Duplicate rest complete suppressed',
  );

  // Background cancellation clears active & pending speech
  controller.cancelAll();
  assertEqual(controller.getDiagnostics().isSpeaking, false, 'Background cancelAll clears active speech');
}

// ---------------------------------------------------------------------------
// 4. Settings Validation, Persistence, Localization & Visual Feedback Intact
// ---------------------------------------------------------------------------

async function testSettingsPersistenceLocalizationAndVisualPreservation(): Promise<void> {
  console.log('\n--- 4. Settings Persistence, Localization & Visual Preservation ---');
  const storage = new InMemoryKeyValueStorage();
  await storage.setItem(WORKOUT_HISTORY_STORAGE_KEY, '{"preserved":true}');

  const repo = new VoiceSettingsRepository({ storage });

  // Validation & clamping
  const clamped = sanitizeVoiceFeedbackSettings(
    {
      enabled: true,
      speechRate: 99,
      pitch: -5,
      volume: 2.5,
      voiceIdentifier: 'removed-voice-id',
    },
    [{ identifier: 'en-us-1', name: 'US', language: 'en-US' }],
  );
  assertEqual(clamped.speechRate, 2.0, 'Speech rate clamped to max 2.0');
  assertEqual(clamped.pitch, 0.5, 'Pitch clamped to min 0.5');
  assertEqual(clamped.volume, 1.0, 'Volume clamped to max 1.0');
  assertEqual(clamped.voiceIdentifier, null, 'Removed voice identifier falls back to null');

  // Save & reload via a new repository instance
  const save1 = await repo.save(clamped);
  assert(save1.ok && !save1.skippedUnchanged, 'Voice settings saved');
  const saveDup = await repo.save(clamped);
  assert(saveDup.ok && saveDup.skippedUnchanged === true, 'Identical settings write skipped');

  const repo2 = new VoiceSettingsRepository({ storage });
  const loaded = await repo2.load();
  assert(loaded.ok && loaded.settings.enabled === true, 'Voice settings persisted across repository instances');
  assertEqual(
    await storage.getItem(WORKOUT_HISTORY_STORAGE_KEY),
    '{"preserved":true}',
    'Workout history key untouched by voice settings persistence',
  );

  // Corrupt JSON handled safely
  await storage.setItem(VOICE_SETTINGS_STORAGE_KEY, '{bad-json');
  const corrupt = await repo2.load();
  assert(!corrupt.ok && corrupt.corruptDataDetected === true, 'Corrupt voice settings JSON handled safely');
  assertEqual(corrupt.settings.enabled, DEFAULT_VOICE_FEEDBACK_SETTINGS.enabled, 'Falls back to default settings');

  // Localization policy: unimplemented language (si-LK) never falsely marked supported
  const siCheck = isLanguageSupportedForVoice('si-LK');
  assertEqual(siCheck.supported, false, 'Untranslated si-LK is not marked supported');
  assertEqual(siCheck.resolvedLanguage, 'en-US', 'Falls back to en-US cleanly');

  // Visual feedback remains fully operational when voice is disabled
  const engine = new FeedbackEngine({ registry: createDefaultFeedbackRegistry() });
  const visualRes = engine.evaluate({
    timestampMs: 1000,
    expectedExerciseId: ExerciseId.SQUAT,
    expectedTrackerGeneration: 1,
    output: null,
    outputTrackerGeneration: 1,
    isPersonDetected: false,
    isStale: false,
    selectedSide: null,
    workoutSession: null,
    workoutStatus: null,
  });
  assertEqual(
    visualRes.primaryMessage?.semanticId,
    'tracking.no_person',
    'Visual feedback remains active when voice is disabled',
  );
}

async function main(): Promise<void> {
  console.log('====================================================');
  console.log('STEP 6.1.7 — Real-Time Voice Feedback Tests');
  console.log('====================================================');

  await testDefaultsAndDeliveryGating();
  testQueuePriorityInterruptionAndWatchdog();
  testRepetitionsAndRestAnnouncements();
  await testSettingsPersistenceLocalizationAndVisualPreservation();

  console.log('\n====================================================');
  console.log(`Voice Feedback Tests Summary: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
