/**
 * Unified Coach Voice & Provider-Based TTS Playback Service.
 *
 * Supports:
 * - Pre-generated local audio playback (`PRE_GENERATED_AUDIO` via `CoachAudioManifestResolver`)
 * - On-device native TTS (`NATIVE_TTS` via existing `SpeechProvider` / `ExpoSpeechProvider`)
 * - Backend-proxied Cloud TTS providers (`ELEVENLABS`, `GOOGLE_CLOUD_TTS`, `OPENAI_TTS`)
 *
 * Guarantees:
 * - Only ONE preview or voice cue plays at a time (no overlapping voices).
 * - Higher-priority safety cues preempt lower-priority cues.
 * - Duplicate cue suppression & configurable cooldowns.
 * - Audio caching & duplicate cloud TTS request suppression.
 * - Network timeout handling + automatic fallback to native TTS (explicitly
 *   labeled `isFallbackVoice: true` so fallback is never misrepresented as a studio voice).
 */

import type { SpeechProvider } from '../voice/speechProvider.ts';
import {
  TTSProviderKind,
  type CloudCoachPriority,
  type CoachId,
  type CoachingStyle,
  type ITTSProvider,
  type TTSRequest,
  type TTSResult,
} from './premiumCoachTypes.ts';
import {
  CoachCatalogRegistry,
  defaultCoachCatalog,
} from './coachCatalog.ts';
import {
  CoachAudioManifestResolver,
  defaultCoachAudioManifest,
} from './coachAudioManifest.ts';
import { AudioCacheService } from './audioCacheService.ts';
import type { IAIUsageTrackingService } from './aiUsageTrackingService.ts';

const PRIORITY_RANK: Readonly<Record<CloudCoachPriority, number>> = {
  safety: 4,
  high: 3,
  normal: 2,
  low: 1,
};

export interface BundledAudioPlayerLike {
  play(source: number | string, options?: { volume?: number; rate?: number }): Promise<void>;
  stop(): Promise<void> | void;
}

/**
 * Wraps the existing `SpeechProvider` (`ExpoSpeechProvider` or mock) as an `ITTSProvider`.
 */
export class NativeSpeechTTSProvider implements ITTSProvider {
  public readonly providerKind = TTSProviderKind.NATIVE_TTS;
  public readonly providerName = 'On-Device Native TTS';
  public readonly isCloudProvider = false;

  private readonly speechProvider: SpeechProvider;
  private readonly catalog: CoachCatalogRegistry;

  constructor(
    speechProvider: SpeechProvider,
    catalog: CoachCatalogRegistry = defaultCoachCatalog,
  ) {
    this.speechProvider = speechProvider;
    this.catalog = catalog;
  }

  public isAvailable(): boolean {
    return this.speechProvider.isAvailable();
  }

  public async synthesizeAndPlay(
    request: TTSRequest,
    signal?: AbortSignal,
  ): Promise<TTSResult> {
    if (signal?.aborted) {
      return {
        ok: false,
        providerUsed: this.providerKind,
        isFallbackVoice: true,
        fromCache: false,
        charactersSynthesized: 0,
        cancelled: true,
      };
    }

    const coach = this.catalog.getCoachOrDefault(request.coachId);
    const rate = Math.max(
      0.7,
      Math.min(1.4, request.speed * coach.providerVoiceIds.nativeRateMultiplier),
    );
    const pitch = coach.providerVoiceIds.nativePitch;

    return new Promise<TTSResult>((resolve) => {
      let settled = false;
      const finish = (result: TTSResult) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const onAbort = () => {
        void this.speechProvider.stop();
        finish({
          ok: false,
          providerUsed: this.providerKind,
          isFallbackVoice: true,
          fromCache: false,
          charactersSynthesized: 0,
          cancelled: true,
        });
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        this.speechProvider.speak(request.text, {
          language: request.language || 'en-US',
          rate,
          pitch,
          volume: request.volume,
          onDone: () => {
            signal?.removeEventListener('abort', onAbort);
            finish({
              ok: true,
              providerUsed: this.providerKind,
              isFallbackVoice: true,
              fromCache: false,
              charactersSynthesized: 0,
            });
          },
          onStopped: () => {
            signal?.removeEventListener('abort', onAbort);
            finish({
              ok: true,
              providerUsed: this.providerKind,
              isFallbackVoice: true,
              fromCache: false,
              charactersSynthesized: 0,
              cancelled: true,
            });
          },
          onError: (err) => {
            signal?.removeEventListener('abort', onAbort);
            finish({
              ok: false,
              providerUsed: this.providerKind,
              isFallbackVoice: true,
              fromCache: false,
              charactersSynthesized: 0,
              error: err.message,
            });
          },
        });
      } catch (err) {
        signal?.removeEventListener('abort', onAbort);
        finish({
          ok: false,
          providerUsed: this.providerKind,
          isFallbackVoice: true,
          fromCache: false,
          charactersSynthesized: 0,
          error: err instanceof Error ? err.message : 'Native TTS failed',
        });
      }
    });
  }

