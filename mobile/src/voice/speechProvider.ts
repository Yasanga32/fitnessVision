/**
 * Framework-independent SpeechProvider abstraction (STEP 6.1.7, Task 3).
 *
 * Isolates native `expo-speech` imports from Node 22 test paths and allows
 * deterministic unit testing with an injectable mock speech provider.
 * Speech output only — never requests microphone permission.
 */

import type { DeviceVoiceInfo } from '../types/voice.ts';

export interface SpeechUtteranceOptions {
  language?: string;
  voiceIdentifier?: string | null;
  rate?: number;
  pitch?: number;
  volume?: number;
  onStart?: () => void;
  onDone?: () => void;
  onStopped?: () => void;
  onError?: (error: Error) => void;
}

export interface SpeechProvider {
  readonly providerName: string;
  readonly supportsVolumeControl: boolean;
  isAvailable(): boolean;
  speak(text: string, options?: SpeechUtteranceOptions): void;
  stop(): Promise<void> | void;
  getAvailableVoices(): Promise<DeviceVoiceInfo[]>;
}
