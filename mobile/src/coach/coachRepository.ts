/**
 * Versioned, Account-Scoped Local Coach Conversation & Preferences Repository
 * (STEP 7.6, Section 12).
 *
 * - Strictly isolated per account (`guest` vs `.account.<accountId>`).
 * - Bounded message retention (default 40 messages).
 * - Clearing conversation history NEVER deletes workout history, profile, or
 *   training plans.
 * - Never persists raw camera frames, pose landmarks, credentials, or research
 *   data. Zero cloud sync during STEP 7.6.
 */

import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  COACH_SCHEMA_VERSION,
  COACH_STORAGE_KEY,
  DEFAULT_COACH_PREFERENCES,
  type CoachMessage,
  type CoachPreferences,
  type CoachStateEnvelope,
} from './coachTypes.ts';

const DEFAULT_MAX_MESSAGES = 40;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createDefaultCoachEnvelope(
  nowMs: number = Date.now(),
): CoachStateEnvelope {
  return {
    schemaVersion: COACH_SCHEMA_VERSION,
    updatedAtMs: nowMs,
    preferences: { ...DEFAULT_COACH_PREFERENCES },
    conversation: {
      id: `conv_${nowMs}`,
      messages: [],
      updatedAtMs: nowMs,
    },
  };
}

function sanitizeMessages(
  raw: unknown,
  maxMessages: number,
): CoachMessage[] {
  if (!Array.isArray(raw)) return [];
  const valid: CoachMessage[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.id !== 'string' ||
      (item.role !== 'USER' && item.role !== 'COACH') ||
      typeof item.text !== 'string' ||
      typeof item.createdAtMs !== 'number'
    ) {
      continue;
    }
    valid.push({
      id: item.id,
      role: item.role,
      text: item.text.slice(0, 1200),
      createdAtMs: item.createdAtMs,
      response: isRecord(item.response)
        ? (item.response as unknown as CoachMessage['response'])
        : undefined,
    });
  }
  return valid.slice(-maxMessages);
}

export class CoachRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;
  private readonly maxMessages: number;
  private accountNamespace: string | null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(options: {
    storage?: KeyValueStorage;
    clock?: () => number;
    accountNamespace?: string | null;
    maxMessages?: number;
  } = {}) {
    this.storage = options.storage ?? createDefaultWorkoutStorage();
    this.clock = options.clock ?? (() => Date.now());
    this.accountNamespace = options.accountNamespace ?? null;
    this.maxMessages = Math.max(4, options.maxMessages ?? DEFAULT_MAX_MESSAGES);
  }

  private getKey(): string {
    return this.accountNamespace
      ? `${COACH_STORAGE_KEY}.account.${this.accountNamespace}`
      : COACH_STORAGE_KEY;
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

  public async loadState(): Promise<{
    ok: boolean;
    state: CoachStateEnvelope;
    recoveredFromCorruption: boolean;
    error?: string;
  }> {
    try {
      const raw = await this.storage.getItem(this.getKey());
      if (raw === null || raw.trim().length === 0) {
        return {
          ok: true,
          state: createDefaultCoachEnvelope(this.clock()),
          recoveredFromCorruption: false,
        };
      }
      const parsed: unknown = JSON.parse(raw);
      if (
        !isRecord(parsed) ||
        parsed.schemaVersion !== COACH_SCHEMA_VERSION ||
        !isRecord(parsed.conversation)
      ) {
        const fallback = createDefaultCoachEnvelope(this.clock());
        await this.storage.setItem(this.getKey(), JSON.stringify(fallback));
        return {
          ok: true,
          state: fallback,
          recoveredFromCorruption: true,
          error: 'Corrupted coach conversation state was safely reset.',
        };
      }

      const prefs: CoachPreferences = {
        liveCoachingEnabled:
          isRecord(parsed.preferences) &&
          typeof parsed.preferences.liveCoachingEnabled === 'boolean'
            ? parsed.preferences.liveCoachingEnabled
            : DEFAULT_COACH_PREFERENCES.liveCoachingEnabled,
      };

      const messages = sanitizeMessages(
        parsed.conversation.messages,
        this.maxMessages,
      );

      return {
        ok: true,
        state: {
          schemaVersion: COACH_SCHEMA_VERSION,
          updatedAtMs:
            typeof parsed.updatedAtMs === 'number'
              ? parsed.updatedAtMs
              : this.clock(),
          preferences: prefs,
          conversation: {
            id:
              typeof parsed.conversation.id === 'string'
                ? parsed.conversation.id
                : `conv_${this.clock()}`,
            messages,
            updatedAtMs:
              typeof parsed.conversation.updatedAtMs === 'number'
                ? parsed.conversation.updatedAtMs
                : this.clock(),
          },
        },
        recoveredFromCorruption: false,
      };
    } catch (err) {
      const fallback = createDefaultCoachEnvelope(this.clock());
      return {
        ok: false,
        state: fallback,
        recoveredFromCorruption: true,
        error:
          err instanceof Error
            ? `Failed to load coach history: ${err.message}`
            : 'Failed to load coach history.',
      };
    }
  }

  public saveState(
    nextState: CoachStateEnvelope,
  ): Promise<{ ok: boolean; state: CoachStateEnvelope; error?: string }> {
    return this.enqueue(async () => {
      const now = this.clock();
      const bounded: CoachStateEnvelope = {
        schemaVersion: COACH_SCHEMA_VERSION,
        updatedAtMs: now,
        preferences: {
          liveCoachingEnabled: Boolean(nextState.preferences.liveCoachingEnabled),
        },
        conversation: {
          id: nextState.conversation.id,
          messages: sanitizeMessages(
            nextState.conversation.messages,
            this.maxMessages,
          ),
          updatedAtMs: now,
        },
      };
      try {
        await this.storage.setItem(this.getKey(), JSON.stringify(bounded));
        return { ok: true, state: bounded };
      } catch (err) {
        return {
          ok: false,
          state: bounded,
          error:
            err instanceof Error ? err.message : 'Failed to save coach history.',
        };
      }
    });
  }

  public clearConversation(): Promise<{
    ok: boolean;
    state: CoachStateEnvelope;
    error?: string;
  }> {
    return this.enqueue(async () => {
      const loaded = await this.loadState();
      const now = this.clock();
      const cleared: CoachStateEnvelope = {
        ...loaded.state,
        updatedAtMs: now,
        conversation: {
          id: `conv_${now}`,
          messages: [],
          updatedAtMs: now,
        },
      };
      await this.storage.setItem(this.getKey(), JSON.stringify(cleared));
      return { ok: true, state: cleared };
    });
  }
}
