/**
 * Deterministic Speech Queue & Utterance Controller (STEP 6.1.7, Tasks 5 & 6).
 *
 * Enforces:
 * - At most one active utterance at a time.
 * - Bounded pending queue (`maxPendingQueueSize = 3`).
 * - Priority-based scheduling & higher-priority interruption.
 * - Latest-repetition coalescing (never plays stale accumulated rep counts).
 * - Utterance generation token rejecting stale async callbacks from cancelled speech.
 * - Configurable watchdog recovering if a speech provider never invokes onDone.
 * - Freshness/expiry & live-reliability re-check immediately before speaking.
 * - Per-category cooldowns independent of visual display durations.
 */

import { FeedbackCategory, type FeedbackPriority } from '../types/feedback.ts';
import {
  DEFAULT_VOICE_FEEDBACK_SETTINGS,
  DEFAULT_VOICE_TIMING_CONFIG,
  sanitizeVoiceFeedbackSettings,
  type DeviceVoiceInfo,
  type VoiceControllerTimingConfig,
  type VoiceFeedbackSettings,
} from '../types/voice.ts';
import type { SpeechProvider } from './speechProvider.ts';
import { isLanguageSupportedForVoice } from './voiceLocalization.ts';

export type SpeechClock = () => number;

export interface SpeechRequest {
  eventId: string;
  semanticId: string;
  text: string;
  category: FeedbackCategory;
  priority: FeedbackPriority;
  enqueuedAtMs: number;
  expiresAtMs: number;
  dependsOnLiveMeasurement: boolean;
  isRepetitionCount?: boolean;
  isPreview?: boolean;
  scopeKey: string;
  /** Optional permanent deduplication key (e.g. target_reached per set). */
  dedupeKey?: string;
}

export interface SpeechControllerOptions {
  provider: SpeechProvider;
  clock?: SpeechClock;
  timing?: Partial<VoiceControllerTimingConfig>;
  initialSettings?: Partial<VoiceFeedbackSettings>;
  onError?: (error: Error) => void;
}

export interface SpeechControllerDiagnostics {
  isSpeaking: boolean;
  activeEventId: string | null;
  pendingCount: number;
  totalSpokenCount: number;
  totalDroppedCount: number;
  lastError: string | null;
}

interface ActiveUtterance {
  token: number;
  request: SpeechRequest;
  startedAtMs: number;
}

export class SpeechController {
  private readonly provider: SpeechProvider;
  private readonly clock: SpeechClock;
  private readonly timing: VoiceControllerTimingConfig;
  private readonly onError?: (error: Error) => void;

  private settings: VoiceFeedbackSettings;
  private availableVoices: DeviceVoiceInfo[] = [];

  private active: ActiveUtterance | null = null;
  private pending: SpeechRequest[] = [];
  private utteranceToken = 0;

  private currentScopeKey = 'default';
  private isLiveMeasurementReliable = true;

  private readonly lastSpokenByCooldownGroup = new Map<string, number>();
  private readonly deliveredEventIds = new Set<string>();
  private readonly persistentDedupeKeys = new Set<string>();

  private totalSpokenCount = 0;
  private totalDroppedCount = 0;
  private lastError: string | null = null;

  constructor(options: SpeechControllerOptions) {
    this.provider = options.provider;
    this.clock = options.clock ?? (() => Date.now());
    this.timing = {
      ...DEFAULT_VOICE_TIMING_CONFIG,
      ...(options.timing ?? {}),
    };
    this.onError = options.onError;
    this.settings = sanitizeVoiceFeedbackSettings({
      ...DEFAULT_VOICE_FEEDBACK_SETTINGS,
      ...(options.initialSettings ?? {}),
    });
  }

  public getSettings(): VoiceFeedbackSettings {
    return { ...this.settings };
  }

  public updateSettings(
    next: Partial<VoiceFeedbackSettings>,
  ): VoiceFeedbackSettings {
    const merged = sanitizeVoiceFeedbackSettings(
      { ...this.settings, ...next },
      this.availableVoices,
    );
    const wasEnabled = this.settings.enabled;
    this.settings = merged;
    if (wasEnabled && !merged.enabled) {
      this.cancelAll();
    }
    return this.getSettings();
  }

  public setAvailableVoices(voices: readonly DeviceVoiceInfo[]): void {
    this.availableVoices = [...voices];
    this.settings = sanitizeVoiceFeedbackSettings(
      this.settings,
      this.availableVoices,
    );
  }

  public getAvailableVoices(): readonly DeviceVoiceInfo[] {
    return [...this.availableVoices];
  }

  public setLiveContext(params: {
    scopeKey: string;
    isLiveMeasurementReliable: boolean;
  }): void {
    const scopeChanged = this.currentScopeKey !== params.scopeKey;
    const reliabilityLost =
      this.isLiveMeasurementReliable && !params.isLiveMeasurementReliable;

    this.currentScopeKey = params.scopeKey;
    this.isLiveMeasurementReliable = params.isLiveMeasurementReliable;

    if (scopeChanged) {
      this.cancelStaleScope(params.scopeKey);
    } else if (reliabilityLost) {
      this.cancelMeasurementDependent();
    }
  }

