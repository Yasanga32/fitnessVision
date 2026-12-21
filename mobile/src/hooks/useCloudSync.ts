/**
 * Non-Blocking Offline-First Cloud Sync Hook (STEP 7.3, Section 6 & 7).
 *
 * Never blocks camera tracking, pose inference, or active workout execution.
 * Automatically pauses network sync while `isSessionProtected` is true.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthMode, type AuthState } from '../types/auth';
import type { UserProfile } from '../types/profile';
import type { WorkoutHistoryEntry } from '../types/workout';
import {
  ProfileConflictStrategy,
  SyncStatus,
  type MigrationSummary,
  type SyncStateSnapshot,
} from '../types/sync';
import { resolveSupabaseConfig } from '../cloud/supabaseConfig';
import { SupabaseCloudTransport } from '../cloud/supabaseCloudTransport';
import { CloudSyncService } from '../cloud/cloudSyncService';

export interface UseCloudSyncParams {
  authState: AuthState;
  isSessionProtected: boolean;
  getValidAccessToken: () => Promise<string | null>;
  service?: CloudSyncService;
}

export interface UseCloudSyncResult {
  syncSnapshot: SyncStateSnapshot;
  lastMigrationSummary: MigrationSummary | null;
  triggerManualSync: () => Promise<SyncStateSnapshot>;
  syncProfileUpdate: (profile: UserProfile) => Promise<void>;
  syncWorkoutCompleted: (entry: WorkoutHistoryEntry) => Promise<void>;
  syncWorkoutDeleted: (workoutId: string) => Promise<void>;
  migrateGuestData: (params: {
    localProfile: UserProfile;
    localWorkouts: readonly WorkoutHistoryEntry[];
    includeWorkoutHistory: boolean;
    conflictStrategy?: ProfileConflictStrategy;
  }) => Promise<MigrationSummary | null>;
  clearDeletedAccountSyncState: (accountId: string) => Promise<void>;
}

export function useCloudSync(params: UseCloudSyncParams): UseCloudSyncResult {
  const { authState, isSessionProtected, getValidAccessToken, service: injected } =
    params;

  const serviceRef = useRef<CloudSyncService | null>(null);
  if (serviceRef.current === null) {
    const config = resolveSupabaseConfig();
    serviceRef.current =
      injected ??
      new CloudSyncService({
        transport: new SupabaseCloudTransport(config),
      });
  }
  const service = serviceRef.current;

  const [syncSnapshot, setSyncSnapshot] = useState<SyncStateSnapshot>(() =>
    service.getSnapshot(),
  );
  const [lastMigrationSummary, setLastMigrationSummary] =
    useState<MigrationSummary | null>(null);

  // Switch active sync account cleanly on sign-in / sign-out
  useEffect(() => {
    let mounted = true;
    const accountId =
      authState.mode === AuthMode.AUTHENTICATED && authState.user
        ? authState.user.id
        : null;
    void service.setActiveAccount(accountId).then((snap) => {
      if (mounted) {
        setSyncSnapshot(snap);
      }
    });
    return () => {
      mounted = false;
    };
  }, [authState.mode, authState.user?.id, service]);

  const flushIfSafe = useCallback(
    async (forceRetry: boolean): Promise<SyncStateSnapshot> => {
      if (
        authState.mode !== AuthMode.AUTHENTICATED ||
        !authState.isConfigured ||
        isSessionProtected
      ) {
        return service.getSnapshot();
      }
      const token = await getValidAccessToken();
      if (!token) {
        const snap = service.getSnapshot();
        setSyncSnapshot(snap);
        return snap;
      }
      const snap = await service.flushQueue(token, { forceRetry });
      setSyncSnapshot(snap);
      return snap;
    },
    [
      authState.mode,
      authState.isConfigured,
      isSessionProtected,
      getValidAccessToken,
      service,
    ],
  );

  // Flush queued items opportunistically when idle (never during active sets)
  useEffect(() => {
    if (
      authState.mode === AuthMode.AUTHENTICATED &&
      authState.isConfigured &&
      !isSessionProtected &&
      syncSnapshot.pendingCount > 0 &&
      syncSnapshot.status !== SyncStatus.SYNCING
    ) {
      void flushIfSafe(false);
    }
  }, [
    authState.mode,
    authState.isConfigured,
    isSessionProtected,
    syncSnapshot.pendingCount,
    syncSnapshot.status,
    flushIfSafe,
  ]);

  const triggerManualSync = useCallback(async (): Promise<SyncStateSnapshot> => {
    return flushIfSafe(true);
  }, [flushIfSafe]);

  const syncProfileUpdate = useCallback(
    async (profile: UserProfile) => {
      if (authState.mode !== AuthMode.AUTHENTICATED || !authState.user) return;
      await service.enqueueProfileUpsert(profile);
      setSyncSnapshot(service.getSnapshot());
      if (!isSessionProtected) {
        void flushIfSafe(false);
      }
    },
    [authState.mode, authState.user, isSessionProtected, service, flushIfSafe],
  );

  const syncWorkoutCompleted = useCallback(
    async (entry: WorkoutHistoryEntry) => {
      if (authState.mode !== AuthMode.AUTHENTICATED || !authState.user) return;
      await service.enqueueWorkoutUpsert(entry);
      setSyncSnapshot(service.getSnapshot());
      if (!isSessionProtected) {
        void flushIfSafe(false);
      }
    },
    [authState.mode, authState.user, isSessionProtected, service, flushIfSafe],
  );

  const syncWorkoutDeleted = useCallback(
    async (workoutId: string) => {
      if (authState.mode !== AuthMode.AUTHENTICATED || !authState.user) return;
      await service.enqueueWorkoutDelete(workoutId);
      setSyncSnapshot(service.getSnapshot());
      if (!isSessionProtected) {
        void flushIfSafe(false);
      }
    },
    [authState.mode, authState.user, isSessionProtected, service, flushIfSafe],
  );

  const migrateGuestData = useCallback(
    async (migParams: {
      localProfile: UserProfile;
      localWorkouts: readonly WorkoutHistoryEntry[];
      includeWorkoutHistory: boolean;
      conflictStrategy?: ProfileConflictStrategy;
    }): Promise<MigrationSummary | null> => {
      if (authState.mode !== AuthMode.AUTHENTICATED || !authState.user) {
        return null;
      }
      const token = await getValidAccessToken();
      if (!token) return null;
      const summary = await service.migrateGuestDataToAccount({
        accountId: authState.user.id,
        accessToken: token,
        localProfile: migParams.localProfile,
        localWorkouts: migParams.localWorkouts,
        includeWorkoutHistory: migParams.includeWorkoutHistory,
        conflictStrategy: migParams.conflictStrategy,
      });
      setLastMigrationSummary(summary);
      setSyncSnapshot(service.getSnapshot());
      return summary;
    },
    [authState.mode, authState.user, getValidAccessToken, service],
  );

  const clearDeletedAccountSyncState = useCallback(
    async (accountId: string) => {
      await service.clearAccountSyncState(accountId);
      setSyncSnapshot(service.getSnapshot());
    },
    [service],
  );

  return {
    syncSnapshot,
    lastMigrationSummary,
    triggerManualSync,
    syncProfileUpdate,
    syncWorkoutCompleted,
    syncWorkoutDeleted,
    migrateGuestData,
    clearDeletedAccountSyncState,
  };
}
