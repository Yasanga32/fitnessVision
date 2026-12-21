/**
 * Account-Isolated Local Notification Service (STEP 7.8, Sections 2, 5, 6 & 9).
 *
 * - Uses injectable `INativeNotificationAdapter` (mockable in Node 22 tests).
 * - Enforces an account-generation guard so late async calls cannot schedule
 *   reminders for a previous account after sign-out or account switching.
 * - Cancels obsolete schedules before rescheduling to prevent duplicates.
 */

import {
  NOTIFICATION_SCHEMA_VERSION,
  NotificationCategory,
  NotificationPermissionStatus,
  type INativeNotificationAdapter,
  type NotificationDeliveryRecord,
  type PlannedLocalNotification,
} from './notificationTypes.ts';

export class InMemoryNotificationAdapter implements INativeNotificationAdapter {
  public readonly backendName = 'in-memory-notification-stub';
  public readonly isAvailable = false;
  public permission: NotificationPermissionStatus =
    NotificationPermissionStatus.UNDETERMINED;
  public scheduled: Array<{
    nativeIdentifier: string;
    planned: PlannedLocalNotification;
  }> = [];
  public sentImmediate: PlannedLocalNotification[] = [];
  private counter = 0;

  public async getPermissionStatus(): Promise<NotificationPermissionStatus> {
    return this.permission;
  }

  public async requestPermission(): Promise<NotificationPermissionStatus> {
    if (this.permission === NotificationPermissionStatus.UNDETERMINED) {
      this.permission = NotificationPermissionStatus.GRANTED;
    }
    return this.permission;
  }

  public async ensureAndroidChannel(): Promise<void> {
    // No-op in memory stub
  }

  public async scheduleNotification(
    planned: PlannedLocalNotification,
  ): Promise<{ ok: boolean; nativeIdentifier: string | null; error?: string }> {
    this.counter += 1;
    const nativeIdentifier = `mem_notif_${this.counter}`;
    this.scheduled.push({ nativeIdentifier, planned });
    return { ok: true, nativeIdentifier };
  }

  public async cancelNotification(nativeIdentifier: string): Promise<void> {
    this.scheduled = this.scheduled.filter(
      (s) => s.nativeIdentifier !== nativeIdentifier,
    );
  }

  public async cancelAllFitnessVisionNotifications(): Promise<void> {
    this.scheduled = [];
  }

  public async sendImmediateNotification(
    planned: PlannedLocalNotification,
  ): Promise<{ ok: boolean; nativeIdentifier: string | null; error?: string }> {
    this.counter += 1;
    this.sentImmediate.push(planned);
    return { ok: true, nativeIdentifier: `mem_imm_${this.counter}` };
  }
}

export class NotificationService {
  private readonly adapter: INativeNotificationAdapter;
  private readonly clock: () => number;
  private activeAccountScope = 'guest';
  private generation = 0;

  constructor(options: {
    adapter?: INativeNotificationAdapter;
    clock?: () => number;
  } = {}) {
    this.adapter = options.adapter ?? new InMemoryNotificationAdapter();
    this.clock = options.clock ?? (() => Date.now());
  }

  public getAdapterInfo() {
    return {
      backendName: this.adapter.backendName,
      isAvailable: this.adapter.isAvailable,
    };
  }

  public async getPermissionStatus(): Promise<NotificationPermissionStatus> {
    return this.adapter.getPermissionStatus();
  }

  /**
   * Requests notification permission only after explicit user interaction.
   * Never repeatedly prompts if permission is already DENIED.
   */
  public async requestPermissionIfEligible(): Promise<NotificationPermissionStatus> {
    const current = await this.adapter.getPermissionStatus();
    if (
      current === NotificationPermissionStatus.GRANTED ||
      current === NotificationPermissionStatus.PROVISIONAL ||
      current === NotificationPermissionStatus.DENIED ||
      current === NotificationPermissionStatus.UNAVAILABLE
    ) {
      return current;
    }
    const next = await this.adapter.requestPermission();
    if (
      next === NotificationPermissionStatus.GRANTED ||
      next === NotificationPermissionStatus.PROVISIONAL
    ) {
      await this.adapter.ensureAndroidChannel();
    }
    return next;
  }

