/**
 * Strongly Typed Local Notifications & Reminders Contracts (STEP 7.8).
 *
 * Local notifications ONLY — no push tokens, no Firebase, no Supabase push,
 * and no paid APIs. Uses `as const` + union types for Node 22 compatibility.
 */

import type { TrainingDay } from '../types/profile.ts';

export const NOTIFICATION_SCHEMA_VERSION = 1 as const;
export const NOTIFICATION_STORAGE_KEY = 'fitnessVision.notifications.v1' as const;
export const ANDROID_NOTIFICATION_CHANNEL_ID = 'fitnessvision_reminders' as const;

export const NotificationCategory = {
  WORKOUT_REMINDER: 'WORKOUT_REMINDER',
  RECOVERY_REMINDER: 'RECOVERY_REMINDER',
  WEEKLY_SUMMARY: 'WEEKLY_SUMMARY',
  ACHIEVEMENT: 'ACHIEVEMENT',
} as const;

export type NotificationCategory =
  (typeof NotificationCategory)[keyof typeof NotificationCategory];

export const NotificationPermissionStatus = {
  UNDETERMINED: 'UNDETERMINED',
  GRANTED: 'GRANTED',
  DENIED: 'DENIED',
  PROVISIONAL: 'PROVISIONAL',
  UNAVAILABLE: 'UNAVAILABLE',
} as const;

export type NotificationPermissionStatus =
  (typeof NotificationPermissionStatus)[keyof typeof NotificationPermissionStatus];

export interface QuietHoursConfig {
  enabled: boolean;
  /** 0..23 local hour (default 22 = 10 PM). */
  startHour: number;
  /** 0..23 local hour (default 7 = 7 AM). */
  endHour: number;
}

export interface NotificationPreferences {
  /** Disabled by default until the user explicitly opts in (Section 6). */
  enabled: boolean;
  workoutRemindersEnabled: boolean;
  recoveryRemindersEnabled: boolean;
  weeklySummaryEnabled: boolean;
  achievementNotificationsEnabled: boolean;
  /** Local hour 0..23 (default 18 = 6:00 PM). */
  reminderHour: number;
  /** Local minute 0..59 (default 0). */
  reminderMinute: number;
  /** Selected training days for workout reminders (falls back to weekly plan if empty). */
  reminderDays: TrainingDay[];
  quietHours: QuietHoursConfig;
  /** Configurable max notifications per week (sustainable engagement cap). */
  maxNotificationsPerWeek: number;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: false,
  workoutRemindersEnabled: true,
  recoveryRemindersEnabled: false,
  weeklySummaryEnabled: true,
  achievementNotificationsEnabled: true,
  reminderHour: 18,
  reminderMinute: 0,
  reminderDays: [],
  quietHours: {
    enabled: true,
    startHour: 22,
    endHour: 7,
  },
  maxNotificationsPerWeek: 7,
};

export interface NotificationPayload {
  schemaVersion: typeof NOTIFICATION_SCHEMA_VERSION;
  notificationId: string;
  category: NotificationCategory;
  accountScope: string; // 'guest' or authenticated accountId
  targetRoute: 'WORKOUTS' | 'PROGRESS' | 'HOME';
  programId?: string | null;
  milestoneId?: string | null;
}

export interface PlannedLocalNotification {
  /** Stable deterministic ID preventing duplicate schedules. */
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  triggerAtMs: number;
  payload: NotificationPayload;
}

export interface NotificationDeliveryRecord {
  id: string;
  category: NotificationCategory;
  scheduledAtMs: number;
  triggerAtMs: number;
  nativeIdentifier: string | null;
}

export interface NotificationStateEnvelope {
  schemaVersion: typeof NOTIFICATION_SCHEMA_VERSION;
  updatedAtMs: number;
  preferences: NotificationPreferences;
  /** Tracks which achievement/milestone notifications were already sent. */
  sentMilestoneNotificationIds: string[];
  scheduledRecords: NotificationDeliveryRecord[];
}

export interface INativeNotificationAdapter {
  readonly backendName: string;
  readonly isAvailable: boolean;
  getPermissionStatus(): Promise<NotificationPermissionStatus>;
  requestPermission(): Promise<NotificationPermissionStatus>;
  ensureAndroidChannel(): Promise<void>;
  scheduleNotification(
    planned: PlannedLocalNotification,
  ): Promise<{ ok: boolean; nativeIdentifier: string | null; error?: string }>;
  cancelNotification(nativeIdentifier: string): Promise<void>;
  cancelAllFitnessVisionNotifications(): Promise<void>;
  sendImmediateNotification(
    planned: PlannedLocalNotification,
  ): Promise<{ ok: boolean; nativeIdentifier: string | null; error?: string }>;
}
