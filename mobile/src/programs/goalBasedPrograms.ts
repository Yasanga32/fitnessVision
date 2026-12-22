/**
 * Editable 14-Day & 28-Day Goal-Based Training Programs (STEP 7.10.1).
 *
 * Covers all 8 required goal-based categories using ONLY the 6 verified
 * guided workout templates (which use ONLY the 10 implemented camera-tracked
 * exercises). Includes explicit planned rest days and clearly labeled
 * placeholders pending original production media.
 *
 * Prescriptions are provisional development templates pending qualified review.
 * Never promises weight-loss outcomes, targeted fat reduction, or fabricated
 * calorie burn estimates.
 */

import { ProgramDifficulty, ProgramEquipment } from '../types/program.ts';
import {
  ProgramGoalCategory,
  type MultiWeekTrainingProgram,
  type ProgramDayDefinition,
  type ProgramDurationDays,
  type ProgramGoalCategoryMeta,
} from './programTypes.ts';

export const PROGRAM_GOAL_CATEGORIES: readonly ProgramGoalCategoryMeta[] = [
  {
    id: ProgramGoalCategory.WEIGHT_MANAGEMENT_SUPPORT,
    label: 'Weight Management Support',
    shortLabel: 'Weight Support',
    description:
      'Consistent movement routines pairing full-body bodyweight sessions and cardio with planned recovery days. Does not promise weight loss or estimate calories.',
  },
  {
    id: ProgramGoalCategory.BUILD_MUSCLE,
    label: 'Build Muscle',
    shortLabel: 'Build Muscle',
    description:
      'Structured upper, lower, and dumbbell strength splits with deliberate rest days for progressive home training.',
  },
  {
    id: ProgramGoalCategory.BEGINNER_FOUNDATION,
    label: 'Beginner Fitness Foundation',
    shortLabel: 'Beginner',
    description:
      'Accessible 14-day bodyweight foundation emphasizing consistency, camera-guided tracking, and generous rest days.',
  },
  {
    id: ProgramGoalCategory.CORE_STRENGTH,
    label: 'Core Strength',
    shortLabel: 'Core',
    description:
      'Timed forearm plank holds paired with lower-body and full-body stabilization sessions.',
  },
  {
    id: ProgramGoalCategory.LEGS_AND_GLUTES,
    label: 'Legs & Glutes',
    shortLabel: 'Legs & Glutes',
    description:
      'Focused squats, stationary lunges, glute bridges, and standing calf raises with planned lower-body recovery.',
  },
  {
    id: ProgramGoalCategory.UPPER_BODY_STRENGTH,
    label: 'Upper Body Strength',
    shortLabel: 'Upper Body',
    description:
      'Push-ups, single-arm bicep curls, shoulder presses, and lateral raises arranged for balanced weekly volume.',
  },
  {
    id: ProgramGoalCategory.CARDIO_AND_ENDURANCE,
    label: 'Cardio & Endurance',
    shortLabel: 'Cardio',
    description:
      'Up-tempo jumping jack and bodyweight endurance sessions alternated with active recovery days.',
  },
  {
    id: ProgramGoalCategory.DUMBBELL_STRENGTH,
    label: 'Dumbbell Strength',
    shortLabel: 'Dumbbells',
    description:
      'Multi-week dumbbell and compound bodyweight training plan for home lifters with dumbbells.',
  },
];

interface WeeklyPatternSlot {
  readonly dayType: 'WORKOUT' | 'REST';
  readonly title: string;
  readonly focusNote: string;
  readonly workoutProgramId: string | null;
  readonly restGuidance?: string;
}

function buildScheduleDays(
  durationDays: ProgramDurationDays,
  weeklyPattern: readonly WeeklyPatternSlot[],
): ProgramDayDefinition[] {
  const days: ProgramDayDefinition[] = [];
  for (let i = 0; i < durationDays; i++) {
    const slot = weeklyPattern[i % weeklyPattern.length];
    const weekNum = Math.floor(i / 7) + 1;
    days.push({
      dayNumber: i + 1,
      dayType: slot.dayType,
      title: slot.dayType === 'REST' ? `Planned Rest Day` : `${slot.title} (Wk ${weekNum})`,
      focusNote: slot.focusNote,
      workoutProgramId: slot.workoutProgramId,
      restGuidance:
        slot.dayType === 'REST'
          ? slot.restGuidance ??
            'Planned recovery day. Hydrate, stretch gently, or take an easy walk.'
          : null,
    });
  }
  return days;
}