  /**
   * Switches account context, increments generation to invalidate late async
   * callbacks, and cancels all pending OS notifications from the previous account.
   */
  public async switchAccount(accountId: string | null): Promise<void> {
    this.generation += 1;
    this.activeAccountScope = accountId ?? 'guest';
    await this.adapter.cancelAllFitnessVisionNotifications();
  }

  /**
   * Reconciles OS scheduled notifications against the deterministic desired plan.
   * Cancels obsolete notifications and avoids scheduling duplicates.
   */
  public async reconcileSchedules(
    planned: readonly PlannedLocalNotification[],
    accountId: string | null,
  ): Promise<{
    ok: boolean;
    records: NotificationDeliveryRecord[];
    staleIgnored?: boolean;
  }> {
    const expectedScope = accountId ?? 'guest';
    const gen = this.generation;
    if (this.activeAccountScope !== expectedScope) {
      return { ok: false, records: [], staleIgnored: true };
    }

    await this.adapter.cancelAllFitnessVisionNotifications();
    if (this.generation !== gen || this.activeAccountScope !== expectedScope) {
      return { ok: false, records: [], staleIgnored: true };
    }

    if (planned.length === 0) {
      return { ok: true, records: [] };
    }

    const perm = await this.adapter.getPermissionStatus();
    if (
      perm !== NotificationPermissionStatus.GRANTED &&
      perm !== NotificationPermissionStatus.PROVISIONAL
    ) {
      return { ok: false, records: [] };
    }

    await this.adapter.ensureAndroidChannel();

    const records: NotificationDeliveryRecord[] = [];
    const seenIds = new Set<string>();
    const now = this.clock();

    for (const item of planned) {
      if (this.generation !== gen || this.activeAccountScope !== expectedScope) {
        await this.adapter.cancelAllFitnessVisionNotifications();
        return { ok: false, records: [], staleIgnored: true };
      }
      if (item.payload.accountScope !== expectedScope) continue;
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);

      const res = await this.adapter.scheduleNotification(item);
      if (res.ok) {
        records.push({
          id: item.id,
          category: item.category,
          scheduledAtMs: now,
          triggerAtMs: item.triggerAtMs,
          nativeIdentifier: res.nativeIdentifier,
        });
      }
    }

    return { ok: true, records };
  }

  public async sendAchievementNotification(params: {
    milestoneId: string;
    title: string;
    body: string;
    accountId: string | null;
  }): Promise<{ ok: boolean }> {
    const scope = params.accountId ?? 'guest';
    const perm = await this.adapter.getPermissionStatus();
    if (
      perm !== NotificationPermissionStatus.GRANTED &&
      perm !== NotificationPermissionStatus.PROVISIONAL
    ) {
      return { ok: false };
    }
    const planned: PlannedLocalNotification = {
      id: `fv_${scope}_ach_${params.milestoneId}`,
      category: NotificationCategory.ACHIEVEMENT,
      title: params.title,
      body: params.body,
      triggerAtMs: this.clock(),
      payload: {
        schemaVersion: NOTIFICATION_SCHEMA_VERSION,
        notificationId: `fv_${scope}_ach_${params.milestoneId}`,
        category: NotificationCategory.ACHIEVEMENT,
        accountScope: scope,
        targetRoute: 'PROGRESS',
        milestoneId: params.milestoneId,
      },
    };
    const res = await this.adapter.sendImmediateNotification(planned);
    return { ok: res.ok };
  }

  public async sendTestNotification(
    accountId: string | null,
  ): Promise<{ ok: boolean; error?: string }> {
    const perm = await this.requestPermissionIfEligible();
    if (
      perm !== NotificationPermissionStatus.GRANTED &&
      perm !== NotificationPermissionStatus.PROVISIONAL
    ) {
      return {
        ok: false,
        error: 'Notification permission is not granted.',
      };
    }
    const scope = accountId ?? 'guest';
    const res = await this.adapter.sendImmediateNotification({
      id: `fv_${scope}_test_${this.clock()}`,
      category: NotificationCategory.WORKOUT_REMINDER,
      title: 'fitnessVision Test Reminder',
      body: 'Local workout reminders are active on this device.',
      triggerAtMs: this.clock(),
      payload: {
        schemaVersion: NOTIFICATION_SCHEMA_VERSION,
        notificationId: `fv_${scope}_test`,
        category: NotificationCategory.WORKOUT_REMINDER,
        accountScope: scope,
        targetRoute: 'WORKOUTS',
      },
    });
    return { ok: res.ok, error: res.error };
  }
}
