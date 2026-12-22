/**
 * Centralized Vector Icon Registry for fitnessVision (STEP 7.10.2).
 *
 * Pure TypeScript (zero React Native runtime imports) defining a single
 * consistent 24×24 stroke-based vector icon family (Lucide-style geometry)
 * rendered via `react-native-svg` in `FitnessVisionIcon.tsx`.
 * Replaces raw UI emojis across navigation, workout controls, achievements,
 * onboarding, coaching, notifications, and subscriptions.
 */

export const IconSize = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 28,
} as const;

export type IconSizeKey = keyof typeof IconSize;
export const DEFAULT_ICON_STROKE_WIDTH = 2 as const;

export interface SvgIconDefinition {
  readonly viewBox: '0 0 24 24';
  readonly defaultLabel: string;
  readonly paths: readonly string[];
  readonly circles?: readonly { cx: number; cy: number; r: number }[];
}

export const ICON_REGISTRY = {
  // Navigation
  home: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Home',
    paths: ['M3 10.5L12 3l9 7.5', 'M5 9.5V20h14V9.5', 'M9.5 20v-6h5v6'],
  },
  workouts: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Workouts',
    paths: ['M6 7v10', 'M18 7v10', 'M3 9.5v5', 'M21 9.5v5', 'M6 12h12'],
  },
  ai_trainer: {
    viewBox: '0 0 24 24',
    defaultLabel: 'AI Trainer',
    paths: ['M4 8V6a2 2 0 0 1 2-2h2', 'M16 4h2a2 2 0 0 1 2 2v2', 'M20 16v2a2 2 0 0 1-2 2h-2', 'M8 20H6a2 2 0 0 1-2-2v-2', 'M9 12h6', 'M12 9v6'],
    circles: [{ cx: 12, cy: 12, r: 4 }],
  },
  progress: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Progress',
    paths: ['M4 19h16', 'M6 16l4-5 4 3 5-7', 'M16 7h3v3'],
  },
  profile: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Profile',
    paths: ['M5 20a7 7 0 0 1 14 0'],
    circles: [{ cx: 12, cy: 8, r: 4 }],
  },

  // Live Workout & Camera Controls
  play: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Start',
    paths: ['M7 5l12 7-12 7V5z'],
  },
  pause: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Pause',
    paths: ['M7 5h3v14H7z', 'M14 5h3v14h-3z'],
  },
  reset: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Reset',
    paths: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5'],
  },
  camera_flip: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Switch camera',
    paths: ['M4 8h3l2-2h6l2 2h3v11H4V8z', 'M9 13a3 3 0 0 1 5.2-2', 'M15 14a3 3 0 0 1-5.2 2'],
  },
  skeleton: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Pose skeleton',
    paths: ['M12 7v6', 'M7 10h10', 'M12 13l-4 7', 'M12 13l4 7'],
    circles: [{ cx: 12, cy: 4.5, r: 2 }],
  },
  volume_on: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Voice enabled',
    paths: ['M4 10v4h4l5 4V6L8 10H4z', 'M16.5 9a4.5 4.5 0 0 1 0 6', 'M19 6.5a8 8 0 0 1 0 11'],
  },
  volume_off: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Voice muted',
    paths: ['M4 10v4h4l5 4V6L8 10H4z', 'M16 9l5 6', 'M21 9l-5 6'],
  },
  mic: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Voice command listening',
    paths: ['M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0V6z', 'M6 11a6 6 0 0 0 12 0', 'M12 17v4', 'M9 21h6'],
  },
  setup: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Camera setup',
    paths: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
    circles: [
      { cx: 9, cy: 7, r: 2 },
      { cx: 15, cy: 12, r: 2 },
      { cx: 10, cy: 17, r: 2 },
    ],
  },
  skip: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Skip',
    paths: ['M5 6l9 6-9 6V6z', 'M18 6v12'],
  },

  // Common UI, Achievements, Coaching, Notifications, Subscriptions
  check: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Completed',
    paths: ['M5 13l4 4L19 7'],
  },
  close: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Close',
    paths: ['M6 6l12 12', 'M18 6L6 18'],
  },
  chevron_right: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Open',
    paths: ['M9 6l6 6-6 6'],
  },
  chevron_down: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Expand',
    paths: ['M6 9l6 6 6-6'],
  },
  chevron_up: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Collapse',
    paths: ['M6 15l6-6 6 6'],
  },
  calendar: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Calendar',
    paths: ['M4 6h16v14H4V6z', 'M8 3v4', 'M16 3v4', 'M4 10h16'],
  },
  clock: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Duration',
    paths: ['M12 7v5l3 2'],
    circles: [{ cx: 12, cy: 12, r: 9 }],
  },
  flame: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Streak',
    paths: ['M12 3c2 3 6 5.5 6 10a6 6 0 1 1-12 0c0-2.5 1.5-5 3.5-6.5 0 2 1 3 2.5 3.5C11.5 7.5 11.5 5 12 3z'],
  },
  dumbbell: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Strength',
    paths: ['M6.5 6.5v11', 'M17.5 6.5v11', 'M3.5 9v6', 'M20.5 9v6', 'M6.5 12h11'],
  },
  sparkles: {
    viewBox: '0 0 24 24',
    defaultLabel: 'AI Coach',
    paths: ['M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6z'],
  },
  shield: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Privacy and safety',
    paths: ['M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z'],
  },
  bell: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Notifications',
    paths: ['M6 16h12l-1.5-2.5V10a4.5 4.5 0 1 0-9 0v3.5L6 16z', 'M10 19a2 2 0 0 0 4 0'],
  },
  trophy: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Achievement',
    paths: ['M7 4h10v5a5 5 0 0 1-10 0V4z', 'M7 6H4v2a3 3 0 0 0 3 3', 'M17 6h3v2a3 3 0 0 1-3 3', 'M12 14v5', 'M8 20h8'],
  },
  target: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Goal',
    paths: [],
    circles: [
      { cx: 12, cy: 12, r: 9 },
      { cx: 12, cy: 12, r: 5 },
      { cx: 12, cy: 12, r: 1.5 },
    ],
  },
  award: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Badge',
    paths: ['M9 14l-1 7 4-2 4 2-1-7'],
    circles: [{ cx: 12, cy: 9, r: 5 }],
  },
  star: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Milestone',
    paths: ['M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3z'],
  },
  zap: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Cardio and energy',
    paths: ['M13 2L4 14h7l-1 8 9-12h-7l1-8z'],
  },
  activity: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Activity',
    paths: ['M3 12h4l3-7 4 14 3-7h4'],
  },
  alert: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Warning',
    paths: ['M12 4L3 20h18L12 4z', 'M12 10v4', 'M12 17h.01'],
  },
  info: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Information',
    paths: ['M12 11v5', 'M12 8h.01'],
    circles: [{ cx: 12, cy: 12, r: 9 }],
  },
  search: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Search',
    paths: ['M16.5 16.5L21 21'],
    circles: [{ cx: 10.5, cy: 10.5, r: 6.5 }],
  },
  crown: {
    viewBox: '0 0 24 24',
    defaultLabel: 'fitnessVision PRO',
    paths: ['M3 17l2-9 5 4 2-6 2 6 5-4 2 9H3z'],
  },
  book: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Exercise library',
    paths: ['M4 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H4V5z', 'M20 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7V5z'],
  },
  plus: {
    viewBox: '0 0 24 24',
    defaultLabel: 'Add',
    paths: ['M12 5v14', 'M5 12h14'],
  },
} as const satisfies Record<string, SvgIconDefinition>;

