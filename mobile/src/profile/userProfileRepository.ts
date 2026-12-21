/**
 * Durable Local User Profile Repository (STEP 7.2, Section 4).
 *
 * Reuses the existing `KeyValueStorage` abstraction (`AsyncStorage` on native,
 * `localStorage` on web, `InMemoryKeyValueStorage` in tests) under its own
 * versioned key (`fitnessVision.userProfile.v1`).
 *
 * Strictly isolated from workout history (`fitnessVision.workoutHistory.v1`)
 * and research datasets — resetting preferences never deletes workout history.
 */

import {
  DEFAULT_USER_PREFERENCES,
  ExperienceLevel,
  FitnessGoal,
  OnboardingStatus,
  PREFERRED_DURATION_OPTIONS,
  TrainingDay,
  USER_PROFILE_SCHEMA_VERSION,
  USER_PROFILE_STORAGE_KEY,
  UserEquipmentOption,
  type IUserProfileRepository,
  type PreferredWorkoutDurationMin,
  type ProfileLoadResult,
  type ProfileSaveResult,
  type UserPreferences,
  type UserProfile,
} from '../types/profile.ts';
import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';

const VALID_GOALS = new Set<string>(Object.values(FitnessGoal));
const VALID_LEVELS = new Set<string>(Object.values(ExperienceLevel));
const VALID_EQUIPMENT = new Set<string>(Object.values(UserEquipmentOption));
const VALID_DURATIONS = new Set<number>(PREFERRED_DURATION_OPTIONS);
const VALID_DAYS = new Set<string>(Object.values(TrainingDay));
const VALID_ONBOARDING_STATUSES = new Set<string>(
  Object.values(OnboardingStatus),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeDisplayName(name: string | null | undefined): string | null {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().slice(0, 40);
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizePreferences(raw: unknown): UserPreferences {
  if (!isRecord(raw)) {
    return { ...DEFAULT_USER_PREFERENCES, preferredTrainingDays: [] };
  }
  const fitnessGoal =
    typeof raw.fitnessGoal === 'string' && VALID_GOALS.has(raw.fitnessGoal)
      ? (raw.fitnessGoal as FitnessGoal)
      : DEFAULT_USER_PREFERENCES.fitnessGoal;
  const experienceLevel =
    typeof raw.experienceLevel === 'string' &&
    VALID_LEVELS.has(raw.experienceLevel)
      ? (raw.experienceLevel as ExperienceLevel)
      : DEFAULT_USER_PREFERENCES.experienceLevel;
  const availableEquipment =
    typeof raw.availableEquipment === 'string' &&
    VALID_EQUIPMENT.has(raw.availableEquipment)
      ? (raw.availableEquipment as UserEquipmentOption)
      : DEFAULT_USER_PREFERENCES.availableEquipment;
  const preferredDurationMin =
    typeof raw.preferredDurationMin === 'number' &&
    VALID_DURATIONS.has(raw.preferredDurationMin)
      ? (raw.preferredDurationMin as PreferredWorkoutDurationMin)
      : DEFAULT_USER_PREFERENCES.preferredDurationMin;
  const preferredTrainingDays = Array.isArray(raw.preferredTrainingDays)
    ? Array.from(
        new Set(
          raw.preferredTrainingDays.filter(
            (d): d is TrainingDay => typeof d === 'string' && VALID_DAYS.has(d),
          ),
        ),
      )
    : [];

  return {
    fitnessGoal,
    experienceLevel,
    availableEquipment,
    preferredDurationMin,
    preferredTrainingDays,
  };
}

function isValidStoredProfile(raw: unknown): raw is UserProfile {
  if (!isRecord(raw)) return false;
  return (
    raw.schemaVersion === USER_PROFILE_SCHEMA_VERSION &&
    typeof raw.localProfileId === 'string' &&
    raw.localProfileId.length > 0 &&
    (raw.accountId === null || typeof raw.accountId === 'string') &&
    (raw.displayName === null || typeof raw.displayName === 'string') &&
    isRecord(raw.preferences) &&
    typeof raw.onboardingStatus === 'string' &&
    VALID_ONBOARDING_STATUSES.has(raw.onboardingStatus) &&
    typeof raw.onboardingStepIndex === 'number' &&
    Number.isInteger(raw.onboardingStepIndex) &&
    raw.onboardingStepIndex >= 0 &&
    typeof raw.createdAtMs === 'number' &&
    Number.isFinite(raw.createdAtMs) &&
    typeof raw.updatedAtMs === 'number' &&
    Number.isFinite(raw.updatedAtMs)
  );
}

export class UserProfileRepository implements IUserProfileRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;
  private accountNamespace: string | null = null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(
    storage?: KeyValueStorage,
    clock: () => number = () => Date.now(),
    accountNamespace: string | null = null,
  ) {
    this.storage = storage ?? createDefaultWorkoutStorage();
    this.clock = clock;
    this.accountNamespace = accountNamespace;
  }

  private getStorageKey(): string {
    return this.accountNamespace
      ? `${USER_PROFILE_STORAGE_KEY}.account.${this.accountNamespace}`
      : USER_PROFILE_STORAGE_KEY;
  }

  public setAccountNamespace(accountId: string | null): void {
    this.accountNamespace = accountId && accountId.trim().length > 0 ? accountId.trim() : null;
  }

  public getAccountNamespace(): string | null {
    return this.accountNamespace;
  }

  public getStorageInfo(): { backendName: string; isPersistent: boolean } {
    return {
      backendName: this.storage.backendName,
      isPersistent: this.storage.isPersistent,
    };
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(task, task);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private buildDefaultProfile(patch: Partial<UserProfile> = {}): UserProfile {
    const now = this.clock();
    return {
      schemaVersion: USER_PROFILE_SCHEMA_VERSION,
      localProfileId:
        patch.localProfileId ?? `local_profile_${now}_${Math.floor(Math.random() * 10000)}`,
      accountId: patch.accountId ?? null,
      displayName: sanitizeDisplayName(patch.displayName),
      preferences: sanitizePreferences(patch.preferences),
      onboardingStatus: patch.onboardingStatus ?? OnboardingStatus.NOT_STARTED,
      onboardingStepIndex: Math.max(0, Math.min(5, Math.floor(patch.onboardingStepIndex ?? 0))),
      createdAtMs: patch.createdAtMs ?? now,
      updatedAtMs: patch.updatedAtMs ?? now,
    };
  }

  public async loadProfile(): Promise<ProfileLoadResult> {
    try {
      const raw = await this.storage.getItem(this.getStorageKey());
      if (raw === null) {
        return { ok: true, profile: null, recoveredFromCorruption: false };
      }
      const parsed: unknown = JSON.parse(raw);
      if (!isValidStoredProfile(parsed)) {
        const recovered = this.buildDefaultProfile({
          onboardingStatus: OnboardingStatus.NOT_STARTED,
        });
        await this.storage.setItem(
          this.getStorageKey(),
          JSON.stringify(recovered),
        );
        return {
          ok: true,
          profile: recovered,
          recoveredFromCorruption: true,
          error: 'Stored profile was invalid and has been safely reset to defaults.',
        };
      }
      return {
        ok: true,
        profile: {
          ...parsed,
          displayName: sanitizeDisplayName(parsed.displayName),
          preferences: sanitizePreferences(parsed.preferences),
        },
        recoveredFromCorruption: false,
      };
    } catch (err) {
      const recovered = this.buildDefaultProfile({
        onboardingStatus: OnboardingStatus.NOT_STARTED,
      });
      return {
        ok: false,
        profile: recovered,
        recoveredFromCorruption: true,
        error:
          err instanceof Error
            ? `Unable to load local profile: ${err.message}`
            : 'Unable to load local profile.',
      };
    }
  }

  public createProfile(patch: Partial<UserProfile> = {}): Promise<ProfileSaveResult> {
    return this.enqueue(async () => {
      const profile = this.buildDefaultProfile(patch);
      try {
        await this.storage.setItem(
          this.getStorageKey(),
          JSON.stringify(profile),
        );
        return { ok: true, profile };
      } catch (err) {
        return {
          ok: false,
          profile,
          error: err instanceof Error ? err.message : 'Failed to save profile.',
        };
      }
    });
  }

  public updateProfile(patch: Partial<UserProfile>): Promise<ProfileSaveResult> {
    return this.enqueue(async () => {
      const loaded = await this.loadProfile();
      const base = loaded.profile ?? this.buildDefaultProfile();
      const now = this.clock();
      const updated: UserProfile = {
        ...base,
        accountId:
          patch.accountId !== undefined ? patch.accountId : base.accountId,
        displayName:
          patch.displayName !== undefined
            ? sanitizeDisplayName(patch.displayName)
            : base.displayName,
        preferences: patch.preferences
          ? sanitizePreferences({ ...base.preferences, ...patch.preferences })
          : base.preferences,
        onboardingStatus: patch.onboardingStatus ?? base.onboardingStatus,
        onboardingStepIndex:
          patch.onboardingStepIndex !== undefined
            ? Math.max(0, Math.min(5, Math.floor(patch.onboardingStepIndex)))
            : base.onboardingStepIndex,
        updatedAtMs: now,
      };
      try {
        await this.storage.setItem(
          this.getStorageKey(),
          JSON.stringify(updated),
        );
        return { ok: true, profile: updated };
      } catch (err) {
        return {
          ok: false,
          profile: updated,
          error: err instanceof Error ? err.message : 'Failed to update profile.',
        };
      }
    });
  }

  public saveOnboardingProgress(
    stepIndex: number,
    preferencesPatch?: Partial<UserPreferences>,
    displayName?: string | null,
  ): Promise<ProfileSaveResult> {
    return this.updateProfile({
      onboardingStatus: OnboardingStatus.IN_PROGRESS,
      onboardingStepIndex: stepIndex,
      preferences: preferencesPatch
        ? ({ ...preferencesPatch } as UserPreferences)
        : undefined,
      displayName,
    });
  }

  public resetPreferences(): Promise<ProfileSaveResult> {
    return this.updateProfile({
      preferences: {
        ...DEFAULT_USER_PREFERENCES,
        preferredTrainingDays: [],
      },
    });
  }
}