  public async stop(): Promise<void> {
    await this.speechProvider.stop();
  }
}

export interface BackendCloudTTSFetchResult {
  ok: boolean;
  audioUri?: string;
  byteLength?: number;
  error?: string;
}

/**
 * Backend-proxied Cloud TTS provider (ElevenLabs / Google Cloud TTS / OpenAI TTS).
 * Never holds provider API keys in mobile; authenticates via backend proxy.
 */
export class BackendProxyCloudTTSProvider implements ITTSProvider {
  public readonly providerKind: TTSProviderKind;
  public readonly providerName: string;
  public readonly isCloudProvider = true;

  private readonly endpointUrl: string | null;
  private readonly catalog: CoachCatalogRegistry;
  private readonly audioCache: AudioCacheService;
  private readonly audioPlayer: BundledAudioPlayerLike | null;
  private readonly fetchAudioFn:
    | ((params: {
        endpointUrl: string;
        providerKind: TTSProviderKind;
        voiceId: string;
        text: string;
        language: string;
        speed: number;
        signal?: AbortSignal;
      }) => Promise<BackendCloudTTSFetchResult>)
    | null;
  private readonly timeoutMs: number;
  private readonly inFlight = new Map<string, Promise<BackendCloudTTSFetchResult>>();

  constructor(options: {
    providerKind: 'elevenlabs' | 'google_cloud_tts' | 'openai_tts';
    endpointUrl?: string | null;
    catalog?: CoachCatalogRegistry;
    audioCache?: AudioCacheService;
    audioPlayer?: BundledAudioPlayerLike | null;
    fetchAudioFn?: (params: {
      endpointUrl: string;
      providerKind: TTSProviderKind;
      voiceId: string;
      text: string;
      language: string;
      speed: number;
      signal?: AbortSignal;
    }) => Promise<BackendCloudTTSFetchResult>;
    timeoutMs?: number;
  }) {
    this.providerKind = options.providerKind;
    this.providerName =
      options.providerKind === 'elevenlabs'
        ? 'ElevenLabs Cloud TTS'
        : options.providerKind === 'google_cloud_tts'
          ? 'Google Cloud Neural TTS'
          : 'OpenAI Cloud TTS';
    this.endpointUrl = options.endpointUrl ?? null;
    this.catalog = options.catalog ?? defaultCoachCatalog;
    this.audioCache = options.audioCache ?? new AudioCacheService();
    this.audioPlayer = options.audioPlayer ?? null;
    this.fetchAudioFn = options.fetchAudioFn ?? null;
    this.timeoutMs = options.timeoutMs ?? 6000;
  }

  public isAvailable(): boolean {
    return (
      this.endpointUrl !== null &&
      this.fetchAudioFn !== null &&
      this.audioPlayer !== null
    );
  }

  private resolveVoiceId(coachId: CoachId): string {
    const coach = this.catalog.getCoachOrDefault(coachId);
    if (this.providerKind === 'elevenlabs') return coach.providerVoiceIds.elevenlabs;
    if (this.providerKind === 'google_cloud_tts')
      return coach.providerVoiceIds.googleCloudTts;
    return coach.providerVoiceIds.openaiTts;
  }

  public async synthesizeAndPlay(
    request: TTSRequest,
    signal?: AbortSignal,
  ): Promise<TTSResult> {
    if (!this.isAvailable() || !this.endpointUrl || !this.fetchAudioFn || !this.audioPlayer) {
      return {
        ok: false,
        providerUsed: this.providerKind,
        isFallbackVoice: false,
        fromCache: false,
        charactersSynthesized: 0,
        error: `${this.providerName} is not configured.`,
      };
    }

    if (signal?.aborted) {
      return {
        ok: false,
        providerUsed: this.providerKind,
        isFallbackVoice: false,
        fromCache: false,
        charactersSynthesized: 0,
        cancelled: true,
      };
    }

    const cacheKey = this.audioCache.buildKey({
      coachId: request.coachId,
      providerKind: this.providerKind,
      language: request.language,
      speed: request.speed,
      text: request.text,
    });

    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      await this.audioPlayer.play(cached.audioUri, {
        volume: request.volume,
        rate: request.speed,
      });
      return {
        ok: true,
        providerUsed: this.providerKind,
        isFallbackVoice: false,
        fromCache: true,
        charactersSynthesized: 0,
      };
    }

