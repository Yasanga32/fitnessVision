/**
 * Public framework-independent exports for Real-Time Voice Feedback (STEP 6.1.7).
 *
 * NOTE: `expoSpeechProvider.ts` is deliberately NOT exported here so Node 22
 * test paths never import native `expo-speech` modules.
 */

export type { SpeechProvider, SpeechUtteranceOptions } from './speechProvider.ts';

export { SpeechController } from './speechController.ts';
export type {
  SpeechClock,
  SpeechControllerDiagnostics,
  SpeechControllerOptions,
  SpeechRequest,
} from './speechController.ts';

export { VoiceFeedbackChannel } from './voiceFeedbackChannel.ts';
export type {
  RepetitionVoiceInput,
  RestTimerVoiceInput,
  VoiceFeedbackChannelOptions,
} from './voiceFeedbackChannel.ts';

export { VoiceSettingsRepository } from './voiceSettingsRepository.ts';
export type {
  VoiceSettingsLoadResult,
  VoiceSettingsRepositoryOptions,
  VoiceSettingsSaveResult,
} from './voiceSettingsRepository.ts';

export {
  VOICE_LANGUAGE_CATALOG,
  formatSpokenFeedbackText,
  isLanguageSupportedForVoice,
  listSelectableLanguages,
} from './voiceLocalization.ts';
export type { VoiceLanguageDescriptor } from './voiceLocalization.ts';
