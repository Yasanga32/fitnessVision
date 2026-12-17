/**
 * Strongly typed Local User Profile & Onboarding Contracts (STEP 7.2, Section 1).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * Prepared for future authenticated cloud association (`accountId: string | null`)
 * without requiring login or collecting sensitive health/medical data.
 */

export const USER_PROFILE_SCHEMA_VERSION = 1 as const;
export const USER_PROFILE_STORAGE_KEY = 'fitnessVision.userProfile.v1' as const;

export const FitnessGoal = {
  GENERAL_FITNESS: 'GENERAL_FITNESS',
  BUILD_MUSCLE: 'BUILD_MUSCLE',
  IMPROVE_STRENGTH: 'IMPROVE_STRENGTH',
  IMPROVE_ENDURANCE: 'IMPROVE_ENDURANCE',
} as const;

export type FitnessGoal = (typeof FitnessGoal)[keyof typeof FitnessGoal];

export const ExperienceLevel = {
  BEGINNER: 'BEGINNER',
  INTERMEDIATE: 'INTERMEDIATE',
  ADVANCED: 'ADVANCED',
} as const;

export type ExperienceLevel =
  (typeof ExperienceLevel)[keyof typeof ExperienceLevel];

export const UserEquipmentOption = {
  NO_EQUIPMENT: 'NO_EQUIPMENT',
  DUMBBELLS: 'DUMBBELLS',
  DUMBBELLS_AND_BANDS: 'DUMBBELLS_AND_BANDS',
} as const;

export type UserEquipmentOption =
  (typeof UserEquipmentOption)[keyof typeof UserEquipmentOption];

export type PreferredWorkoutDurationMin = 10 | 15 | 20 | 30;

export const PREFERRED_DURATION_OPTIONS: readonly PreferredWorkoutDurationMin[] = [
  10, 15, 20, 30,
];

export const TrainingDay = {
  MON: 'MON',
  TUE: 'TUE',
  WED: 'WED',
  THU: 'THU',
  FRI: 'FRI',
  SAT: 'SAT',
  SUN: 'SUN',
} as const;

export type TrainingDay = (typeof TrainingDay)[keyof typeof TrainingDay];

export const OnboardingStatus = {
  NOT_STARTED: 'NOT_STARTED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  SKIPPED: 'SKIPPED',
} as const;

export type OnboardingStatus =
  (typeof OnboardingStatus)[keyof typeof OnboardingStatus];

export interface UserPreferences {
  fitnessGoal: FitnessGoal;
  experienceLevel: ExperienceLevel;
  availableEquipment: UserEquipmentOption;
  preferredDurationMin: PreferredWorkoutDurationMin;
  preferredTrainingDays: TrainingDay[];
}

export interface UserProfile {
  schemaVersion: typeof USER_PROFILE_SCHEMA_VERSION;
  localProfileId: string;
  /** Reserved for STEP 7.3 authenticated cloud association; always null locally. */
  accountId: string | null;
  displayName: string | null;
  preferences: UserPreferences;
  onboardingStatus: OnboardingStatus;
  /** 0-based onboarding step index for resuming interrupted onboarding. */
  onboardingStepIndex: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  fitnessGoal: FitnessGoal.GENERAL_FITNESS,
  experienceLevel: ExperienceLevel.BEGINNER,
  availableEquipment: UserEquipmentOption.NO_EQUIPMENT,
  preferredDurationMin: 15,
  preferredTrainingDays: [],
};

export interface ProfileLoadResult {
  ok: boolean;
  profile: UserProfile | null;
  recoveredFromCorruption: boolean;
  error?: string;
}

export interface ProfileSaveResult {
  ok: boolean;
  profile: UserProfile;
  error?: string;
}

/**
 * Clean repository contract designed for future STEP 7.3 authenticated cloud
 * synchronization while operating 100% locally on AsyncStorage today.
 */
export interface IUserProfileRepository {
  loadProfile(): Promise<ProfileLoadResult>;
  createProfile(patch?: Partial<UserProfile>): Promise<ProfileSaveResult>;
  updateProfile(patch: Partial<UserProfile>): Promise<ProfileSaveResult>;
  saveOnboardingProgress(
    stepIndex: number,
    preferencesPatch?: Partial<UserPreferences>,
    displayName?: string | null,
  ): Promise<ProfileSaveResult>;
  resetPreferences(): Promise<ProfileSaveResult>;
  getStorageInfo(): { backendName: string; isPersistent: boolean };
}
