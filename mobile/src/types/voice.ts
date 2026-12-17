/**
 * Strongly typed Voice Feedback Settings, Speech Provider & Queue Contracts (STEP 6.1.7).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for compatibility with
 * Node 22 `--experimental-strip-types`, TypeScript `tsc`, and Babel/Metro.
 */

export const VOICE_SETTINGS_SCHEMA_VERSION = 1 as const;
export const VOICE_SETTINGS_STORAGE_KEY = 'fitnessVision.voiceSettings.v1';
export const VOICE_PREVIEW_PHRASE =
  'Welcome to fitnessVision. Voice coaching is ready.';

export const RepetitionAnnouncementMode = {
  OFF: 'OFF',
  EVERY_REP: 'EVERY_REP',
  EVERY_FIVE_REPS: 'EVERY_FIVE_REPS',
} as const;

export type RepetitionAnnouncementMode =
  (typeof RepetitionAnnouncementMode)[keyof typeof RepetitionAnnouncementMode];

export interface DeviceVoiceInfo {
  identifier: string;
  name: string;
  language: string;
  quality?: string;
  /** True when the platform exposes reliable local/offline availability metadata. */
  isLocal?: boolean;
}

export interface VoiceFeedbackSettings {
  schemaVersion: number;
  enabled: boolean;
  repetitionAnnouncementMode: RepetitionAnnouncementMode;
  trackingGuidanceEnabled: boolean;
  workoutAnnouncementsEnabled: boolean;
  restAnnouncementsEnabled: boolean;
  countdownEnabled: boolean;
  language: string;
  voiceIdentifier: string | null;
  speechRate: number;
  pitch: number;
  volume: number;
}

export const VOICE_RATE_RANGE = { min: 0.5, max: 2.0 } as const;
export const VOICE_PITCH_RANGE = { min: 0.5, max: 2.0 } as const;
export const VOICE_VOLUME_RANGE = { min: 0.0, max: 1.0 } as const;

export const DEFAULT_VOICE_FEEDBACK_SETTINGS: VoiceFeedbackSettings = {
  schemaVersion: VOICE_SETTINGS_SCHEMA_VERSION,
  enabled: false,
  repetitionAnnouncementMode: RepetitionAnnouncementMode.EVERY_FIVE_REPS,
  trackingGuidanceEnabled: true,
  workoutAnnouncementsEnabled: true,
  restAnnouncementsEnabled: true,
  countdownEnabled: false,
  language: 'en-US',
  voiceIdentifier: null,
  speechRate: 1.0,
  pitch: 1.0,
  volume: 1.0,
};

export interface VoiceControllerTimingConfig {
  maxPendingQueueSize: number;
  trackingGuidanceCooldownMs: number;
  cameraGuidanceCooldownMs: number;
  maxRepPendingAgeMs: number;
  maxTrackingPendingAgeMs: number;
  maxMilestonePendingAgeMs: number;
  watchdogTimeoutMs: number;
}

export const DEFAULT_VOICE_TIMING_CONFIG: VoiceControllerTimingConfig = {
  maxPendingQueueSize: 3,
  trackingGuidanceCooldownMs: 6000,
  cameraGuidanceCooldownMs: 8000,
  maxRepPendingAgeMs: 1000,
  maxTrackingPendingAgeMs: 3000,
  maxMilestonePendingAgeMs: 5000,
  watchdogTimeoutMs: 8000,
};

const VALID_REP_MODES = new Set<string>(Object.values(RepetitionAnnouncementMode));

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value < min) return min;
  if (value > max) return max;
  return Math.round(value * 100) / 100;
}

/**
 * Validates and clamps arbitrary input into a safe `VoiceFeedbackSettings` object.
 * If `availableVoices` is provided and the configured `voiceIdentifier` is no
 * longer available on the device, falls back cleanly to `null` (system default).
 */
export function sanitizeVoiceFeedbackSettings(
  raw: unknown,
  availableVoices?: readonly DeviceVoiceInfo[],
): VoiceFeedbackSettings {
  const input =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const repMode =
    typeof input.repetitionAnnouncementMode === 'string' &&
    VALID_REP_MODES.has(input.repetitionAnnouncementMode)
      ? (input.repetitionAnnouncementMode as RepetitionAnnouncementMode)
      : DEFAULT_VOICE_FEEDBACK_SETTINGS.repetitionAnnouncementMode;

  const language =
    typeof input.language === 'string' && input.language.trim().length > 0
      ? input.language.trim()
      : DEFAULT_VOICE_FEEDBACK_SETTINGS.language;

  let voiceIdentifier: string | null =
    typeof input.voiceIdentifier === 'string' &&
    input.voiceIdentifier.trim().length > 0
      ? input.voiceIdentifier.trim()
      : null;

  if (
    voiceIdentifier !== null &&
    availableVoices &&
    availableVoices.length > 0 &&
    !availableVoices.some((v) => v.identifier === voiceIdentifier)
  ) {
    voiceIdentifier = null;
  }

  return {
    schemaVersion: VOICE_SETTINGS_SCHEMA_VERSION,
    enabled:
      typeof input.enabled === 'boolean'
        ? input.enabled
        : DEFAULT_VOICE_FEEDBACK_SETTINGS.enabled,
    repetitionAnnouncementMode: repMode,
    trackingGuidanceEnabled:
      typeof input.trackingGuidanceEnabled === 'boolean'
        ? input.trackingGuidanceEnabled
        : DEFAULT_VOICE_FEEDBACK_SETTINGS.trackingGuidanceEnabled,
    workoutAnnouncementsEnabled:
      typeof input.workoutAnnouncementsEnabled === 'boolean'
        ? input.workoutAnnouncementsEnabled
        : DEFAULT_VOICE_FEEDBACK_SETTINGS.workoutAnnouncementsEnabled,
    restAnnouncementsEnabled:
      typeof input.restAnnouncementsEnabled === 'boolean'
        ? input.restAnnouncementsEnabled
        : DEFAULT_VOICE_FEEDBACK_SETTINGS.restAnnouncementsEnabled,
    countdownEnabled:
      typeof input.countdownEnabled === 'boolean'
        ? input.countdownEnabled
        : DEFAULT_VOICE_FEEDBACK_SETTINGS.countdownEnabled,
    language,
    voiceIdentifier,
    speechRate: clampFinite(
      input.speechRate,
      VOICE_RATE_RANGE.min,
      VOICE_RATE_RANGE.max,
      DEFAULT_VOICE_FEEDBACK_SETTINGS.speechRate,
    ),
    pitch: clampFinite(
      input.pitch,
      VOICE_PITCH_RANGE.min,
      VOICE_PITCH_RANGE.max,
      DEFAULT_VOICE_FEEDBACK_SETTINGS.pitch,
    ),
    volume: clampFinite(
      input.volume,
      VOICE_VOLUME_RANGE.min,
      VOICE_VOLUME_RANGE.max,
      DEFAULT_VOICE_FEEDBACK_SETTINGS.volume,
    ),
  };
}
