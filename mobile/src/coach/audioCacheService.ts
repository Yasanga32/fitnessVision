/**
 * Bounded Audio & TTS Response Cache Service.
 *
 * Prevents repeated paid TTS synthesis calls for identical text/coach/speed
 * combinations and evicts least-recently-used entries cleanly.
 */

import type { CoachId, TTSProviderKind } from './premiumCoachTypes.ts';

export interface CachedAudioEntry {
  cacheKey: string;
  coachId: CoachId;
  providerKind: TTSProviderKind;
  audioUri: string;
  createdAtMs: number;
  lastAccessedAtMs: number;
  byteLength: number;
}

export class AudioCacheService {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly entries = new Map<string, CachedAudioEntry>();

  constructor(options?: { maxEntries?: number; ttlMs?: number }) {
    this.maxEntries = Math.max(4, options?.maxEntries ?? 64);
    this.ttlMs = Math.max(60_000, options?.ttlMs ?? 7 * 24 * 60 * 60 * 1000);
  }

  public buildKey(params: {
    coachId: CoachId;
    providerKind: TTSProviderKind;
    language: string;
    speed: number;
    text: string;
  }): string {
    const normText = params.text.trim().toLowerCase().replace(/\s+/g, ' ');
    const roundedSpeed = Math.round(params.speed * 100) / 100;
    return `${params.coachId}::${params.providerKind}::${params.language}::${roundedSpeed}::${normText}`;
  }

  public get(cacheKey: string, nowMs: number = Date.now()): CachedAudioEntry | null {
    const entry = this.entries.get(cacheKey);
    if (!entry) return null;
    if (nowMs - entry.createdAtMs > this.ttlMs) {
      this.entries.delete(cacheKey);
      return null;
    }
    // Refresh LRU order
    entry.lastAccessedAtMs = nowMs;
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, entry);
    return entry;
  }

  public set(
    entry: Omit<CachedAudioEntry, 'createdAtMs' | 'lastAccessedAtMs'>,
    nowMs: number = Date.now(),
  ): CachedAudioEntry {
    if (this.entries.has(entry.cacheKey)) {
      this.entries.delete(entry.cacheKey);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    const stored: CachedAudioEntry = {
      ...entry,
      createdAtMs: nowMs,
      lastAccessedAtMs: nowMs,
    };
    this.entries.set(entry.cacheKey, stored);
    return stored;
  }

  public size(): number {
    return this.entries.size;
  }

  public clear(): void {
    this.entries.clear();
  }
}
