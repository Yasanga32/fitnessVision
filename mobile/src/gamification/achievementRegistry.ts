/**
 * Achievement Registry — 15 Meaningful Offline Achievements (STEP 7.7, Section 5).
 */

import {
  AchievementCategory,
  type AchievementDefinition,
} from './gamificationTypes.ts';

export const ACHIEVEMENT_REGISTRY: readonly AchievementDefinition[] = [
  // Workout Milestones (6)
  {
    id: 'ach_first_workout',
    category: AchievementCategory.WORKOUT_MILESTONES,
    name: 'First Step',
    description: 'Complete your first workout session.',
    icon: '🏁',
    targetValue: 1,
    unit: 'workouts',
  },
  {
    id: 'ach_workouts_5',
    category: AchievementCategory.WORKOUT_MILESTONES,
    name: 'Building Momentum',
    description: 'Complete 5 workout sessions.',
    icon: '🔥',
    targetValue: 5,
    unit: 'workouts',
  },
  {
    id: 'ach_workouts_10',
    category: AchievementCategory.WORKOUT_MILESTONES,
    name: 'Double Digits',
    description: 'Complete 10 workout sessions.',
    icon: '💪',
    targetValue: 10,
    unit: 'workouts',
  },
  {
    id: 'ach_workouts_25',
    category: AchievementCategory.WORKOUT_MILESTONES,
    name: 'Quarter Century',
    description: 'Complete 25 workout sessions.',
    icon: '🏅',
    targetValue: 25,
    unit: 'workouts',
  },
  {
    id: 'ach_workouts_50',
    category: AchievementCategory.WORKOUT_MILESTONES,
    name: 'Fifty Strong',
    description: 'Complete 50 workout sessions.',
    icon: '🥇',
    targetValue: 50,
    unit: 'workouts',
  },
  {
    id: 'ach_workouts_100',
    category: AchievementCategory.WORKOUT_MILESTONES,
    name: 'Century Club',
    description: 'Complete 100 workout sessions.',
    icon: '🏆',
    targetValue: 100,
    unit: 'workouts',
  },

  // Consistency (3)
  {
    id: 'ach_first_weekly_goal',
    category: AchievementCategory.CONSISTENCY,
    name: 'Weekly Goal Met',
    description: 'Complete your selected weekly training goal for the first time.',
    icon: '📅',
    targetValue: 1,
    unit: 'weeks',
  },
  {
    id: 'ach_weekly_streak_2',
    category: AchievementCategory.CONSISTENCY,
    name: 'Two-Week Rhythm',
    description: 'Meet your weekly training goal for 2 consecutive weeks.',
    icon: '⚡',
    targetValue: 2,
    unit: 'weeks',
  },
  {
    id: 'ach_weekly_streak_4',
    category: AchievementCategory.CONSISTENCY,
    name: 'Monthly Consistency',
    description: 'Meet your weekly training goal for 4 consecutive weeks.',
    icon: '🌟',
    targetValue: 4,
    unit: 'weeks',
  },

  // Performance (3)
  {
    id: 'ach_first_pr',
    category: AchievementCategory.PERFORMANCE,
    name: 'First Personal Record',
    description: 'Record your first verified personal record.',
    icon: '📈',
    targetValue: 1,
    unit: 'records',
  },
  {
    id: 'ach_prs_3_exercises',
    category: AchievementCategory.PERFORMANCE,
    name: 'All-Rounder',
    description: 'Achieve verified personal records across 3 supported exercises.',
    icon: '🎯',
    targetValue: 3,
    unit: 'exercises',
  },
  {
    id: 'ach_first_improvement',
    category: AchievementCategory.PERFORMANCE,
    name: 'Verified Progress',
    description: 'Improve upon a previous verified personal record on a comparable exercise.',
    icon: '🚀',
    targetValue: 1,
    unit: 'improvements',
  },

  // Healthy Habits (3)
  {
    id: 'ach_first_feedback',
    category: AchievementCategory.HEALTHY_HABITS,
    name: 'Mindful Athlete',
    description: 'Record your first optional post-workout difficulty feedback.',
    icon: '📝',
    targetValue: 1,
    unit: 'entries',
  },
  {
    id: 'ach_first_completed_plan',
    category: AchievementCategory.HEALTHY_HABITS,
    name: 'Plan Finisher',
    description: 'Complete all scheduled sessions in a personalized weekly plan.',
    icon: '✅',
    targetValue: 1,
    unit: 'plans',
  },
  {
    id: 'ach_first_recovery_reflection',
    category: AchievementCategory.HEALTHY_HABITS,
    name: 'Smart Recovery',
    description: 'Log self-reported fatigue or soreness to support sustainable recovery.',
    icon: '🌿',
    targetValue: 1,
    unit: 'reflections',
  },
];
