/**
 * Initial Guided Home Workout Program Catalog (STEP 6.3.5, Section 2).
 *
 * Six editable development workout templates built exclusively from the 10
 * implemented exercise trackers. Unilateral exercises are scheduled as explicit
 * LEFT and RIGHT blocks so side-specific readiness and results stay isolated.
 */

import {
  AnatomicalSide,
  ExerciseId,
  ExerciseTrackingMode,
} from '../types/exercise.ts';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type DemonstrationAssetRef,
  type ProgramFilterOptions,
  type ProgramValidationResult,
  type WorkoutProgram,
  type WorkoutProgramExerciseItem,
} from '../types/program.ts';
import type { WorkoutExerciseConfiguration } from '../types/workout.ts';
import {
  defaultExerciseRegistry,
  type ExerciseRegistry,
} from '../exercises/registry.ts';
import { CameraView } from '../utils/torsoInclination.ts';

function placeholderDemo(assetId: string, label: string): DemonstrationAssetRef {
  return {
    assetId,
    status: 'PLACEHOLDER',
    label,
    description: 'Visual demonstration asset placeholder (replaceable in STEP 7.1).',
  };
}

function repItem(
  id: string,
  exerciseId: WorkoutProgramExerciseItem['exerciseId'],
  displayName: string,
  targetSets: number,
  targetRepsPerSet: number,
  restDurationSec: number,
  selectedSide: AnatomicalSide | null,
  instructions: string,
  preferredCameraViews: readonly CameraView[],
  requiredEquipment: ProgramEquipment,
): WorkoutProgramExerciseItem {
  return {
    id,
    exerciseId,
    displayName,
    trackingMode: ExerciseTrackingMode.REPETITIONS,
    targetSets,
    targetRepsPerSet,
    targetHoldDurationSec: 0,
    restDurationSec,
    selectedSide,
    instructions,
    preferredCameraViews,
    requiredEquipment,
    demonstration: placeholderDemo(`demo_${exerciseId}`, `${displayName} Demo`),
  };
}

function holdItem(
  id: string,
  exerciseId: WorkoutProgramExerciseItem['exerciseId'],
  displayName: string,
  targetSets: number,
  targetHoldDurationSec: number,
  restDurationSec: number,
  selectedSide: AnatomicalSide | null,
  instructions: string,
  preferredCameraViews: readonly CameraView[],
  requiredEquipment: ProgramEquipment,
): WorkoutProgramExerciseItem {
  return {
    id,
    exerciseId,
    displayName,
    trackingMode: ExerciseTrackingMode.HOLD_DURATION,
    targetSets,
    targetRepsPerSet: 0,
    targetHoldDurationSec,
    restDurationSec,
    selectedSide,
    instructions,
    preferredCameraViews,
    requiredEquipment,
    demonstration: placeholderDemo(`demo_${exerciseId}`, `${displayName} Demo`),
  };
}

