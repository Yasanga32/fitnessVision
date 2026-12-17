/**
 * Extensible Voice Localization Catalog & Short Spoken Phrase Mapper (STEP 6.1.7, Task 13).
 *
 * - Currently provides complete English (`en-US`) operational phrases.
 * - Declares future locale slots (`si-LK`, `ta-IN`) with `hasTranslations: false`
 *   so the system never speaks English text with a Sinhala or Tamil voice and
 *   falsely presents it as translated feedback.
 */

import type { FeedbackMessage } from '../types/feedback.ts';
import type { DeviceVoiceInfo } from '../types/voice.ts';

export interface VoiceLanguageDescriptor {
  code: string;
  label: string;
  hasTranslations: boolean;
}

export const VOICE_LANGUAGE_CATALOG: readonly VoiceLanguageDescriptor[] = [
  { code: 'en-US', label: 'English (US)', hasTranslations: true },
  { code: 'en-GB', label: 'English (UK)', hasTranslations: true },
  { code: 'si-LK', label: 'Sinhala (Coming Soon)', hasTranslations: false },
  { code: 'ta-IN', label: 'Tamil (Coming Soon)', hasTranslations: false },
];

export function isLanguageSupportedForVoice(
  languageCode: string,
  availableVoices?: readonly DeviceVoiceInfo[],
): { supported: boolean; reason?: string; resolvedLanguage: string } {
  const normalized = languageCode.trim().toLowerCase();
  const entry = VOICE_LANGUAGE_CATALOG.find(
    (item) =>
      item.code.toLowerCase() === normalized ||
      item.code.toLowerCase().startsWith(normalized.split('-')[0] + '-'),
  );

  if (!entry || !entry.hasTranslations) {
    return {
      supported: false,
      reason: `Translations for '${languageCode}' are not available yet. Falling back to English.`,
      resolvedLanguage: 'en-US',
    };
  }

  if (availableVoices && availableVoices.length > 0) {
    const prefix = entry.code.toLowerCase().split('-')[0];
    const hasDeviceVoice = availableVoices.some((v) =>
      v.language.toLowerCase().startsWith(prefix),
    );
    if (!hasDeviceVoice) {
      return {
        supported: false,
        reason: `No compatible device voice found for '${entry.code}'.`,
        resolvedLanguage: entry.code,
      };
    }
  }

  return { supported: true, resolvedLanguage: entry.code };
}

export function listSelectableLanguages(
  availableVoices?: readonly DeviceVoiceInfo[],
): Array<VoiceLanguageDescriptor & { enabled: boolean }> {
  return VOICE_LANGUAGE_CATALOG.map((lang) => {
    const check = isLanguageSupportedForVoice(lang.code, availableVoices);
    return {
      ...lang,
      enabled: lang.hasTranslations && check.supported,
    };
  });
}

/**
 * Maps an operational `FeedbackMessage` into concise, actionable spoken text.
 * Never infers lighting/injury/fatigue or announces unvalidated technique advice.
 */
export function formatSpokenFeedbackText(message: FeedbackMessage): string {
  switch (message.semanticId) {
    case 'tracking.no_person':
      return 'Move into the camera frame.';
    case 'tracking.lost':
      return 'Tracking lost.';
    case 'tracking.stale':
      return 'Tracking paused.';
    case 'tracking.reacquired':
      return 'Tracking resumed.';
    case 'measurement.selected_side_unavailable':
      return message.title.includes('Arm')
        ? 'Selected arm is not clearly visible.'
        : 'Selected body side is not clearly visible.';
    case 'measurement.unavailable':
      return 'Required measurements are unavailable.';
    case 'camera.unsupported_view':
    case 'squat.torso_cannot_assess':
      return 'Side view recommended.';
    case 'push_up.position_not_recognized':
      return 'Push-up position not recognized.';
    case 'push_up.position_cannot_assess':
      return 'Push-up position cannot be assessed.';
    case 'workout.started':
      return 'Workout started.';
    case 'workout.set_started':
      return `${message.title}.`;
    case 'workout.target_reached':
      return 'Target repetitions reached.';
    case 'workout.set_completed':
      return 'Set completed.';
    case 'workout.rest_started':
      return message.message;
    case 'workout.rest_completed':
      return 'Rest complete. Ready for next set.';
    case 'workout.paused':
      return 'Workout paused.';
    case 'workout.resumed':
      return 'Workout resumed.';
    case 'workout.completed':
      return 'Workout completed.';
    default:
      return message.message || message.title;
  }
}
