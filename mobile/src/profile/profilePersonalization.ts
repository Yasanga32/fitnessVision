/**
 * Basic Local Profile Personalization Helpers (STEP 7.2, Sections 5 & 6).
 *
 * Maps local `UserPreferences` to compatible workout programs from the 6
 * provisional templates with transparent fallback when no exact match exists.
 * Never makes medical claims or invents unsupported exercise prescriptions.
 */

import {
  ExperienceLevel,
  UserEquipmentOption,
  type UserPreferences,
  type UserProfile,
} from '../types/profile.ts';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type WorkoutProgram,
} from '../types/program.ts';

export interface PersonalizedWorkoutSuggestions {
  primarySuggestion: WorkoutProgram | null;
  compatiblePrograms: WorkoutProgram[];
  usedFallback: boolean;
  fallbackReason: string | null;
  defaultEquipmentFilter: ProgramEquipment | 'ALL';
}

export function isProgramCompatibleWithEquipment(
  program: WorkoutProgram,
  availableEquipment: UserEquipmentOption,
): boolean {
  if (availableEquipment === UserEquipmentOption.NO_EQUIPMENT) {
    return program.equipment === ProgramEquipment.BODYWEIGHT;
  }
  // Dumbbells (or Dumbbells + Resistance Bands) can do Bodyweight, Dumbbells, and Mixed
  return true;
}

export function getDefaultEquipmentFilterForProfile(
  profile: UserProfile | null,
): ProgramEquipment | 'ALL' {
  if (!profile) return 'ALL';
  if (profile.preferences.availableEquipment === UserEquipmentOption.NO_EQUIPMENT) {
    return ProgramEquipment.BODYWEIGHT;
  }
  return 'ALL';
}

function difficultyScore(
  programDifficulty: ProgramDifficulty,
  experienceLevel: ExperienceLevel,
): number {
  if (experienceLevel === ExperienceLevel.BEGINNER) {
    return programDifficulty === ProgramDifficulty.BEGINNER ? 2 : 0;
  }
  if (experienceLevel === ExperienceLevel.INTERMEDIATE) {
    return programDifficulty === ProgramDifficulty.INTERMEDIATE ? 2 : 1;
  }
  // ADVANCED prefers intermediate templates until advanced templates exist
  return programDifficulty === ProgramDifficulty.INTERMEDIATE ? 2 : 1;
}

/**
 * Ranks compatible workout programs from the local catalog using equipment
 * compatibility, preferred workout duration proximity, and experience level.
 * Provides a transparent fallback if no compatible programs match.
 */
export function buildPersonalizedWorkoutSuggestions(
  programs: readonly WorkoutProgram[],
  preferences: UserPreferences | null,
): PersonalizedWorkoutSuggestions {
  if (programs.length === 0) {
    return {
      primarySuggestion: null,
      compatiblePrograms: [],
      usedFallback: true,
      fallbackReason: 'No workout programs are currently available in the local catalog.',
      defaultEquipmentFilter: 'ALL',
    };
  }

  if (!preferences) {
    return {
      primarySuggestion: programs[0],
      compatiblePrograms: [...programs],
      usedFallback: false,
      fallbackReason: null,
      defaultEquipmentFilter: 'ALL',
    };
  }

  const compatible = programs.filter((p) =>
    isProgramCompatibleWithEquipment(p, preferences.availableEquipment),
  );

  if (compatible.length === 0) {
    return {
      primarySuggestion: programs[0],
      compatiblePrograms: [...programs],
      usedFallback: true,
      fallbackReason:
        'No exact equipment match was found; showing available bodyweight templates.',
      defaultEquipmentFilter: 'ALL',
    };
  }

  const ranked = [...compatible].sort((a, b) => {
    const scoreA =
      difficultyScore(a.difficulty, preferences.experienceLevel) * 10 -
      Math.abs(a.estimatedDurationMin - preferences.preferredDurationMin);
    const scoreB =
      difficultyScore(b.difficulty, preferences.experienceLevel) * 10 -
      Math.abs(b.estimatedDurationMin - preferences.preferredDurationMin);
    return scoreB - scoreA;
  });

  return {
    primarySuggestion: ranked[0],
    compatiblePrograms: ranked,
    usedFallback: false,
    fallbackReason: null,
    defaultEquipmentFilter:
      preferences.availableEquipment === UserEquipmentOption.NO_EQUIPMENT
        ? ProgramEquipment.BODYWEIGHT
        : 'ALL',
  };
}

export function shouldShowOnboardingOnLaunch(
  profile: UserProfile | null,
  hasPendingWorkoutRecovery: boolean,
): boolean {
  // Never let onboarding block or overwrite an existing recoverable workout session
  if (hasPendingWorkoutRecovery) {
    return false;
  }
  if (!profile) {
    return true;
  }
  return (
    profile.onboardingStatus !== 'COMPLETED' &&
    profile.onboardingStatus !== 'SKIPPED'
  );
}
