# Real-Time Voice Feedback Infrastructure (STEP 6.1.7)

This document describes the on-device text-to-speech voice coaching layer built above the STEP 6.1.6 `FeedbackDeliveryChannel` and STEP 6.1.5 workout session management layers.

---

## 1. Installed Native Speech Dependency
- **Package**: `expo-speech@13.0.1` (installed via `npx expo install expo-speech` for Expo SDK `52.0.49` / React Native `0.76.6`).
- **Permissions**: Speech output only — does **not** request microphone permission or perform speech recognition.

---

## 2. Architecture Overview
- **Contracts & Settings**: `mobile/src/types/voice.ts`
- **Speech Provider Abstraction**:
  - `mobile/src/voice/speechProvider.ts` (framework-independent interface for Node 22 tests)
  - `mobile/src/voice/expoSpeechProvider.ts` (isolated native `expo-speech` wrapper)
- **Utterance Controller**: `mobile/src/voice/speechController.ts`
- **Voice Delivery Channel**: `mobile/src/voice/voiceFeedbackChannel.ts` (implements `FeedbackDeliveryChannel`)
- **Localization Catalog**: `mobile/src/voice/voiceLocalization.ts`
- **Settings Persistence**: `mobile/src/voice/voiceSettingsRepository.ts` (`fitnessVision.voiceSettings.v1`)
- **React Hook & UI**:
  - `mobile/src/hooks/useVoiceFeedback.ts`
  - `mobile/src/components/VoiceSettingsModal.tsx` (integrated into `mobile/App.tsx` with header quick mute/unmute button `🔊`/`🔇`)

---

## 3. Queueing, Priority Interruption & Cancellation
- **Single Active Utterance + Bounded Queue**: At most 1 active utterance and up to `3` pending utterances (`maxPendingQueueSize = 3`).
- **Priority Interruption**: Higher-priority tracking/measurement/camera guidance interrupts lower-priority repetition counts; repetition counts never interrupt tracking guidance.
- **Latest-Repetition Coalescing**: Rapidly accumulated rep counts coalesce to the newest eligible count instead of playing stale counts late.
- **Generation Token & Watchdog**: Each utterance carries a monotonic token so late `onDone`/`onStopped`/`onError` callbacks from interrupted speech are ignored. A `8000ms` watchdog recovers if a native TTS engine fails to invoke completion callbacks.
- **Freshness & Cancellation**: Speech is immediately cancelled on exercise switch, side switch, camera switch, tracker reset, tracking loss (for live measurement messages), workout pause/cancel, mute/disable, unmount, and app backgrounding.
- **Unapproved Corrective Gating**: `VoiceFeedbackChannel` rejects any `TECHNIQUE_CORRECTION` message unless `validationStatus === 'APPROVED'`.

---

## 4. Repetition, Workout & Rest Announcements
- **Repetition Modes**: `OFF`, `EVERY_REP`, `EVERY_FIVE_REPS` (default). Uses managed set rep count during active workouts (never during `RESTING`/`PAUSED`) and tracker rep count during free-tracking.
- **Workout Milestones**: Scoped to `(workoutId, setId)` with permanent deduplication so `target_reached` announces at most once per set.
- **Rest Timer**: Announces rest start, optional 10-second remaining notice, optional 3-2-1 countdown (`countdownEnabled`, off by default), and at-most-once rest completion. Skips missed countdown ticks on app foregrounding.

---

## 5. Settings Persistence & Localization
- Stored under `fitnessVision.voiceSettings.v1` using the existing `KeyValueStorage` infrastructure (AsyncStorage on Android/iOS, `web-local-storage` on web, in-memory fallback in tests). Never touches workout history keys or calls `AsyncStorage.clear()`.
- Default state: `enabled: false`, `repetitionAnnouncementMode: 'EVERY_FIVE_REPS'`, `language: 'en-US'`, `speechRate: 1.0`, `pitch: 1.0`, `volume: 1.0`.
- **Localization Policy**: English (`en-US`, `en-GB`) is enabled. Future locales (`si-LK`, `ta-IN`) are disabled until both message translations and compatible device voices exist.

---

## 6. Platform Limitations & Native Rebuild Requirements
- **Native Rebuild Required**: Because `expo-speech@13.0.1` adds native Android/iOS module code, rebuild development-client binaries (`npx expo run:android` / `npx expo run:ios` / EAS development build) before hardware testing.
- **Platform Notes**:
  - `expo-speech@13.0.1` `volume` option applies to Web; Android/iOS speech volume follows system media volume.
  - iOS silent switch, Android TTS engine availability, Bluetooth/headphone routing, and audio interruptions are governed by OS audio policies.
  - Voice coaching stops automatically on app backgrounding (no background audio service).

### Deferred Physical-Device Audio Validation Checklist
- [ ] Enable voice coaching, tap **Test Voice**, and confirm clear playback of `"Welcome to fitnessVision. Voice coaching is ready."`
- [ ] Perform 5 squats in `EVERY_FIVE_REPS` mode and verify only `"5"` is spoken; switch to `EVERY_REP` and verify every rep speaks without lag.
- [ ] Trigger tracking loss mid-rep and verify higher-priority `"Tracking lost."` interrupts rep speech without overlapping audio.
- [ ] Background the app during speech and verify playback stops immediately without replaying stale announcements on foregrounding.
- [ ] Force-kill and relaunch the app to verify voice settings persist across restarts without affecting workout history.
