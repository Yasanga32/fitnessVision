/**
 * Strongly Typed Offline-First Cloud Sync & Migration Contracts (STEP 7.3).
 */

import type { UserProfile } from './profile.ts';
import type { WorkoutHistoryEntry } from './workout.ts';

export const SyncStatus = {
  IDLE: 'IDLE',
  SYNCING: 'SYNCING',
  SYNCED: 'SYNCED',
  OFFLINE: 'OFFLINE',
  ERROR: 'ERROR',
  DISABLED: 'DISABLED',
} as const;

export type SyncStatus = (typeof SyncStatus)[keyof typeof SyncStatus];

export const SyncOperationType = {
  UPSERT_PROFILE: 'UPSERT_PROFILE',
  UPSERT_WORKOUT: 'UPSERT_WORKOUT',
  DELETE_WORKOUT: 'DELETE_WORKOUT',
} as const;

export type SyncOperationType =
  (typeof SyncOperationType)[keyof typeof SyncOperationType];

export interface SyncQueueItem {
  id: string;
  accountId: string;
  operation: SyncOperationType;
  entityId: string;
  payload: unknown;
  createdAtMs: number;
  attempts: number;
  nextRetryAtMs: number;
  lastError: string | null;
}

export const ProfileConflictStrategy = {
  KEEP_CLOUD: 'KEEP_CLOUD',
  KEEP_LOCAL: 'KEEP_LOCAL',
  MERGE_PREFER_CLOUD: 'MERGE_PREFER_CLOUD',
} as const;

export type ProfileConflictStrategy =
  (typeof ProfileConflictStrategy)[keyof typeof ProfileConflictStrategy];

export interface CloudProfileRecord {
  userId: string;
  localProfileId: string | null;
  schemaVersion: number;
  displayName: string | null;
  onboardingStatus: UserProfile['onboardingStatus'];
  onboardingStepIndex: number;
  preferences: UserProfile['preferences'];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MigrationSummary {
  ok: boolean;
  accountId: string;
  profileMigrated: boolean;
  profileConflictDetected: boolean;
  resolvedProfile: UserProfile;
  workoutsQueuedCount: number;
  workoutsSyncedCount: number;
  workoutsSkippedCount: number;
  localDataPreserved: boolean;
  error?: string;
}

export interface SyncStateSnapshot {
  status: SyncStatus;
  accountId: string | null;
  pendingCount: number;
  lastSyncedAtMs: number | null;
  lastError: string | null;
  isOnline: boolean;
}

export interface CloudSyncTransport {
  fetchProfile(accountId: string, accessToken: string): Promise<CloudProfileRecord | null>;
  upsertProfile(
    accountId: string,
    accessToken: string,
    profile: UserProfile,
  ): Promise<{ ok: boolean; error?: string }>;
  fetchWorkouts(
    accountId: string,
    accessToken: string,
  ): Promise<{ ok: boolean; entries: WorkoutHistoryEntry[]; deletedIds: string[]; error?: string }>;
  upsertWorkout(
    accountId: string,
    accessToken: string,
    entry: WorkoutHistoryEntry,
  ): Promise<{ ok: boolean; error?: string }>;
  deleteWorkout(
    accountId: string,
    accessToken: string,
    workoutId: string,
    deletedAtMs: number,
  ): Promise<{ ok: boolean; error?: string }>;
}
