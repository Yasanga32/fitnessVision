/**
 * Versioned, Account-Scoped Local Gamification Repository (STEP 7.7, Section 8).
 *
 * Persists ONLY non-derivable metadata:
 * - Gamification & celebration preferences
 * - First-seen achievement unlock timestamps
 * - Acknowledged milestone celebration IDs (each milestone celebrated at most once)
 *
 * Derived XP, levels, achievements, and weekly challenges are deterministically
 * rebuilt from authoritative completed workout history, PRs, plans, and feedback
 * so deleted workouts reconcile cleanly with zero duplicate XP.
 */

import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  DEFAULT_GAMIFICATION_PREFERENCES,
  GAMIFICATION_SCHEMA_VERSION,
  GAMIFICATION_STORAGE_KEY,
  type GamificationPreferences,
  type GamificationProfile,
} from './gamificationTypes.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createDefaultGamificationProfile(
  nowMs: number = Date.now(),
): GamificationProfile {
  return {
    schemaVersion: GAMIFICATION_SCHEMA_VERSION,
    updatedAtMs: nowMs,
    preferences: { ...DEFAULT_GAMIFICATION_PREFERENCES },
    achievementUnlockTimestamps: {},
    acknowledgedMilestoneIds: [],
  };
}

function sanitizeTimestamps(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      clean[k] = v;
    }
  }
  return clean;
}

function sanitizeIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0)),
  ).slice(-200);
}

export class GamificationRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;
  private accountNamespace: string | null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(options: {
    storage?: KeyValueStorage;
    clock?: () => number;
    accountNamespace?: string | null;
  } = {}) {
    this.storage = options.storage ?? createDefaultWorkoutStorage();
    this.clock = options.clock ?? (() => Date.now());
    this.accountNamespace = options.accountNamespace ?? null;
  }

  private getKey(): string {
    return this.accountNamespace
      ? `${GAMIFICATION_STORAGE_KEY}.account.${this.accountNamespace}`
      : GAMIFICATION_STORAGE_KEY;
  }

  public setAccountNamespace(accountId: string | null): void {
    this.accountNamespace =
      accountId && accountId.trim().length > 0 ? accountId.trim() : null;
  }

  public getAccountNamespace(): string | null {
    return this.accountNamespace;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(task, task);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public async loadProfile(): Promise<{
    ok: boolean;
    profile: GamificationProfile;
    recoveredFromCorruption: boolean;
    error?: string;
  }> {
    try {
      const raw = await this.storage.getItem(this.getKey());
      if (raw === null || raw.trim().length === 0) {
        return {
          ok: true,
          profile: createDefaultGamificationProfile(this.clock()),
          recoveredFromCorruption: false,
        };
      }
      const parsed: unknown = JSON.parse(raw);
      if (
        !isRecord(parsed) ||
        parsed.schemaVersion !== GAMIFICATION_SCHEMA_VERSION
      ) {
        const fallback = createDefaultGamificationProfile(this.clock());
        await this.storage.setItem(this.getKey(), JSON.stringify(fallback));
        return {
          ok: true,
          profile: fallback,
          recoveredFromCorruption: true,
          error: 'Corrupted gamification profile was safely reset.',
        };
      }

      const prefs: GamificationPreferences = {
        enabled:
          isRecord(parsed.preferences) &&
          typeof parsed.preferences.enabled === 'boolean'
            ? parsed.preferences.enabled
            : DEFAULT_GAMIFICATION_PREFERENCES.enabled,
        celebrationsEnabled:
          isRecord(parsed.preferences) &&
          typeof parsed.preferences.celebrationsEnabled === 'boolean'
            ? parsed.preferences.celebrationsEnabled
            : DEFAULT_GAMIFICATION_PREFERENCES.celebrationsEnabled,
      };

      return {
        ok: true,
        profile: {
          schemaVersion: GAMIFICATION_SCHEMA_VERSION,
          updatedAtMs:
            typeof parsed.updatedAtMs === 'number'
              ? parsed.updatedAtMs
              : this.clock(),
          preferences: prefs,
          achievementUnlockTimestamps: sanitizeTimestamps(
            parsed.achievementUnlockTimestamps,
          ),
          acknowledgedMilestoneIds: sanitizeIds(parsed.acknowledgedMilestoneIds),
        },
        recoveredFromCorruption: false,
      };
    } catch (err) {
      return {
        ok: false,
        profile: createDefaultGamificationProfile(this.clock()),
        recoveredFromCorruption: true,
        error:
          err instanceof Error
            ? `Failed to load gamification profile: ${err.message}`
            : 'Failed to load gamification profile.',
      };
    }
  }

  public updateProfile(
    updater: (current: GamificationProfile) => GamificationProfile,
  ): Promise<{ ok: boolean; profile: GamificationProfile; error?: string }> {
    return this.enqueue(async () => {
      const loaded = await this.loadProfile();
      const next = updater(loaded.profile);
      const stamped: GamificationProfile = {
        schemaVersion: GAMIFICATION_SCHEMA_VERSION,
        updatedAtMs: this.clock(),
        preferences: {
          enabled: Boolean(next.preferences.enabled),
          celebrationsEnabled: Boolean(next.preferences.celebrationsEnabled),
        },
        achievementUnlockTimestamps: sanitizeTimestamps(
          next.achievementUnlockTimestamps,
        ),
        acknowledgedMilestoneIds: sanitizeIds(next.acknowledgedMilestoneIds),
      };
      try {
        await this.storage.setItem(this.getKey(), JSON.stringify(stamped));
        return { ok: true, profile: stamped };
      } catch (err) {
        return {
          ok: false,
          profile: stamped,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to save gamification profile.',
        };
      }
    });
  }

  public acknowledgeMilestone(
    milestoneId: string,
  ): Promise<{ ok: boolean; profile: GamificationProfile; error?: string }> {
    return this.updateProfile((cur) => ({
      ...cur,
      acknowledgedMilestoneIds: Array.from(
        new Set([...cur.acknowledgedMilestoneIds, milestoneId]),
      ),
    }));
  }
}
