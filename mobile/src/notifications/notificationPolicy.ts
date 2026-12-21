/**
 * Notification Safety, Quiet Hours, Payload Validation & Routing Policy
 * (STEP 7.8, Sections 8, 9 & 10).
 *
 * - Enforces quiet hours (including overnight spans like 22:00 -> 07:00).
 * - Validates notification tap payloads and account scope so stale taps from
 *   a previous account can never expose another account's records.
 * - Never activates the camera or interrupts `isSessionProtected` / recovery.
 */

import {
  NOTIFICATION_SCHEMA_VERSION,
  NotificationCategory,
  type NotificationPayload,
  type QuietHoursConfig,
} from './notificationTypes.ts';

export function isLocalHourInQuietHours(
  hour: number,
  quietHours: QuietHoursConfig,
): boolean {
  if (!quietHours.enabled) return false;
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const start = ((Math.floor(quietHours.startHour) % 24) + 24) % 24;
  const end = ((Math.floor(quietHours.endHour) % 24) + 24) % 24;

  if (start === end) return false;
  if (start < end) {
    return h >= start && h < end;
  }
  // Overnight quiet hours (e.g. 22:00 -> 07:00)
  return h >= start || h < end;
}

/**
 * Adjusts a local trigger timestamp out of quiet hours if needed by shifting
 * to `quietHours.endHour:00` local time.
 */
export function adjustTriggerForQuietHours(
  triggerAtMs: number,
  quietHours: QuietHoursConfig,
): number {
  if (!quietHours.enabled) return triggerAtMs;
  const d = new Date(triggerAtMs);
  if (!isLocalHourInQuietHours(d.getHours(), quietHours)) {
    return triggerAtMs;
  }
  const start = ((Math.floor(quietHours.startHour) % 24) + 24) % 24;
  const end = ((Math.floor(quietHours.endHour) % 24) + 24) % 24;
  const adjusted = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    end,
    0,
    0,
    0,
  );
  // If quiet hours wrap midnight and we're in the late-night portion (>= start), move to next morning
  if (start > end && d.getHours() >= start) {
    adjusted.setDate(adjusted.getDate() + 1);
  }
  return adjusted.getTime();
}

const VALID_CATEGORIES = new Set<string>(Object.values(NotificationCategory));
const VALID_ROUTES = new Set<string>(['WORKOUTS', 'PROGRESS', 'HOME']);

export interface NotificationNavigationDecision {
  allowed: boolean;
  targetTab: 'WORKOUTS' | 'PROGRESS' | 'HOME' | null;
  reason?: string;
}

/**
 * Validates an incoming notification tap payload against schema version,
 * active account scope, and protected workout session state.
 * Never routes to AI_TRAINER or activates the camera automatically.
 */
export function evaluateNotificationTapNavigation(params: {
  rawPayload: unknown;
  activeAccountId: string | null;
  isSessionProtected: boolean;
  hasPendingWorkoutRecovery: boolean;
}): NotificationNavigationDecision {
  const {
    rawPayload,
    activeAccountId,
    isSessionProtected,
    hasPendingWorkoutRecovery,
  } = params;

  if (isSessionProtected) {
    return {
      allowed: false,
      targetTab: null,
      reason: 'Notification navigation deferred during active workout or camera setup.',
    };
  }
  if (hasPendingWorkoutRecovery) {
    return {
      allowed: false,
      targetTab: null,
      reason: 'Unfinished workout recovery takes precedence over notification routing.',
    };
  }
  if (typeof rawPayload !== 'object' || rawPayload === null) {
    return { allowed: false, targetTab: null, reason: 'Invalid notification payload.' };
  }

  const p = rawPayload as Partial<NotificationPayload>;
  if (
    p.schemaVersion !== NOTIFICATION_SCHEMA_VERSION ||
    typeof p.category !== 'string' ||
    !VALID_CATEGORIES.has(p.category) ||
    typeof p.accountScope !== 'string' ||
    typeof p.targetRoute !== 'string' ||
    !VALID_ROUTES.has(p.targetRoute)
  ) {
    return { allowed: false, targetTab: null, reason: 'Malformed notification payload.' };
  }

  const expectedScope = activeAccountId ?? 'guest';
  if (p.accountScope !== expectedScope) {
    return {
      allowed: false,
      targetTab: null,
      reason: 'Ignored notification belonging to a different account.',
    };
  }

  return {
    allowed: true,
    targetTab: p.targetRoute as 'WORKOUTS' | 'PROGRESS' | 'HOME',
  };
}
