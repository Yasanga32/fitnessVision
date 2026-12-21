/**
 * Versioned, Account-Scoped Notification Preferences Repository (STEP 7.8, Section 9).
 *
 * Strictly local, isolated per account (`guest` vs `.account.<accountId>`),
 * serialized writes, corruption recovery, zero cloud sync.
 */

import { TrainingDay } from '../types/profile.ts';
import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_SCHEMA_VERSION,
  NOTIFICATION_STORAGE_KEY,
  type NotificationPreferences,
  type NotificationStateEnvelope,
} from './notificationTypes.ts';

const VALID_DAYS = new Set<string>(Object.values(TrainingDay));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createDefaultNotificationEnvelope(
  nowMs: number = Date.now(),
): NotificationStateEnvelope {
  return {
    schemaVersion: NOTIFICATION_SCHEMA_VERSION,
    updatedAtMs: nowMs,
    preferences: {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      reminderDays: [],
      quietHours: { ...DEFAULT_NOTIFICATION_PREFERENCES.quietHours },
    },
    sentMilestoneNotificationIds: [],
    scheduledRecords: [],
  };
}

function sanitizePreferences(raw: unknown): NotificationPreferences {
  if (!isRecord(raw)) {
    return createDefaultNotificationEnvelope().preferences;
  }
  const qh = isRecord(raw.quietHours) ? raw.quietHours : {};
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : false,
    workoutRemindersEnabled:
      typeof raw.workoutRemindersEnabled === 'boolean'
        ? raw.workoutRemindersEnabled
        : true,
    recoveryRemindersEnabled:
      typeof raw.recoveryRemindersEnabled === 'boolean'
        ? raw.recoveryRemindersEnabled
        : false,
    weeklySummaryEnabled:
      typeof raw.weeklySummaryEnabled === 'boolean'
        ? raw.weeklySummaryEnabled
        : true,
    achievementNotificationsEnabled:
      typeof raw.achievementNotificationsEnabled === 'boolean'
        ? raw.achievementNotificationsEnabled
        : true,
    reminderHour:
      typeof raw.reminderHour === 'number' && Number.isFinite(raw.reminderHour)
        ? Math.max(0, Math.min(23, Math.floor(raw.reminderHour)))
        : 18,
    reminderMinute:
      typeof raw.reminderMinute === 'number' && Number.isFinite(raw.reminderMinute)
        ? Math.max(0, Math.min(59, Math.floor(raw.reminderMinute)))
        : 0,
    reminderDays: Array.isArray(raw.reminderDays)
      ? Array.from(
          new Set(
            raw.reminderDays.filter(
              (d): d is TrainingDay => typeof d === 'string' && VALID_DAYS.has(d),
            ),
          ),
        )
      : [],
    quietHours: {
      enabled: typeof qh.enabled === 'boolean' ? qh.enabled : true,
      startHour:
        typeof qh.startHour === 'number' && Number.isFinite(qh.startHour)
          ? Math.max(0, Math.min(23, Math.floor(qh.startHour)))
          : 22,
      endHour:
        typeof qh.endHour === 'number' && Number.isFinite(qh.endHour)
          ? Math.max(0, Math.min(23, Math.floor(qh.endHour)))
          : 7,
    },
    maxNotificationsPerWeek:
      typeof raw.maxNotificationsPerWeek === 'number' &&
      Number.isFinite(raw.maxNotificationsPerWeek)
        ? Math.max(1, Math.min(14, Math.floor(raw.maxNotificationsPerWeek)))
        : 7,
  };
}

export class NotificationPreferencesRepository {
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
      ? `${NOTIFICATION_STORAGE_KEY}.account.${this.accountNamespace}`
      : NOTIFICATION_STORAGE_KEY;
  }

  public setAccountNamespace(accountId: string | null): void {
    this.accountNamespace =
      accountId && accountId.trim().length > 0 ? accountId.trim() : null;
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
    state: NotificationStateEnvelope;
    recoveredFromCorruption: boolean;
    error?: string;
  }> {
    try {
      const raw = await this.storage.getItem(this.getKey());
      if (raw === null || raw.trim().length === 0) {
        return {
          ok: true,
          state: createDefaultNotificationEnvelope(this.clock()),
          recoveredFromCorruption: false,
        };
      }
      const parsed: unknown = JSON.parse(raw);
      if (
        !isRecord(parsed) ||
        parsed.schemaVersion !== NOTIFICATION_SCHEMA_VERSION
      ) {
        const fallback = createDefaultNotificationEnvelope(this.clock());
        await this.storage.setItem(this.getKey(), JSON.stringify(fallback));
        return {
          ok: true,
          state: fallback,
          recoveredFromCorruption: true,
          error: 'Corrupted notification preferences were safely reset.',
        };
      }

      return {
        ok: true,
        state: {
          schemaVersion: NOTIFICATION_SCHEMA_VERSION,
          updatedAtMs:
            typeof parsed.updatedAtMs === 'number'
              ? parsed.updatedAtMs
              : this.clock(),
          preferences: sanitizePreferences(parsed.preferences),
          sentMilestoneNotificationIds: Array.isArray(
            parsed.sentMilestoneNotificationIds,
          )
            ? Array.from(
                new Set(
                  parsed.sentMilestoneNotificationIds.filter(
                    (x): x is string => typeof x === 'string' && x.length > 0,
                  ),
                ),
              ).slice(-200)
            : [],
          scheduledRecords: Array.isArray(parsed.scheduledRecords)
            ? (parsed.scheduledRecords as NotificationStateEnvelope['scheduledRecords'])
            : [],
        },
        recoveredFromCorruption: false,
      };
    } catch (err) {
      return {
        ok: false,
        state: createDefaultNotificationEnvelope(this.clock()),
        recoveredFromCorruption: true,
        error:
          err instanceof Error
            ? `Failed to load notification preferences: ${err.message}`
            : 'Failed to load notification preferences.',
      };
    }
  }

  public saveState(
    nextState: NotificationStateEnvelope,
  ): Promise<{ ok: boolean; state: NotificationStateEnvelope; error?: string }> {
    return this.enqueue(async () => {
      const stamped: NotificationStateEnvelope = {
        schemaVersion: NOTIFICATION_SCHEMA_VERSION,
        updatedAtMs: this.clock(),
        preferences: sanitizePreferences(nextState.preferences),
        sentMilestoneNotificationIds: Array.from(
          new Set(nextState.sentMilestoneNotificationIds),
        ).slice(-200),
        scheduledRecords: nextState.scheduledRecords,
      };
      try {
        await this.storage.setItem(this.getKey(), JSON.stringify(stamped));
        return { ok: true, state: stamped };
      } catch (err) {
        return {
          ok: false,
          state: stamped,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to save notification preferences.',
        };
      }
    });
  }
}