export type FitnessVisionIconName = keyof typeof ICON_REGISTRY;

export const ALL_ICON_NAMES: readonly FitnessVisionIconName[] = Object.keys(
  ICON_REGISTRY,
) as FitnessVisionIconName[];

export function isValidIconName(name: string): name is FitnessVisionIconName {
  return Object.prototype.hasOwnProperty.call(ICON_REGISTRY, name);
}

export function getIconDefinition(name: FitnessVisionIconName): SvgIconDefinition {
  return ICON_REGISTRY[name];
}

export function getTabIconName(tabId: string): FitnessVisionIconName {
  switch (tabId) {
    case 'HOME':
      return 'home';
    case 'WORKOUTS':
      return 'workouts';
    case 'AI_TRAINER':
      return 'ai_trainer';
    case 'PROGRESS':
      return 'progress';
    case 'PROFILE':
      return 'profile';
    default:
      return 'activity';
  }
}

export function getExerciseIconName(exerciseId: string): FitnessVisionIconName {
  switch (exerciseId) {
    case 'bicep_curl':
    case 'shoulder_press':
    case 'lateral_raise':
      return 'dumbbell';
    case 'plank':
      return 'clock';
    case 'jumping_jack':
      return 'zap';
    case 'squat':
    case 'lunge':
    case 'glute_bridge':
    case 'calf_raise':
    case 'push_up':
      return 'activity';
    default:
      return 'target';
  }
}

export function getAchievementIconName(achievementId: string): FitnessVisionIconName {
  if (achievementId.includes('streak') || achievementId.includes('5')) {
    return 'flame';
  }
  if (achievementId.includes('100') || achievementId.includes('50')) {
    return 'trophy';
  }
  if (achievementId.includes('pr') || achievementId.includes('record')) {
    return 'star';
  }
  if (achievementId.includes('weekly') || achievementId.includes('goal')) {
    return 'calendar';
  }
  if (achievementId.includes('plank') || achievementId.includes('hold')) {
    return 'clock';
  }
  return 'award';
}
