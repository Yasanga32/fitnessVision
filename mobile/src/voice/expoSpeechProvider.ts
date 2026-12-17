/**
 * Native Expo Speech implementation of `SpeechProvider` (STEP 6.1.7, Task 3).
 *
 * Uses `expo-speech@13.0.1` for Android/iOS/Web text-to-speech output only.
 * Never requests microphone permissions and never crashes tracking or workout
 * sessions if the native TTS module is unavailable or fails.
 *
 * IMPORTANT: Only import from React Native hooks/UI (`useVoiceFeedback.ts` /
 * `App.tsx`) — never from framework-independent Node 22 test paths.
 */

import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import type { DeviceVoiceInfo } from '../types/voice';
import type { SpeechProvider, SpeechUtteranceOptions } from './speechProvider';

export class ExpoSpeechProvider implements SpeechProvider {
  public readonly providerName = 'expo-speech';
  /** `expo-speech@13.0.1` supports `volume` on web; Android/iOS use device media volume. */
  public readonly supportsVolumeControl = Platform.OS === 'web';

  public isAvailable(): boolean {
    try {
      return (
        typeof Speech !== 'undefined' &&
        typeof Speech.speak === 'function' &&
        typeof Speech.stop === 'function'
      );
    } catch {
      return false;
    }
  }

  public speak(text: string, options: SpeechUtteranceOptions = {}): void {
    if (!this.isAvailable()) {
      options.onError?.(
        new Error('Native expo-speech module is unavailable in this build.'),
      );
      return;
    }

    try {
      const speechOpts: Speech.SpeechOptions = {
        language: options.language,
        voice: options.voiceIdentifier ?? undefined,
        rate: options.rate,
        pitch: options.pitch,
        volume: this.supportsVolumeControl ? options.volume : undefined,
        onStart: () => {
          options.onStart?.();
        },
        onDone: () => {
          options.onDone?.();
        },
        onStopped: () => {
          options.onStopped?.();
        },
        onError: (err: Error) => {
          options.onError?.(
            err instanceof Error ? err : new Error(String(err)),
          );
        },
      };

      Speech.speak(text, speechOpts);
    } catch (err) {
      options.onError?.(
        err instanceof Error ? err : new Error('Failed to invoke Speech.speak.'),
      );
    }
  }

  public async stop(): Promise<void> {
    if (!this.isAvailable()) {
      return;
    }
    try {
      await Speech.stop();
    } catch {
      // Ignore stop failures so tracking and workout management are never impacted.
    }
  }

  public async getAvailableVoices(): Promise<DeviceVoiceInfo[]> {
    if (!this.isAvailable() || typeof Speech.getAvailableVoicesAsync !== 'function') {
      return [];
    }
    try {
      const voices = await Speech.getAvailableVoicesAsync();
      if (!Array.isArray(voices)) {
        return [];
      }
      return voices.map((v) => {
        const webVoice = v as Speech.Voice & { localService?: boolean };
        return {
          identifier: v.identifier,
          name: v.name,
          language: v.language,
          quality: v.quality,
          isLocal:
            typeof webVoice.localService === 'boolean'
              ? webVoice.localService
              : undefined,
        };
      });
    } catch {
      return [];
    }
  }
}

export function createExpoSpeechProvider(): SpeechProvider {
  return new ExpoSpeechProvider();
}