  public getCurrentScopeKey(): string {
    return this.currentScopeKey;
  }

  public getDiagnostics(): SpeechControllerDiagnostics {
    return {
      isSpeaking: this.active !== null,
      activeEventId: this.active?.request.eventId ?? null,
      pendingCount: this.pending.length,
      totalSpokenCount: this.totalSpokenCount,
      totalDroppedCount: this.totalDroppedCount,
      lastError: this.lastError,
    };
  }

  /**
   * Checks whether an active utterance has exceeded `watchdogTimeoutMs` without
   * invoking `onDone` / `onError`, and recovers cleanly so speech never locks.
   */
  public checkWatchdog(): boolean {
    if (!this.active) {
      return false;
    }
    const now = this.clock();
    if (now - this.active.startedAtMs >= this.timing.watchdogTimeoutMs) {
      this.active = null;
      this.utteranceToken += 1;
      void this.provider.stop();
      this.pumpQueue();
      return true;
    }
    return false;
  }

  /**
   * Enqueues a speech request subject to deduplication, cooldown, expiry,
   * latest-rep coalescing, priority interruption, and bounded queue limits.
   */
  public enqueue(request: SpeechRequest): boolean {
    this.checkWatchdog();

    if (!request.isPreview && !this.settings.enabled) {
      this.totalDroppedCount += 1;
      return false;
    }
    if (!this.provider.isAvailable()) {
      this.totalDroppedCount += 1;
      return false;
    }
    if (!request.text || request.text.trim().length === 0) {
      this.totalDroppedCount += 1;
      return false;
    }

    const now = this.clock();
    if (now >= request.expiresAtMs) {
      this.totalDroppedCount += 1;
      return false;
    }

    if (!request.isPreview && request.scopeKey !== this.currentScopeKey) {
      this.totalDroppedCount += 1;
      return false;
    }

    if (request.dependsOnLiveMeasurement && !this.isLiveMeasurementReliable) {
      this.totalDroppedCount += 1;
      return false;
    }

    // Deduplication
    if (request.dedupeKey && this.persistentDedupeKeys.has(request.dedupeKey)) {
      this.totalDroppedCount += 1;
      return false;
    }
    if (!request.isPreview && this.deliveredEventIds.has(request.eventId)) {
      this.totalDroppedCount += 1;
      return false;
    }

    // Independent voice cooldown for tracking & camera guidance
    const cooldownGroup = this.getCooldownGroup(request);
    if (cooldownGroup !== null) {
      const cooldownMs =
        cooldownGroup === 'camera'
          ? this.timing.cameraGuidanceCooldownMs
          : this.timing.trackingGuidanceCooldownMs;
      const lastAt = this.lastSpokenByCooldownGroup.get(cooldownGroup);
      if (lastAt !== undefined && now - lastAt < cooldownMs) {
        this.totalDroppedCount += 1;
        return false;
      }
    }

    // Latest-repetition coalescing: replace any older queued repetition count
    if (request.isRepetitionCount) {
      const existingRepIdx = this.pending.findIndex((p) => p.isRepetitionCount);
      if (existingRepIdx !== -1) {
        this.pending.splice(existingRepIdx, 1);
        this.totalDroppedCount += 1;
      }
    }

    // Remove duplicate semanticId already waiting in pending queue
    const sameSemanticIdx = this.pending.findIndex(
      (p) => p.semanticId === request.semanticId,
    );
    if (sameSemanticIdx !== -1) {
      this.pending.splice(sameSemanticIdx, 1);
      this.totalDroppedCount += 1;
    }

    // Priority interruption: strictly higher priority interrupts active speech
    // (Preview speech also interrupts any active utterance cleanly)
    if (
      this.active !== null &&
      (request.isPreview || request.priority > this.active.request.priority)
    ) {
      this.utteranceToken += 1;
      this.active = null;
      void this.provider.stop();
    }

    this.pending.push(request);
    this.pending.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.enqueuedAtMs - a.enqueuedAtMs;
    });

    // Enforce bounded pending queue size (drop lowest priority / oldest)
    while (this.pending.length > this.timing.maxPendingQueueSize) {
      this.pending.pop();
      this.totalDroppedCount += 1;
    }

    this.pumpQueue();
    return true;
  }

  public speakPreview(text: string): boolean {
    const now = this.clock();
    return this.enqueue({
      eventId: `preview:${now}:${this.utteranceToken + 1}`,
      semanticId: 'voice.preview',
      text,
      category: FeedbackCategory.WORKOUT_EVENT,
      priority: 600,
      enqueuedAtMs: now,
      expiresAtMs: now + 5000,
      dependsOnLiveMeasurement: false,
      isPreview: true,
      scopeKey: this.currentScopeKey,
    });
  }

  public cancelByEventId(eventId: string): void {
    this.pending = this.pending.filter((r) => r.eventId !== eventId);
    if (this.active && this.active.request.eventId === eventId) {
      this.utteranceToken += 1;
      this.active = null;
      void this.provider.stop();
      this.pumpQueue();
    }
  }

  public cancelMeasurementDependent(): void {
    this.pending = this.pending.filter((r) => !r.dependsOnLiveMeasurement);
    if (this.active && this.active.request.dependsOnLiveMeasurement) {
      this.utteranceToken += 1;
      this.active = null;
      void this.provider.stop();
      this.pumpQueue();
    }
  }

  public cancelStaleScope(activeScopeKey: string): void {
    this.pending = this.pending.filter(
      (r) => r.isPreview || r.scopeKey === activeScopeKey,
    );
    if (
      this.active &&
      !this.active.request.isPreview &&
      this.active.request.scopeKey !== activeScopeKey
    ) {
      this.utteranceToken += 1;
      this.active = null;
      void this.provider.stop();
      this.pumpQueue();
    }
  }

  public cancelAll(): void {
    this.pending = [];
    if (this.active !== null) {
      this.utteranceToken += 1;
      this.active = null;
      void this.provider.stop();
    }
  }

  public clearPersistentDedupeKeys(): void {
    this.persistentDedupeKeys.clear();
    this.deliveredEventIds.clear();
  }

  // -------------------------------------------------------------------------
  // Queue Pump & Stale Callback Protection
  // -------------------------------------------------------------------------

  private pumpQueue(): void {
    if (this.active !== null) {
      return;
    }

    const now = this.clock();

    while (this.pending.length > 0) {
      const next = this.pending.shift()!;

      // Recheck validity immediately before speech begins
      if (now >= next.expiresAtMs) {
        this.totalDroppedCount += 1;
        continue;
      }
      if (!next.isPreview && !this.settings.enabled) {
        this.totalDroppedCount += 1;
        continue;
      }
      if (!next.isPreview && next.scopeKey !== this.currentScopeKey) {
        this.totalDroppedCount += 1;
        continue;
      }
      if (next.dependsOnLiveMeasurement && !this.isLiveMeasurementReliable) {
        this.totalDroppedCount += 1;
        continue;
      }

      // Resolve validated language (never speak English with unapproved locale)
      const langCheck = isLanguageSupportedForVoice(
        this.settings.language,
        this.availableVoices,
      );
      const resolvedLanguage = langCheck.resolvedLanguage;

      this.utteranceToken += 1;
      const myToken = this.utteranceToken;
      this.active = {
        token: myToken,
        request: next,
        startedAtMs: now,
      };

      // Record deduplication & cooldown timestamps
      if (!next.isPreview) {
        this.deliveredEventIds.add(next.eventId);
        if (this.deliveredEventIds.size > 300) {
          const oldest = this.deliveredEventIds.values().next().value;
          if (oldest !== undefined) {
            this.deliveredEventIds.delete(oldest);
          }
        }
      }
      if (next.dedupeKey) {
        this.persistentDedupeKeys.add(next.dedupeKey);
      }
      const cooldownGroup = this.getCooldownGroup(next);
      if (cooldownGroup !== null) {
        this.lastSpokenByCooldownGroup.set(cooldownGroup, now);
      }

      this.totalSpokenCount += 1;

      const finishIfCurrent = (err?: Error) => {
        // Stale callback from an interrupted/cancelled utterance -> ignore!
        if (!this.active || this.active.token !== myToken) {
          return;
        }
        if (err) {
          this.lastError = err.message;
          this.onError?.(err);
        }
        this.active = null;
        this.pumpQueue();
      };

      try {
        this.provider.speak(next.text, {
          language: resolvedLanguage,
          voiceIdentifier: langCheck.supported
            ? this.settings.voiceIdentifier
            : null,
          rate: this.settings.speechRate,
          pitch: this.settings.pitch,
          volume: this.settings.volume,
          onDone: () => finishIfCurrent(),
          onStopped: () => finishIfCurrent(),
          onError: (err) => finishIfCurrent(err),
        });
      } catch (err) {
        finishIfCurrent(
          err instanceof Error ? err : new Error('Speech provider threw synchronously.'),
        );
      }
      return;
    }
  }

  private getCooldownGroup(request: SpeechRequest): 'tracking' | 'camera' | null {
    if (request.isPreview) return null;
    if (
      request.category === FeedbackCategory.TRACKING_STATUS ||
      request.category === FeedbackCategory.MEASUREMENT_AVAILABILITY
    ) {
      return 'tracking';
    }
    if (request.category === FeedbackCategory.CAMERA_GUIDANCE) {
      return 'camera';
    }
    return null;
  }
}
