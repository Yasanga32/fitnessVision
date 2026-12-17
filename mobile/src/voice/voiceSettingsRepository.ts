/**
 * Versioned Local Persistence for Voice Feedback Settings (STEP 6.1.7, Task 12).
 *
 * Reuses the existing `KeyValueStorage` infrastructure under a separate key
 * (`fitnessVision.voiceSettings.v1`) so workout history and recovery snapshots
 * are never touched. Never calls `AsyncStorage.clear()`.
 */

import {
  DEFAULT_VOICE_FEEDBACK_SETTINGS,
  VOICE_SETTINGS_SCHEMA_VERSION,
  VOICE_SETTINGS_STORAGE_KEY,
  sanitizeVoiceFeedbackSettings,
  type DeviceVoiceInfo,
  type VoiceFeedbackSettings,
} from '../types/voice.ts';
import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';

export interface VoiceSettingsLoadResult {
  ok: boolean;
  settings: VoiceFeedbackSettings;
  corruptDataDetected?: boolean;
  error?: string;
}

export interface VoiceSettingsSaveResult {
  ok: boolean;
  skippedUnchanged?: boolean;
  error?: string;
}

export interface VoiceSettingsRepositoryOptions {
  storage?: KeyValueStorage;
}

export class VoiceSettingsRepository {
  private readonly storage: KeyValueStorage;
  private lastPersistedJson: string | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: VoiceSettingsRepositoryOptions = {}) {
    this.storage = options.storage ?? createDefaultWorkoutStorage();
  }

  public getStorageInfo(): { backendName: string; isPersistent: boolean } {
    return {
      backendName: this.storage.backendName,
      isPersistent: this.storage.isPersistent,
    };
  }

  public async load(
    availableVoices?: readonly DeviceVoiceInfo[],
  ): Promise<VoiceSettingsLoadResult> {
    try {
      const raw = await this.storage.getItem(VOICE_SETTINGS_STORAGE_KEY);
      if (raw === null || raw.trim().length === 0) {
        return {
          ok: true,
          settings: { ...DEFAULT_VOICE_FEEDBACK_SETTINGS },
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return {
          ok: false,
          settings: { ...DEFAULT_VOICE_FEEDBACK_SETTINGS },
          corruptDataDetected: true,
          error: 'Stored voice settings JSON is malformed.',
        };
      }

      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        return {
          ok: false,
          settings: { ...DEFAULT_VOICE_FEEDBACK_SETTINGS },
          corruptDataDetected: true,
          error: 'Stored voice settings root is not an object.',
        };
      }

      const record = parsed as Record<string, unknown>;
      if (
        record.schemaVersion !== undefined &&
        record.schemaVersion !== VOICE_SETTINGS_SCHEMA_VERSION
      ) {
        return {
          ok: false,
          settings: { ...DEFAULT_VOICE_FEEDBACK_SETTINGS },
          error: `Unsupported voice settings schema version: ${String(record.schemaVersion)}.`,
        };
      }

      const sanitized = sanitizeVoiceFeedbackSettings(record, availableVoices);
      this.lastPersistedJson = JSON.stringify(sanitized);
      return { ok: true, settings: sanitized };
    } catch (err) {
      return {
        ok: false,
        settings: { ...DEFAULT_VOICE_FEEDBACK_SETTINGS },
        error:
          err instanceof Error
            ? err.message
            : 'Failed to load voice settings.',
      };
    }
  }

  public save(
    settings: VoiceFeedbackSettings,
    availableVoices?: readonly DeviceVoiceInfo[],
  ): Promise<VoiceSettingsSaveResult> {
    const sanitized = sanitizeVoiceFeedbackSettings(settings, availableVoices);
    const serialized = JSON.stringify(sanitized);

    if (serialized === this.lastPersistedJson) {
      return Promise.resolve({ ok: true, skippedUnchanged: true });
    }

    const task = async (): Promise<VoiceSettingsSaveResult> => {
      try {
        await this.storage.setItem(VOICE_SETTINGS_STORAGE_KEY, serialized);
        this.lastPersistedJson = serialized;
        return { ok: true, skippedUnchanged: false };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to save voice settings.',
        };
      }
    };

    const next = this.writeQueue.then(task, task);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}
