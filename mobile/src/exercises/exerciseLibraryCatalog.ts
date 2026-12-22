/**
 * Searchable Exercise Library Catalog for all 10 Implemented Exercises
 * (STEP 7.1, Sections 5 & 10).
 *
 * - Strictly lists only supported exercise variations actually implemented.
 * - Supports replaceable local/remote demonstration assets while clearly
 *   labeling placeholders until licensed assets are produced.
 * - Instructional copy is explicitly provisional pending expert review.
 */

import {
  AnatomicalSide,
  ExerciseId,
  ExerciseTrackingMode,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import { ProgramDifficulty, ProgramEquipment } from '../types/program.ts';
import { ProgramGoalCategory } from '../programs/programTypes.ts';
import { getCameraSetupProfile } from '../camera/cameraProfiles.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

export type ExerciseMuscleGroupCategory =
  | 'LEGS_GLUTES'
  | 'UPPER_BODY'
  | 'CORE'
  | 'FULL_BODY';

export interface ExerciseDemonstrationAsset {
  readonly assetId: string;
  readonly sourceType: 'PLACEHOLDER' | 'LOCAL' | 'REMOTE';
  readonly uri: string | null;
  readonly label: string;
  readonly licenseNote: string;
}

export interface ExerciseLibraryEntry {
  readonly exerciseId: Exclude<ExerciseTypeId, 'unknown'>;
  readonly name: string;
  readonly supportedVariation: string;
  readonly equipment: ProgramEquipment;
  readonly muscleGroupCategory: ExerciseMuscleGroupCategory;
  readonly experienceLevel: ProgramDifficulty;
  readonly trainingGoals: readonly ProgramGoalCategory[];
  readonly targetMuscleGroups: readonly string[];
  readonly trackingMode: ExerciseTrackingMode;
  readonly instructions: readonly string[];
  readonly preferredCameraViews: readonly CameraView[];
  readonly cameraPositioningSummary: string;
  readonly supportedSides: readonly AnatomicalSide[];
  readonly isProvisionalContent: true;
  readonly demonstration: ExerciseDemonstrationAsset;
}

function makePlaceholderAsset(
  exerciseId: string,
  name: string,
): ExerciseDemonstrationAsset {
  return {
    assetId: `demo_${exerciseId}_v1`,
    sourceType: 'PLACEHOLDER',
    uri: null,
    label: `${name} Demonstration (Placeholder)`,
    licenseNote: 'Pending original or properly licensed demonstration asset.',
  };
}

function cameraSummary(exerciseId: Exclude<ExerciseTypeId, 'unknown'>): {
  views: readonly CameraView[];
  summary: string;
} {
  const profile = getCameraSetupProfile(exerciseId);
  if (!profile) {
    return { views: [], summary: 'Ensure required body landmarks are clearly visible.' };
  }
  return {
    views: profile.preferredCameraViews,
    summary: `${profile.viewInstruction} ${profile.framingInstruction}`,
  };
}

export const EXERCISE_LIBRARY_CATALOG: readonly ExerciseLibraryEntry[] = [
  {
    exerciseId: ExerciseId.SQUAT,
    name: 'Squat',
    supportedVariation: 'Bodyweight Standing Squat',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'LEGS_GLUTES',
    experienceLevel: ProgramDifficulty.BEGINNER,
    trainingGoals: [
      ProgramGoalCategory.BEGINNER_FOUNDATION,
      ProgramGoalCategory.LEGS_AND_GLUTES,
      ProgramGoalCategory.WEIGHT_MANAGEMENT_SUPPORT,
    ],
    targetMuscleGroups: ['Quadriceps', 'Glutes', 'Hamstrings'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Stand with feet shoulder-width apart in side or 45° camera view.',
      'Lower hips with control toward a comfortable squat depth.',
      'Return smoothly to upright standing to complete each cycle.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.SQUAT).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.SQUAT).summary,
    supportedSides: [],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.SQUAT, 'Squat'),
  },
  {
    exerciseId: ExerciseId.PUSH_UP,
    name: 'Push-Up',
    supportedVariation: 'Standard Floor Push-Up',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'UPPER_BODY',
    experienceLevel: ProgramDifficulty.INTERMEDIATE,
    trainingGoals: [
      ProgramGoalCategory.UPPER_BODY_STRENGTH,
      ProgramGoalCategory.BUILD_MUSCLE,
      ProgramGoalCategory.BEGINNER_FOUNDATION,
    ],
    targetMuscleGroups: ['Chest', 'Triceps', 'Anterior Shoulders'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Position sideways to the camera in a standard floor push-up stance.',
      'Lower your chest by bending the elbows, then press back to the top.',
      'Unsupported variations (knee, incline, decline, diamond) are excluded.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.PUSH_UP).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.PUSH_UP).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.PUSH_UP, 'Push-Up'),
  },
  {
    exerciseId: ExerciseId.BICEP_CURL,
    name: 'Bicep Curl',
    supportedVariation: 'Single-Arm Standing Bicep Curl',
    equipment: ProgramEquipment.DUMBBELLS,
    muscleGroupCategory: 'UPPER_BODY',
    experienceLevel: ProgramDifficulty.BEGINNER,
    trainingGoals: [
      ProgramGoalCategory.UPPER_BODY_STRENGTH,
      ProgramGoalCategory.DUMBBELL_STRENGTH,
      ProgramGoalCategory.BUILD_MUSCLE,
    ],
    targetMuscleGroups: ['Biceps', 'Forearms'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Select Left or Right arm and stand sideways with that arm facing the camera.',
      'Start with the arm extended, curl smoothly upward, and lower back to extension.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.BICEP_CURL).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.BICEP_CURL).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.BICEP_CURL, 'Bicep Curl'),
  },
  {
    exerciseId: ExerciseId.PLANK,
    name: 'Forearm Plank',
    supportedVariation: 'Standard Forearm Plank (Timed Hold)',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'CORE',
    experienceLevel: ProgramDifficulty.BEGINNER,
    trainingGoals: [
      ProgramGoalCategory.CORE_STRENGTH,
      ProgramGoalCategory.BEGINNER_FOUNDATION,
    ],
    targetMuscleGroups: ['Core', 'Shoulders', 'Glutes'],
    trackingMode: ExerciseTrackingMode.HOLD_DURATION,
    instructions: [
      'Position sideways to the camera resting on forearms and toes.',
      'Hold steady; the timer accumulates valid observed hold seconds and pauses on tracking loss.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.PLANK).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.PLANK).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.PLANK, 'Forearm Plank'),
  },
  {
    exerciseId: ExerciseId.GLUTE_BRIDGE,
    name: 'Glute Bridge',
    supportedVariation: 'Supine Bodyweight Glute Bridge',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'LEGS_GLUTES',
    experienceLevel: ProgramDifficulty.BEGINNER,
    trainingGoals: [
      ProgramGoalCategory.LEGS_AND_GLUTES,
      ProgramGoalCategory.CORE_STRENGTH,
      ProgramGoalCategory.BEGINNER_FOUNDATION,
    ],
    targetMuscleGroups: ['Glutes', 'Hamstrings', 'Lower Back'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Lie on your back sideways to the camera with knees bent and feet flat.',
      'Lift hips smoothly into extension, then lower back down with control.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.GLUTE_BRIDGE).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.GLUTE_BRIDGE).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.GLUTE_BRIDGE, 'Glute Bridge'),
  },
  {
    exerciseId: ExerciseId.LUNGE,
    name: 'Stationary Lunge',
    supportedVariation: 'Stationary Split-Stance Lunge',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'LEGS_GLUTES',
    experienceLevel: ProgramDifficulty.INTERMEDIATE,
    trainingGoals: [
      ProgramGoalCategory.LEGS_AND_GLUTES,
      ProgramGoalCategory.BUILD_MUSCLE,
    ],
    targetMuscleGroups: ['Quadriceps', 'Glutes', 'Hamstrings'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Select your Lead Leg (Left or Right) and take a stationary split stance in side view.',
      'Lower straight down until the lead knee bends, then return to standing.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.LUNGE).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.LUNGE).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.LUNGE, 'Stationary Lunge'),
  },
  {
    exerciseId: ExerciseId.CALF_RAISE,
    name: 'Calf Raise',
    supportedVariation: 'Standing Bodyweight Calf Raise',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'LEGS_GLUTES',
    experienceLevel: ProgramDifficulty.BEGINNER,
    trainingGoals: [
      ProgramGoalCategory.LEGS_AND_GLUTES,
      ProgramGoalCategory.BEGINNER_FOUNDATION,
    ],
    targetMuscleGroups: ['Calves (Gastrocnemius & Soleus)'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Stand upright sideways to the camera with your selected ankle, heel, and toe clearly visible.',
      'Rise onto the ball of your foot, pause briefly, and lower your heel back down.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.CALF_RAISE).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.CALF_RAISE).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.CALF_RAISE, 'Calf Raise'),
  },
  {
    exerciseId: ExerciseId.JUMPING_JACK,
    name: 'Jumping Jack',
    supportedVariation: 'Standard Coordinated Jumping Jack',
    equipment: ProgramEquipment.BODYWEIGHT,
    muscleGroupCategory: 'FULL_BODY',
    experienceLevel: ProgramDifficulty.BEGINNER,
    trainingGoals: [
      ProgramGoalCategory.CARDIO_AND_ENDURANCE,
      ProgramGoalCategory.WEIGHT_MANAGEMENT_SUPPORT,
    ],
    targetMuscleGroups: ['Full Body', 'Cardiovascular', 'Shoulders', 'Calves'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Face the camera directly with full body visible from overhead reach to ankles.',
      'Open both arms overhead and widen feet together, then return to closed position.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.JUMPING_JACK).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.JUMPING_JACK).summary,
    supportedSides: [],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.JUMPING_JACK, 'Jumping Jack'),
  },
  {
    exerciseId: ExerciseId.SHOULDER_PRESS,
    name: 'Shoulder Press',
    supportedVariation: 'Single-Arm Standing Dumbbell Shoulder Press',
    equipment: ProgramEquipment.DUMBBELLS,
    muscleGroupCategory: 'UPPER_BODY',
    experienceLevel: ProgramDifficulty.INTERMEDIATE,
    trainingGoals: [
      ProgramGoalCategory.UPPER_BODY_STRENGTH,
      ProgramGoalCategory.DUMBBELL_STRENGTH,
      ProgramGoalCategory.BUILD_MUSCLE,
    ],
    targetMuscleGroups: ['Shoulders (Deltoids)', 'Triceps'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Select Left or Right arm and face the camera (or 45° view).',
      'Start racked near shoulder height, press overhead to extension, and lower with control.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.SHOULDER_PRESS).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.SHOULDER_PRESS).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.SHOULDER_PRESS, 'Shoulder Press'),
  },
  {
    exerciseId: ExerciseId.LATERAL_RAISE,
    name: 'Lateral Raise',
    supportedVariation: 'Single-Arm Standing Dumbbell Lateral Raise',
    equipment: ProgramEquipment.DUMBBELLS,
    muscleGroupCategory: 'UPPER_BODY',
    experienceLevel: ProgramDifficulty.INTERMEDIATE,
    trainingGoals: [
      ProgramGoalCategory.UPPER_BODY_STRENGTH,
      ProgramGoalCategory.DUMBBELL_STRENGTH,
      ProgramGoalCategory.BUILD_MUSCLE,
    ],
    targetMuscleGroups: ['Lateral Deltoids', 'Upper Back'],
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    instructions: [
      'Select Left or Right arm and face the camera directly.',
      'With a straight or slightly soft elbow, raise your arm out to shoulder height and lower smoothly.',
    ],
    preferredCameraViews: cameraSummary(ExerciseId.LATERAL_RAISE).views,
    cameraPositioningSummary: cameraSummary(ExerciseId.LATERAL_RAISE).summary,
    supportedSides: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    isProvisionalContent: true,
    demonstration: makePlaceholderAsset(ExerciseId.LATERAL_RAISE, 'Lateral Raise'),
  },
];

export interface ExerciseLibraryFilterOptions {
  query?: string;
  equipment?: ProgramEquipment | 'ALL';
  muscleGroupCategory?: ExerciseMuscleGroupCategory | 'ALL';
  experienceLevel?: ProgramDifficulty | 'ALL';
  trainingGoal?: ProgramGoalCategory | 'ALL';
}

export function filterExerciseLibrary(
  options: ExerciseLibraryFilterOptions = {},
): ExerciseLibraryEntry[] {
  const q = (options.query ?? '').trim().toLowerCase();
  return EXERCISE_LIBRARY_CATALOG.filter((entry) => {
    if (
      options.equipment &&
      options.equipment !== 'ALL' &&
      entry.equipment !== options.equipment
    ) {
      return false;
    }
    if (
      options.muscleGroupCategory &&
      options.muscleGroupCategory !== 'ALL' &&
      entry.muscleGroupCategory !== options.muscleGroupCategory
    ) {
      return false;
    }
    if (
      options.experienceLevel &&
      options.experienceLevel !== 'ALL' &&
      entry.experienceLevel !== options.experienceLevel
    ) {
      return false;
    }
    if (
      options.trainingGoal &&
      options.trainingGoal !== 'ALL' &&
      !entry.trainingGoals.includes(options.trainingGoal)
    ) {
      return false;
    }
    if (!q) return true;
    return (
      entry.name.toLowerCase().includes(q) ||
      entry.supportedVariation.toLowerCase().includes(q) ||
      entry.targetMuscleGroups.some((m) => m.toLowerCase().includes(q))
    );
  });
}

export function searchExerciseLibrary(
  query: string,
  equipment: ProgramEquipment | 'ALL' = 'ALL',
): ExerciseLibraryEntry[] {
  return filterExerciseLibrary({ query, equipment });
}

export function getExerciseLibraryEntry(
  exerciseId: ExerciseTypeId,
): ExerciseLibraryEntry | null {
  return (
    EXERCISE_LIBRARY_CATALOG.find((e) => e.exerciseId === exerciseId) ?? null
  );
}