export const INITIAL_WORKOUT_PROGRAMS: readonly WorkoutProgram[] = [
  {
    id: 'full_body_bodyweight',
    name: 'Full Body Bodyweight',
    description:
      'Balanced full-body bodyweight routine combining lower-body, upper-body push, core hold, and cardio.',
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    estimatedDurationMin: 18,
    isProvisionalTemplate: true,
    exercises: [
      repItem(
        'fb_1',
        ExerciseId.SQUAT,
        'Squat',
        3,
        10,
        45,
        null,
        'Stand in side or 45° view. Lower hips with control and return to standing.',
        [CameraView.SIDE, CameraView.THREE_QUARTER],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'fb_2',
        ExerciseId.PUSH_UP,
        'Push-Up',
        2,
        8,
        45,
        AnatomicalSide.LEFT,
        'Position sideways in a standard floor push-up stance. Lower chest and press back up.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'fb_3',
        ExerciseId.GLUTE_BRIDGE,
        'Glute Bridge',
        2,
        12,
        40,
        AnatomicalSide.LEFT,
        'Lie supine sideways to the camera with knees bent. Raise hips smoothly and lower.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      holdItem(
        'fb_4',
        ExerciseId.PLANK,
        'Forearm Plank',
        2,
        30,
        45,
        AnatomicalSide.LEFT,
        'Hold a forearm plank sideways to the camera while keeping shoulder, hip, and ankle visible.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'fb_5',
        ExerciseId.JUMPING_JACK,
        'Jumping Jack',
        2,
        15,
        40,
        null,
        'Face the camera directly. Open arms overhead and feet wide together, then close.',
        [CameraView.FRONT],
        ProgramEquipment.BODYWEIGHT,
      ),
    ],
  },
  {
    id: 'upper_body_dumbbell',
    name: 'Upper Body Dumbbell',
    description:
      'Single-arm upper-body dumbbell session with explicit left and right blocks for curls, presses, and lateral raises.',
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.DUMBBELLS,
    estimatedDurationMin: 22,
    isProvisionalTemplate: true,
    exercises: [
      repItem(
        'ub_1',
        ExerciseId.BICEP_CURL,
        'Bicep Curl (Left)',
        2,
        10,
        40,
        AnatomicalSide.LEFT,
        'Stand sideways with your left arm facing the camera. Curl smoothly and lower fully.',
        [CameraView.SIDE],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ub_2',
        ExerciseId.BICEP_CURL,
        'Bicep Curl (Right)',
        2,
        10,
        40,
        AnatomicalSide.RIGHT,
        'Turn so your right arm faces the camera. Curl smoothly and lower fully.',
        [CameraView.SIDE],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ub_3',
        ExerciseId.SHOULDER_PRESS,
        'Shoulder Press (Left)',
        2,
        10,
        45,
        AnatomicalSide.LEFT,
        'Face the camera. Press your left arm overhead to extension and lower back to rack.',
        [CameraView.FRONT, CameraView.THREE_QUARTER],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ub_4',
        ExerciseId.SHOULDER_PRESS,
        'Shoulder Press (Right)',
        2,
        10,
        45,
        AnatomicalSide.RIGHT,
        'Face the camera. Press your right arm overhead to extension and lower back to rack.',
        [CameraView.FRONT, CameraView.THREE_QUARTER],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ub_5',
        ExerciseId.LATERAL_RAISE,
        'Lateral Raise (Left)',
        2,
        12,
        40,
        AnatomicalSide.LEFT,
        'Face the camera directly. Raise your left arm out to shoulder height and lower.',
        [CameraView.FRONT],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ub_6',
        ExerciseId.LATERAL_RAISE,
        'Lateral Raise (Right)',
        2,
        12,
        40,
        AnatomicalSide.RIGHT,
        'Face the camera directly. Raise your right arm out to shoulder height and lower.',
        [CameraView.FRONT],
        ProgramEquipment.DUMBBELLS,
      ),
    ],
  },
  {
    id: 'lower_body_bodyweight',
    name: 'Lower Body Bodyweight',
    description:
      'Lower-body bodyweight workout featuring squats, explicit left/right split-stance lunges, glute bridges, and calf raises.',
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    estimatedDurationMin: 20,
    isProvisionalTemplate: true,
    exercises: [
      repItem(
        'lb_1',
        ExerciseId.SQUAT,
        'Squat',
        3,
        12,
        45,
        null,
        'Stand in side or 45° view and perform controlled bodyweight squats.',
        [CameraView.SIDE, CameraView.THREE_QUARTER],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'lb_2',
        ExerciseId.LUNGE,
        'Stationary Lunge (Left Lead)',
        2,
        10,
        45,
        AnatomicalSide.LEFT,
        'Step into a stationary split stance in side view with your left leg forward.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'lb_3',
        ExerciseId.LUNGE,
        'Stationary Lunge (Right Lead)',
        2,
        10,
        45,
        AnatomicalSide.RIGHT,
        'Switch to a stationary split stance in side view with your right leg forward.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'lb_4',
        ExerciseId.GLUTE_BRIDGE,
        'Glute Bridge',
        2,
        12,
        40,
        AnatomicalSide.LEFT,
        'Lie supine sideways to the camera with knees bent. Lift and lower hips.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'lb_5',
        ExerciseId.CALF_RAISE,
        'Calf Raise (Left Side)',
        2,
        12,
        35,
        AnatomicalSide.LEFT,
        'Stand sideways with your left foot visible. Rise onto the ball of your foot and lower.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'lb_6',
        ExerciseId.CALF_RAISE,
        'Calf Raise (Right Side)',
        2,
        12,
        35,
        AnatomicalSide.RIGHT,
        'Turn sideways with your right foot visible. Rise onto the ball of your foot and lower.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
    ],
  },
  {
    id: 'core_workout',
    name: 'Core Workout',
    description:
      'Floor-focused core endurance and hip-stability routine mixing forearm plank holds, glute bridges, and push-ups.',
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    estimatedDurationMin: 14,
    isProvisionalTemplate: true,
    exercises: [
      holdItem(
        'core_1',
        ExerciseId.PLANK,
        'Forearm Plank (Left Side)',
        2,
        30,
        45,
        AnatomicalSide.LEFT,
        'Position sideways in a forearm plank with your left side facing the camera.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'core_2',
        ExerciseId.GLUTE_BRIDGE,
        'Glute Bridge',
        3,
        12,
        40,
        AnatomicalSide.LEFT,
        'Lie supine sideways to the camera with knees bent. Extend hips smoothly.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'core_3',
        ExerciseId.PUSH_UP,
        'Push-Up',
        2,
        8,
        45,
        AnatomicalSide.LEFT,
        'Standard floor push-up in side view.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      holdItem(
        'core_4',
        ExerciseId.PLANK,
        'Forearm Plank (Right Side)',
        2,
        30,
        45,
        AnatomicalSide.RIGHT,
        'Position sideways in a forearm plank with your right side facing the camera.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
    ],
  },
  {
    id: 'dumbbell_strength',
    name: 'Dumbbell Strength',
    description:
      'Combined lower-body and unilateral dumbbell strength routine with balanced left/right blocks.',
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.MIXED,
    estimatedDurationMin: 25,
    isProvisionalTemplate: true,
    exercises: [
      repItem(
        'ds_1',
        ExerciseId.SQUAT,
        'Squat',
        3,
        10,
        50,
        null,
        'Perform controlled squats in side or 45° view.',
        [CameraView.SIDE, CameraView.THREE_QUARTER],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'ds_2',
        ExerciseId.SHOULDER_PRESS,
        'Shoulder Press (Left)',
        2,
        10,
        45,
        AnatomicalSide.LEFT,
        'Face the camera and press your left arm overhead.',
        [CameraView.FRONT, CameraView.THREE_QUARTER],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ds_3',
        ExerciseId.SHOULDER_PRESS,
        'Shoulder Press (Right)',
        2,
        10,
        45,
        AnatomicalSide.RIGHT,
        'Face the camera and press your right arm overhead.',
        [CameraView.FRONT, CameraView.THREE_QUARTER],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ds_4',
        ExerciseId.BICEP_CURL,
        'Bicep Curl (Left)',
        2,
        10,
        40,
        AnatomicalSide.LEFT,
        'Stand sideways with left arm visible and perform controlled curls.',
        [CameraView.SIDE],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ds_5',
        ExerciseId.BICEP_CURL,
        'Bicep Curl (Right)',
        2,
        10,
        40,
        AnatomicalSide.RIGHT,
        'Stand sideways with right arm visible and perform controlled curls.',
        [CameraView.SIDE],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ds_6',
        ExerciseId.LATERAL_RAISE,
        'Lateral Raise (Left)',
        2,
        12,
        40,
        AnatomicalSide.LEFT,
        'Face the camera and raise your left arm laterally to shoulder height.',
        [CameraView.FRONT],
        ProgramEquipment.DUMBBELLS,
      ),
      repItem(
        'ds_7',
        ExerciseId.LATERAL_RAISE,
        'Lateral Raise (Right)',
        2,
        12,
        40,
        AnatomicalSide.RIGHT,
        'Face the camera and raise your right arm laterally to shoulder height.',
        [CameraView.FRONT],
        ProgramEquipment.DUMBBELLS,
      ),
    ],
  },
  {
    id: 'bodyweight_cardio',
    name: 'Bodyweight Cardio',
    description:
      'Higher-tempo bodyweight circuit alternating jumping jacks, squats, split-stance lunges, and push-ups.',
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.BODYWEIGHT,
    estimatedDurationMin: 16,
    isProvisionalTemplate: true,
    exercises: [
      repItem(
        'bc_1',
        ExerciseId.JUMPING_JACK,
        'Jumping Jack',
        2,
        20,
        30,
        null,
        'Face the camera directly for coordinated jumping jacks.',
        [CameraView.FRONT],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'bc_2',
        ExerciseId.SQUAT,
        'Squat',
        2,
        12,
        35,
        null,
        'Turn sideways or 45° for steady-tempo bodyweight squats.',
        [CameraView.SIDE, CameraView.THREE_QUARTER],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'bc_3',
        ExerciseId.LUNGE,
        'Stationary Lunge (Left Lead)',
        2,
        10,
        35,
        AnatomicalSide.LEFT,
        'Stationary split-stance lunge in side view with left leg leading.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'bc_4',
        ExerciseId.LUNGE,
        'Stationary Lunge (Right Lead)',
        2,
        10,
        35,
        AnatomicalSide.RIGHT,
        'Stationary split-stance lunge in side view with right leg leading.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'bc_5',
        ExerciseId.PUSH_UP,
        'Push-Up',
        2,
        8,
        35,
        AnatomicalSide.LEFT,
        'Standard floor push-up in side view.',
        [CameraView.SIDE],
        ProgramEquipment.BODYWEIGHT,
      ),
      repItem(
        'bc_6',
        ExerciseId.JUMPING_JACK,
        'Jumping Jack Finisher',
        1,
        20,
        30,
        null,
        'Face the camera directly to finish with coordinated jumping jacks.',
        [CameraView.FRONT],
        ProgramEquipment.BODYWEIGHT,
      ),
    ],
  },
];

export function filterWorkoutPrograms(
  programs: readonly WorkoutProgram[],
  filters: ProgramFilterOptions = {},
): WorkoutProgram[] {
  return programs.filter((p) => {
    if (
      filters.equipment &&
      filters.equipment !== 'ALL' &&
      p.equipment !== filters.equipment
    ) {
      return false;
    }
    if (
      filters.difficulty &&
      filters.difficulty !== 'ALL' &&
      p.difficulty !== filters.difficulty
    ) {
      return false;
    }
    return true;
  });
}

export function validateWorkoutProgram(
  program: WorkoutProgram,
  registry: ExerciseRegistry = defaultExerciseRegistry,
): ProgramValidationResult {
  const errors: string[] = [];
  if (!program.id || program.id.trim().length === 0) {
    errors.push('Program must have a non-empty id.');
  }
  if (!program.name || program.name.trim().length === 0) {
    errors.push('Program must have a non-empty name.');
  }
  if (program.exercises.length === 0) {
    errors.push('Program must include at least one exercise.');
  }
  for (const ex of program.exercises) {
    if (!registry.isAvailable(ex.exerciseId)) {
      errors.push(`Exercise '${ex.exerciseId}' is not registered/implemented.`);
    }
    if (ex.targetSets < 1) {
      errors.push(`Exercise '${ex.id}' must have targetSets >= 1.`);
    }
    if (ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
      if (ex.targetHoldDurationSec < 5) {
        errors.push(`Hold exercise '${ex.id}' must have targetHoldDurationSec >= 5.`);
      }
    } else if (ex.targetRepsPerSet < 1) {
      errors.push(`Rep exercise '${ex.id}' must have targetRepsPerSet >= 1.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function programToExerciseConfigurations(
  program: WorkoutProgram,
): WorkoutExerciseConfiguration[] {
  return program.exercises.map((ex) => ({
    exerciseId: ex.exerciseId,
    displayName: ex.displayName,
    trackingMode: ex.trackingMode,
    targetSets: ex.targetSets,
    targetRepsPerSet: ex.targetRepsPerSet,
    targetHoldDurationSec: ex.targetHoldDurationSec,
    restDurationSec: ex.restDurationSec,
    selectedSide: ex.selectedSide,
  }));
}