    let flight = this.inFlight.get(cacheKey);
    if (!flight) {
      const voiceId = this.resolveVoiceId(request.coachId);
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(() => controller?.abort(), this.timeoutMs);
      const forwardAbort = () => controller?.abort();
      signal?.addEventListener('abort', forwardAbort, { once: true });

      flight = this.fetchAudioFn({
        endpointUrl: this.endpointUrl,
        providerKind: this.providerKind,
        voiceId,
        text: request.text,
        language: request.language,
        speed: request.speed,
        signal: controller?.signal,
      }).finally(() => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', forwardAbort);
        this.inFlight.delete(cacheKey);
      });
      this.inFlight.set(cacheKey, flight);
    }

    const res = await flight;
    if (signal?.aborted) {
      return {
        ok: false,
        providerUsed: this.providerKind,
        isFallbackVoice: false,
        fromCache: false,
        charactersSynthesized: 0,
        cancelled: true,
      };
    }

    if (!res.ok || !res.audioUri) {
      return {
        ok: false,
        providerUsed: this.providerKind,
        isFallbackVoice: false,
        fromCache: false,
        charactersSynthesized: 0,
        error: res.error ?? 'Cloud TTS synthesis failed',
      };
    }

    this.audioCache.set({
      cacheKey,
      coachId: request.coachId,
      providerKind: this.providerKind,
      audioUri: res.audioUri,
      byteLength: res.byteLength ?? request.text.length * 120,
    });

    await this.audioPlayer.play(res.audioUri, {
      volume: request.volume,
      rate: request.speed,
    });

    return {
      ok: true,
      providerUsed: this.providerKind,
      isFallbackVoice: false,
      fromCache: false,
      charactersSynthesized: request.text.length,
    };
  }

  public async stop(): Promise<void> {
    await this.audioPlayer?.stop();
  }
}

export interface CoachVoiceServiceOptions {
  nativeProvider: ITTSProvider;
  cloudProviders?: ITTSProvider[];
  bundledAudioPlayer?: BundledAudioPlayerLike | null;
  manifest?: CoachAudioManifestResolver;
  usageService?: IAIUsageTrackingService | null;
  duplicateWindowMs?: number;
}

export class CoachVoiceService {
  private readonly nativeProvider: ITTSProvider;
  private readonly cloudProviders: ITTSProvider[];
  private readonly bundledAudioPlayer: BundledAudioPlayerLike | null;
  private readonly manifest: CoachAudioManifestResolver;
  private readonly usageService: IAIUsageTrackingService | null;
  private readonly duplicateWindowMs: number;

  private activeAbortController: AbortController | null = null;
  private activePriority: CloudCoachPriority | null = null;
  private activePreviewCoachId: CoachId | null = null;
  private lastSpokenSignature: string | null = null;
  private lastSpokenAtMs: number = 0;

  constructor(options: CoachVoiceServiceOptions) {
    this.nativeProvider = options.nativeProvider;
    this.cloudProviders = options.cloudProviders ?? [];
    this.bundledAudioPlayer = options.bundledAudioPlayer ?? null;
    this.manifest = options.manifest ?? defaultCoachAudioManifest;
    this.usageService = options.usageService ?? null;
    this.duplicateWindowMs = options.duplicateWindowMs ?? 3500;
  }

  public getActivePreviewCoachId(): CoachId | null {
    return this.activePreviewCoachId;
  }

  public isPlaying(): boolean {
    return this.activeAbortController !== null;
  }

  public async stopAll(): Promise<void> {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.activePriority = null;
    this.activePreviewCoachId = null;
    await this.bundledAudioPlayer?.stop();
    await this.nativeProvider.stop();
    for (const cloud of this.cloudProviders) {
      await cloud.stop();
    }
  }

