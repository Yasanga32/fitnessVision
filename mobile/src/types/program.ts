/**
 * Strongly typed Guided Workout Program Definitions (STEP 6.3.5, Section 1).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * All initial program prescriptions are editable development templates subject
 * to fitness-expert review before public release. No medical or safety claims.
 */

import type {
  AnatomicalSide,
  ExerciseTrackingMode,
  ExerciseTypeId,
} from './exercise.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

export const ProgramDifficulty = {
  BEGINNER: 'BEGINNER',
  INTERMEDIATE: 'INTERMEDIATE',
  ADVANCED: 'ADVANCED',
} as const;

export type ProgramDifficulty =
  (typeof ProgramDifficulty)[keyof typeof ProgramDifficulty];

export const ProgramEquipment = {
  BODYWEIGHT: 'BODYWEIGHT',
  DUMBBELLS: 'DUMBBELLS',
  MIXED: 'MIXED',
} as const;

export type ProgramEquipment =
  (typeof ProgramEquipment)[keyof typeof ProgramEquipment];

export interface DemonstrationAssetRef {
  readonly assetId: string;
  readonly status: 'PLACEHOLDER' | 'AVAILABLE';
  readonly label: string;
  readonly description: string;
}

export interface WorkoutProgramExerciseItem {
  readonly id: string;
  readonly exerciseId: ExerciseTypeId;
  readonly displayName: string;
  readonly trackingMode: ExerciseTrackingMode;
  readonly targetSets: number;
  readonly targetRepsPerSet: number;
  readonly targetHoldDurationSec: number;
  readonly restDurationSec: number;
  readonly selectedSide: AnatomicalSide | null;
  readonly instructions: string;
  readonly preferredCameraViews: readonly CameraView[];
  readonly requiredEquipment: ProgramEquipment;
  readonly demonstration: DemonstrationAssetRef;
}

export interface WorkoutProgram {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly difficulty: ProgramDifficulty;
  readonly equipment: ProgramEquipment;
  readonly estimatedDurationMin: number;
  readonly isProvisionalTemplate: true;
  readonly exercises: readonly WorkoutProgramExerciseItem[];
}

export interface ProgramFilterOptions {
  equipment?: ProgramEquipment | 'ALL';
  difficulty?: ProgramDifficulty | 'ALL';
}

export interface ProgramValidationResult {
  valid: boolean;
  errors: string[];
}
