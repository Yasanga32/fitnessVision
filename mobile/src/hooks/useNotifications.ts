/**
 * React Hook for Account-Isolated Local Notifications & Reminders (STEP 7.8).
 *
 * - Reconciles local reminders on mount, foreground return, account switch,
 *   preference change, and workout completion.
 * - Routes notification taps via `evaluateNotificationTapNavigation`, never
 *   interrupting `isSessionProtected` or `hasPendingWorkoutRecovery`, and never
 *   activating the camera automatically.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { WorkoutHistoryEntry } from '../types/workout';
import type {
  RecoveryAssessment,
  WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes';
import {
  NotificationPermissionStatus,
  type NotificationPreferences,
  type NotificationStateEnvelope,
  type PlannedLocalNotification,
} from '../notifications/notificationTypes';
import { evaluateNotificationTapNavigation } from '../notifications/notificationPolicy';
import { buildPlannedNotifications } from '../notifications/notificationScheduler';
import { NotificationService } from '../notifications/notificationService';
import { ExpoNotificationAdapter } from '../notifications/expoNotificationAdapter';
import {
  createDefaultNotificationEnvelope,
  NotificationPreferencesRepository,
} from '../notifications/notificationPreferencesRepository';

export interface UseNotificationsParams {
  accountId?: string | null;
  weeklyPlan: WeeklyTrainingPlan;
  completedWorkouts: readonly WorkoutHistoryEntry[];
  recovery: RecoveryAssessment;
  currentWeekGoalMet: boolean;
  isSessionProtected: boolean;
  hasPendingWorkoutRecovery: boolean;
  onNavigateFromNotification: (targetTab: 'WORKOUTS' | 'PROGRESS' | 'HOME') => void;
}

export interface UseNotificationsResult {
  preferences: NotificationPreferences;
  permissionStatus: NotificationPermissionStatus;
  nextScheduledPreview: PlannedLocalNotification | null;
  lastNotice: string | null;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  updatePreferences: (patch: Partial<NotificationPreferences>) => Promise<void>;
  sendTestNotification: () => Promise<void>;
}

export function useNotifications(
  params: UseNotificationsParams,
): UseNotificationsResult {
  const {
    accountId = null,
    weeklyPlan,
    completedWorkouts,
    recovery,
    currentWeekGoalMet,
    isSessionProtected,
    hasPendingWorkoutRecovery,
    onNavigateFromNotification,
  } = params;

  const repoRef = useRef<NotificationPreferencesRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current = new NotificationPreferencesRepository({
      accountNamespace: accountId,
    });
  }
  const serviceRef = useRef<NotificationService | null>(null);
  if (serviceRef.current === null) {
    serviceRef.current = new NotificationService({
      adapter: new ExpoNotificationAdapter(),
    });
  }

  const [envelope, setEnvelope] = useState<NotificationStateEnvelope>(() =>
    createDefaultNotificationEnvelope(),
  );
  const [permissionStatus, setPermissionStatus] =
    useState<NotificationPermissionStatus>(
      NotificationPermissionStatus.UNDETERMINED,
    );
  const [lastNotice, setLastNotice] = useState<string | null>(null);
  const [reconcileTick, setReconcileTick] = useState<number>(0);

  // Switch account: cancel previous account's pending reminders & reload prefs
  useEffect(() => {
    let mounted = true;
    repoRef.current!.setAccountNamespace(accountId);
    void (async () => {
      await serviceRef.current!.switchAccount(accountId);
      const [loaded, perm] = await Promise.all([
        repoRef.current!.loadState(),
        serviceRef.current!.getPermissionStatus(),
      ]);
      if (!mounted) return;
      setEnvelope(loaded.state);
      setPermissionStatus(perm);
    })();
    return () => {
      mounted = false;
    };
  }, [accountId]);

  // Reconcile when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (status === 'active') {
        setReconcileTick((t) => t + 1);
      }
    });
    return () => sub.remove();
  }, []);

  // Listen to notification taps safely
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const data = resp.notification.request.content.data;
      const decision = evaluateNotificationTapNavigation({
        rawPayload: data,
        activeAccountId: accountId,
        isSessionProtected,
        hasPendingWorkoutRecovery,
      });
      if (decision.allowed && decision.targetTab) {
        onNavigateFromNotification(decision.targetTab);
      }
    });
    return () => sub.remove();
  }, [
    accountId,
    isSessionProtected,
    hasPendingWorkoutRecovery,
    onNavigateFromNotification,
  ]);

  const plannedNotifications = useMemo<PlannedLocalNotification[]>(
    () =>
      buildPlannedNotifications({
        preferences: envelope.preferences,
        accountId,
        weeklyPlan,
        completedWorkouts,
        recovery,
        currentWeekGoalMet,
        nowMs: Date.now(),
      }),
    [
      envelope.preferences,
      accountId,
      weeklyPlan,
      completedWorkouts,
      recovery,
      currentWeekGoalMet,
      reconcileTick,
    ],
  );

  // Reconcile native OS schedules when desired plan changes (never during active sets)
  useEffect(() => {
    if (isSessionProtected) return;
    void serviceRef.current!.reconcileSchedules(plannedNotifications, accountId);
  }, [plannedNotifications, accountId, isSessionProtected]);

  const setNotificationsEnabled = useCallback(
    async (enabled: boolean) => {
      setLastNotice(null);
      if (enabled) {
        const perm = await serviceRef.current!.requestPermissionIfEligible();
        setPermissionStatus(perm);
        if (
          perm !== NotificationPermissionStatus.GRANTED &&
          perm !== NotificationPermissionStatus.PROVISIONAL
        ) {
          setLastNotice(
            perm === NotificationPermissionStatus.DENIED
              ? 'Permission denied. Enable notifications for fitnessVision in device Settings.'
              : 'Notifications are unavailable on this platform.',
          );
          return;
        }
      }
      const saved = await repoRef.current!.saveState({
        ...envelope,
        preferences: { ...envelope.preferences, enabled },
      });
      setEnvelope(saved.state);
    },
    [envelope],
  );

  const updatePreferences = useCallback(
    async (patch: Partial<NotificationPreferences>) => {
      const saved = await repoRef.current!.saveState({
        ...envelope,
        preferences: {
          ...envelope.preferences,
          ...patch,
          quietHours: patch.quietHours
            ? { ...envelope.preferences.quietHours, ...patch.quietHours }
            : envelope.preferences.quietHours,
        },
      });
      setEnvelope(saved.state);
    },
    [envelope],
  );

  const sendTestNotification = useCallback(async () => {
    const res = await serviceRef.current!.sendTestNotification(accountId);
    const perm = await serviceRef.current!.getPermissionStatus();
    setPermissionStatus(perm);
    setLastNotice(
      res.ok
        ? 'Test notification sent.'
        : (res.error ?? 'Could not deliver test notification.'),
    );
  }, [accountId]);

  return {
    preferences: envelope.preferences,
    permissionStatus,
    nextScheduledPreview: plannedNotifications[0] ?? null,
    lastNotice,
    setNotificationsEnabled,
    updatePreferences,
    sendTestNotification,
  };
}
