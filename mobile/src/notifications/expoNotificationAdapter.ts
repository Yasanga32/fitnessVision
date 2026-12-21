/**
 * Native Expo Notifications Adapter (STEP 7.8, Section 3).
 *
 * Isolated from Node 22 unit tests. Local notifications ONLY (no push tokens,
 * no Firebase, no privileged Android SCHEDULE_EXACT_ALARM).
 */

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  ANDROID_NOTIFICATION_CHANNEL_ID,
  NotificationPermissionStatus,
  type INativeNotificationAdapter,
  type PlannedLocalNotification,
} from './notificationTypes';

let handlerConfigured = false;

function ensureForegroundHandler(): void {
  if (handlerConfigured) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    handlerConfigured = true;
  } catch {
    // Ignore when native module is unavailable
  }
}

function mapExpoPermission(
  raw: Notifications.NotificationPermissionsStatus,
): NotificationPermissionStatus {
  if (raw.granted) {
    return NotificationPermissionStatus.GRANTED;
  }
  if (raw.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) {
    return NotificationPermissionStatus.PROVISIONAL;
  }
  if (raw.status === 'denied') {
    return NotificationPermissionStatus.DENIED;
  }
  return NotificationPermissionStatus.UNDETERMINED;
}

export class ExpoNotificationAdapter implements INativeNotificationAdapter {
  public readonly backendName = 'expo-notifications';
  public readonly isAvailable = Platform.OS === 'android' || Platform.OS === 'ios';

  constructor() {
    ensureForegroundHandler();
  }

  public async getPermissionStatus(): Promise<NotificationPermissionStatus> {
    if (!this.isAvailable) return NotificationPermissionStatus.UNAVAILABLE;
    try {
      const status = await Notifications.getPermissionsAsync();
      return mapExpoPermission(status);
    } catch {
      return NotificationPermissionStatus.UNAVAILABLE;
    }
  }

  public async requestPermission(): Promise<NotificationPermissionStatus> {
    if (!this.isAvailable) return NotificationPermissionStatus.UNAVAILABLE;
    try {
      const status = await Notifications.requestPermissionsAsync();
      return mapExpoPermission(status);
    } catch {
      return NotificationPermissionStatus.UNAVAILABLE;
    }
  }

  public async ensureAndroidChannel(): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      await Notifications.setNotificationChannelAsync(
        ANDROID_NOTIFICATION_CHANNEL_ID,
        {
          name: 'Workout & Recovery Reminders',
          importance: Notifications.AndroidImportance.DEFAULT,
          vibrationPattern: [0, 150],
          lightColor: '#A3FF12',
        },
      );
    } catch {
      // Non-fatal if channel creation fails
    }
  }

  public async scheduleNotification(
    planned: PlannedLocalNotification,
  ): Promise<{ ok: boolean; nativeIdentifier: string | null; error?: string }> {
    if (!this.isAvailable) {
      return { ok: false, nativeIdentifier: null, error: 'Notifications unavailable on this platform.' };
    }
    try {
      const nativeIdentifier = await Notifications.scheduleNotificationAsync({
        content: {
          title: planned.title,
          body: planned.body,
          data: planned.payload as unknown as Record<string, unknown>,
          ...(Platform.OS === 'android'
            ? { channelId: ANDROID_NOTIFICATION_CHANNEL_ID }
            : {}),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(planned.triggerAtMs),
        },
      });
      return { ok: true, nativeIdentifier };
    } catch (err) {
      return {
        ok: false,
        nativeIdentifier: null,
        error: err instanceof Error ? err.message : 'Failed to schedule notification.',
      };
    }
  }

  public async cancelNotification(nativeIdentifier: string): Promise<void> {
    if (!this.isAvailable) return;
    try {
      await Notifications.cancelScheduledNotificationAsync(nativeIdentifier);
    } catch {
      // Ignore
    }
  }

  public async cancelAllFitnessVisionNotifications(): Promise<void> {
    if (!this.isAvailable) return;
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
    } catch {
      // Ignore
    }
  }

  public async sendImmediateNotification(
    planned: PlannedLocalNotification,
  ): Promise<{ ok: boolean; nativeIdentifier: string | null; error?: string }> {
    if (!this.isAvailable) {
      return { ok: false, nativeIdentifier: null, error: 'Notifications unavailable.' };
    }
    try {
      const nativeIdentifier = await Notifications.scheduleNotificationAsync({
        content: {
          title: planned.title,
          body: planned.body,
          data: planned.payload as unknown as Record<string, unknown>,
          ...(Platform.OS === 'android'
            ? { channelId: ANDROID_NOTIFICATION_CHANNEL_ID }
            : {}),
        },
        trigger: null,
      });
      return { ok: true, nativeIdentifier };
    } catch (err) {
      return {
        ok: false,
        nativeIdentifier: null,
        error: err instanceof Error ? err.message : 'Failed to deliver notification.',
      };
    }
  }
}