export const GOAL_BASED_TRAINING_PROGRAMS: readonly MultiWeekTrainingProgram[] = [
  {
    id: 'goal_prog_weight_support_28d',
    name: '28-Day Consistent Movement Support',
    category: ProgramGoalCategory.WEIGHT_MANAGEMENT_SUPPORT,
    durationDays: 28,
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 14,
    description:
      'Provisional 28-day bodyweight & cardio consistency plan supporting regular weekly movement habits with 3 planned rest days per week.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Weight Management Support Cover',
    days: buildScheduleDays(28, [
      { dayType: 'WORKOUT', title: 'Full Body Bodyweight', focusNote: 'Foundational full-body movement', workoutProgramId: 'full_body_bodyweight' },
      { dayType: 'WORKOUT', title: 'Bodyweight Cardio', focusNote: 'Rhythmic bodyweight endurance', workoutProgramId: 'bodyweight_cardio' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned mid-week recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Lower Body Bodyweight', focusNote: 'Lower-body stability & reps', workoutProgramId: 'lower_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Bodyweight Cardio', focusNote: 'Steady cardio circuit', workoutProgramId: 'bodyweight_cardio' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full Sunday recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_build_muscle_28d',
    name: '28-Day Home Muscle Builder',
    category: ProgramGoalCategory.BUILD_MUSCLE,
    durationDays: 28,
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.MIXED,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 18,
    description:
      'Provisional 28-day upper/lower and dumbbell strength split with controlled rep tempo and 3 planned recovery days per week.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Build Muscle Cover',
    days: buildScheduleDays(28, [
      { dayType: 'WORKOUT', title: 'Upper Body Dumbbell', focusNote: 'Arms & shoulders focus', workoutProgramId: 'upper_body_dumbbell' },
      { dayType: 'WORKOUT', title: 'Lower Body Bodyweight', focusNote: 'Quads, glutes & calves', workoutProgramId: 'lower_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Muscle recovery day', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Dumbbell Strength', focusNote: 'Compound strength volume', workoutProgramId: 'dumbbell_strength' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'Core & posterior stability', workoutProgramId: 'core_workout' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full weekly recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_beginner_14d',
    name: '14-Day Beginner Fitness Foundation',
    category: ProgramGoalCategory.BEGINNER_FOUNDATION,
    durationDays: 14,
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    workoutsPerWeek: 3,
    estimatedMinutesPerSession: 12,
    description:
      'Provisional 14-day bodyweight starter plan with 3 workouts and 4 rest days per week to build camera-tracked training confidence.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Beginner Foundation Cover',
    days: buildScheduleDays(14, [
      { dayType: 'WORKOUT', title: 'Full Body Bodyweight', focusNote: 'Core movement basics', workoutProgramId: 'full_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'Controlled planks & bridges', workoutProgramId: 'core_workout' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Lower Body Bodyweight', focusNote: 'Squats, lunges & calves', workoutProgramId: 'lower_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Weekend recovery', workoutProgramId: null },
      { dayType: 'REST', title: 'Rest', focusNote: 'Weekend recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_core_14d',
    name: '14-Day Core Strength & Stability',
    category: ProgramGoalCategory.CORE_STRENGTH,
    durationDays: 14,
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 11,
    description:
      'Provisional 14-day plank and glute-bridge focused stability block balanced with full-body sessions and 3 weekly rest days.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Core Strength Cover',
    days: buildScheduleDays(14, [
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'Timed forearm planks & bridges', workoutProgramId: 'core_workout' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Trunk recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Full Body Bodyweight', focusNote: 'Integrated core bracing', workoutProgramId: 'full_body_bodyweight' },
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'Timed hold progression', workoutProgramId: 'core_workout' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'End-of-week stability check', workoutProgramId: 'core_workout' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full Sunday recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_legs_glutes_28d',
    name: '28-Day Legs & Glutes Focus',
    category: ProgramGoalCategory.LEGS_AND_GLUTES,
    durationDays: 28,
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.BODYWEIGHT,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 15,
    description:
      'Provisional 28-day lower-body program built around squats, split-stance lunges, glute bridges, and calf raises.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Legs & Glutes Cover',
    days: buildScheduleDays(28, [
      { dayType: 'WORKOUT', title: 'Lower Body Bodyweight', focusNote: 'Squats, lunges & calves', workoutProgramId: 'lower_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Lower-body recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'Glute bridges & core stability', workoutProgramId: 'core_workout' },
      { dayType: 'WORKOUT', title: 'Lower Body Bodyweight', focusNote: 'Controlled lower-body volume', workoutProgramId: 'lower_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Full Body Bodyweight', focusNote: 'Balanced full-body session', workoutProgramId: 'full_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full Sunday recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_upper_body_14d',
    name: '14-Day Upper Body Strength',
    category: ProgramGoalCategory.UPPER_BODY_STRENGTH,
    durationDays: 14,
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.MIXED,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 16,
    description:
      'Provisional 14-day push-up, bicep curl, shoulder press, and lateral raise rotation with built-in shoulder recovery days.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Upper Body Strength Cover',
    days: buildScheduleDays(14, [
      { dayType: 'WORKOUT', title: 'Upper Body Dumbbell', focusNote: 'Presses, curls & raises', workoutProgramId: 'upper_body_dumbbell' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Shoulder & arm recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Full Body Bodyweight', focusNote: 'Push-ups & compound balance', workoutProgramId: 'full_body_bodyweight' },
      { dayType: 'WORKOUT', title: 'Dumbbell Strength', focusNote: 'Structured upper volume', workoutProgramId: 'dumbbell_strength' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Upper Body Dumbbell', focusNote: 'Controlled unilateral reps', workoutProgramId: 'upper_body_dumbbell' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full Sunday recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_cardio_endurance_14d',
    name: '14-Day Cardio & Endurance Builder',
    category: ProgramGoalCategory.CARDIO_AND_ENDURANCE,
    durationDays: 14,
    difficulty: ProgramDifficulty.BEGINNER,
    equipment: ProgramEquipment.BODYWEIGHT,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 12,
    description:
      'Provisional 14-day jumping jack and bodyweight conditioning program alternating brisk circuits with planned recovery days.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Cardio & Endurance Cover',
    days: buildScheduleDays(14, [
      { dayType: 'WORKOUT', title: 'Bodyweight Cardio', focusNote: 'Coordinated jumping jacks & tempo', workoutProgramId: 'bodyweight_cardio' },
      { dayType: 'WORKOUT', title: 'Core Workout', focusNote: 'Endurance holds & bridges', workoutProgramId: 'core_workout' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Active recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Bodyweight Cardio', focusNote: 'Sustained bodyweight circuit', workoutProgramId: 'bodyweight_cardio' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Full Body Bodyweight', focusNote: 'Full-body stamina', workoutProgramId: 'full_body_bodyweight' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full Sunday recovery', workoutProgramId: null },
    ]),
  },
  {
    id: 'goal_prog_dumbbell_strength_28d',
    name: '28-Day Dumbbell Strength Plan',
    category: ProgramGoalCategory.DUMBBELL_STRENGTH,
    durationDays: 28,
    difficulty: ProgramDifficulty.INTERMEDIATE,
    equipment: ProgramEquipment.DUMBBELLS,
    workoutsPerWeek: 4,
    estimatedMinutesPerSession: 18,
    description:
      'Provisional 28-day dumbbell-centered training cycle pairing single-arm presses, lateral raises, and curls with planned recovery.',
    isProvisionalPrescription: true,
    mediaPlaceholderLabel: 'Placeholder — Dumbbell Strength Cover',
    days: buildScheduleDays(28, [
      { dayType: 'WORKOUT', title: 'Dumbbell Strength', focusNote: 'Primary dumbbell session', workoutProgramId: 'dumbbell_strength' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Upper Body Dumbbell', focusNote: 'Unilateral shoulder & arm focus', workoutProgramId: 'upper_body_dumbbell' },
      { dayType: 'WORKOUT', title: 'Dumbbell Strength', focusNote: 'Controlled strength volume', workoutProgramId: 'dumbbell_strength' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Planned recovery', workoutProgramId: null },
      { dayType: 'WORKOUT', title: 'Upper Body Dumbbell', focusNote: 'Balanced upper finish', workoutProgramId: 'upper_body_dumbbell' },
      { dayType: 'REST', title: 'Rest', focusNote: 'Full Sunday recovery', workoutProgramId: null },
    ]),
  },
];

export function getGoalBasedProgramById(
  programId: string,
): MultiWeekTrainingProgram | null {
  return GOAL_BASED_TRAINING_PROGRAMS.find((p) => p.id === programId) ?? null;
}

export function filterGoalBasedPrograms(options: {
  category?: ProgramGoalCategory | 'ALL';
  durationDays?: ProgramDurationDays | 'ALL';
  equipment?: ProgramEquipment | 'ALL';
  difficulty?: ProgramDifficulty | 'ALL';
}): MultiWeekTrainingProgram[] {
  return GOAL_BASED_TRAINING_PROGRAMS.filter((p) => {
    if (options.category && options.category !== 'ALL' && p.category !== options.category) {
      return false;
    }
    if (
      options.durationDays &&
      options.durationDays !== 'ALL' &&
      p.durationDays !== options.durationDays
    ) {
      return false;
    }
    if (options.equipment && options.equipment !== 'ALL' && p.equipment !== options.equipment) {
      return false;
    }
    if (options.difficulty && options.difficulty !== 'ALL' && p.difficulty !== options.difficulty) {
      return false;
    }
    return true;
  });
}