  /**
   * Plays a coach voice sample for onboarding or settings.
   * NEVER calls paid cloud TTS APIs; uses pre-generated local audio if bundled,
   * otherwise uses clearly-identified native development TTS fallback.
   * Enforces single-active-preview playback.
   */
  public async playCoachPreview(params: {
    coachId: CoachId;
    style: CoachingStyle;
    language?: string;
    speed?: number;
    volume?: number;
  }): Promise<TTSResult> {
    await this.stopAll();
    const assetKey = this.manifest.getPreviewAssetKey(params.style);
    const resolution = this.manifest.resolve(params.coachId, assetKey);
    const text =
      resolution.transcript ||
      defaultCoachCatalog.getStyleSampleDialogue(params.coachId, params.style);

    this.activePreviewCoachId = params.coachId;
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.activeAbortController = controller;
    this.activePriority = 'normal';

    try {
      if (
        resolution.sourceKind === 'bundled_audio' &&
        resolution.entry?.assetSource != null &&
        this.bundledAudioPlayer
      ) {
        await this.bundledAudioPlayer.play(resolution.entry.assetSource, {
          volume: params.volume ?? 1.0,
          rate: params.speed ?? 1.0,
        });
        return {
          ok: true,
          providerUsed: TTSProviderKind.PRE_GENERATED_AUDIO,
          isFallbackVoice: false,
          fromCache: true,
          charactersSynthesized: 0,
        };
      }

      return await this.nativeProvider.synthesizeAndPlay(
        {
          text,
          coachId: params.coachId,
          language: params.language ?? 'en',
          speed: params.speed ?? 1.0,
          volume: params.volume ?? 1.0,
          preGeneratedAssetKey: assetKey,
          priority: 'normal',
          allowCloudTts: false, // Previews NEVER call paid cloud TTS
        },
        controller?.signal,
      );
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
        this.activePriority = null;
        this.activePreviewCoachId = null;
      }
    }
  }

  /**
   * Speaks a live cue or personalized AI coaching message with priority
   * preemption, duplicate suppression, pre-generated audio preference,
   * optional premium cloud TTS, and transparent native TTS fallback.
   */
  public async speak(
    request: TTSRequest,
    options?: {
      accountId?: string | null;
      cooldownMs?: number;
      nowMs?: number;
    },
  ): Promise<TTSResult> {
    const nowMs = options?.nowMs ?? Date.now();
    const priority = request.priority ?? 'normal';
    const cooldownMs = options?.cooldownMs ?? 0;

    // 1. Suppress duplicate non-safety cues within the dedupe/cooldown window
    const signature = `${request.coachId}::${request.preGeneratedAssetKey ?? request.text.trim().toLowerCase()}`;
    const effectiveWindow = Math.max(this.duplicateWindowMs, cooldownMs);
    if (
      priority !== 'safety' &&
      this.lastSpokenSignature === signature &&
      nowMs - this.lastSpokenAtMs < effectiveWindow
    ) {
      return {
        ok: true,
        providerUsed: TTSProviderKind.NATIVE_TTS,
        isFallbackVoice: true,
        fromCache: true,
        charactersSynthesized: 0,
        cancelled: true,
      };
    }

    // 2. Priority preemption (never overlap; safety/higher priority preempts current)
    if (this.activeAbortController && this.activePriority) {
      if (PRIORITY_RANK[priority] < PRIORITY_RANK[this.activePriority]) {
        return {
          ok: false,
          providerUsed: TTSProviderKind.NATIVE_TTS,
          isFallbackVoice: true,
          fromCache: false,
          charactersSynthesized: 0,
          cancelled: true,
        };
      }
      await this.stopAll();
    }

    this.lastSpokenSignature = signature;
    this.lastSpokenAtMs = nowMs;

    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.activeAbortController = controller;
    this.activePriority = priority;

    try {
      // 3. Prefer zero-cost pre-generated audio clip when registered
      if (request.preGeneratedAssetKey && this.bundledAudioPlayer) {
        const resolved = this.manifest.resolve(
          request.coachId,
          request.preGeneratedAssetKey,
          request.text,
        );
        if (
          resolved.sourceKind === 'bundled_audio' &&
          resolved.entry?.assetSource != null
        ) {
          await this.bundledAudioPlayer.play(resolved.entry.assetSource, {
            volume: request.volume,
            rate: request.speed,
          });
          return {
            ok: true,
            providerUsed: TTSProviderKind.PRE_GENERATED_AUDIO,
            isFallbackVoice: false,
            fromCache: true,
            charactersSynthesized: 0,
          };
        }
      }

      // 4. Try premium cloud TTS ONLY when explicitly authorized & within budget
      if (request.allowCloudTts && this.cloudProviders.length > 0) {
        let budgetAllowed = true;
        if (this.usageService) {
          const check = await this.usageService.checkCloudTtsAllowance({
            accountId: options?.accountId ?? null,
            characters: request.text.length,
            nowMs,
          });
          budgetAllowed = check.allowed;
        }

        if (budgetAllowed) {
          for (const provider of this.cloudProviders) {
            if (!provider.isAvailable()) continue;
            const res = await provider.synthesizeAndPlay(
              request,
              controller?.signal,
            );
            if (res.ok || res.cancelled) {
              if (
                res.ok &&
                !res.fromCache &&
                res.charactersSynthesized > 0 &&
                this.usageService
              ) {
                await this.usageService.recordCloudTtsUsage({
                  accountId: options?.accountId ?? null,
                  characters: res.charactersSynthesized,
                  nowMs,
                });
              }
              return res;
            }
          }
        }
      }

      // 5. Reliable offline fallback to on-device native TTS
      return await this.nativeProvider.synthesizeAndPlay(
        request,
        controller?.signal,
      );
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
        this.activePriority = null;
      }
    }
  }
}
