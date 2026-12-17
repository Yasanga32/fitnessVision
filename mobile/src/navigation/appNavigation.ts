/**
 * Framework-independent Commercial Navigation & Camera Lifecycle Controller
 * (STEP 7.1, Sections 2, 3, 11).
 *
 * Guarantees:
 * - Five primary destinations: HOME, WORKOUTS, AI_TRAINER, PROGRESS, PROFILE.
 * - Camera activates ONLY when on AI_TRAINER, app is foregrounded, and permission
 *   is granted — browsing ordinary screens never activates the camera.
 * - Active workout sets are protected against accidental tab switches or Android
 *   back-button navigation.
 */

import type { WorkoutProgram } from '../types/program.ts';

export const AppTab = {
  HOME: 'HOME',
  WORKOUTS: 'WORKOUTS',
  AI_TRAINER: 'AI_TRAINER',
  PROGRESS: 'PROGRESS',
  PROFILE: 'PROFILE',
} as const;

export type AppTab = (typeof AppTab)[keyof typeof AppTab];

export interface AppTabDefinition {
  readonly id: AppTab;
  readonly label: string;
  readonly icon: string;
}

export const APP_TABS: readonly AppTabDefinition[] = [
  { id: AppTab.HOME, label: 'Home', icon: '🏠' },
  { id: AppTab.WORKOUTS, label: 'Workouts', icon: '📋' },
  { id: AppTab.AI_TRAINER, label: 'AI Trainer', icon: '🎯' },
  { id: AppTab.PROGRESS, label: 'Progress', icon: '📈' },
  { id: AppTab.PROFILE, label: 'Profile', icon: '👤' },
];

export interface CameraLifecycleInput {
  activeTab: AppTab;
  isAppForeground: boolean;
  hasCameraPermission: boolean;
}

/**
 * Camera must remain inactive while browsing Home, Workouts, Progress, or Profile.
 */
export function shouldActivateCamera(input: CameraLifecycleInput): boolean {
  return (
    input.activeTab === AppTab.AI_TRAINER &&
    input.isAppForeground &&
    input.hasCameraPermission
  );
}

export interface TabTransitionResult {
  allowed: boolean;
  nextTab: AppTab;
  blockedReason?: string;
}

/**
 * Protects active workout sets against accidental tab switches.
 */
export function evaluateTabTransition(
  currentTab: AppTab,
  targetTab: AppTab,
  isActiveSet: boolean,
): TabTransitionResult {
  if (currentTab === targetTab) {
    return { allowed: true, nextTab: currentTab };
  }
  if (currentTab === AppTab.AI_TRAINER && isActiveSet) {
    return {
      allowed: false,
      nextTab: currentTab,
      blockedReason:
        'Complete, pause, or cancel the active set before leaving AI Trainer.',
    };
  }
  return { allowed: true, nextTab: targetTab };
}

export interface AndroidBackResult {
  handled: boolean;
  nextTab: AppTab;
  blockedReason?: string;
}

/**
 * Deterministic Android hardware back-button handler:
 * - On AI_TRAINER during an active set -> blocks exit with warning.
 * - On any non-HOME tab -> returns to HOME.
 * - On HOME -> lets OS handle default exit.
 */
export function resolveAndroidBackAction(
  currentTab: AppTab,
  isActiveSet: boolean,
): AndroidBackResult {
  if (currentTab === AppTab.AI_TRAINER && isActiveSet) {
    return {
      handled: true,
      nextTab: currentTab,
      blockedReason:
        'Finish or cancel your active set before leaving AI Trainer.',
    };
  }
  if (currentTab !== AppTab.HOME) {
    return { handled: true, nextTab: AppTab.HOME };
  }
  return { handled: false, nextTab: AppTab.HOME };
}

/**
 * Deterministically picks Today's Suggested Workout from the local catalog
 * using the local calendar day-of-year (zero invented personalization claims).
 */
export function selectTodaysSuggestedProgram(
  programs: readonly WorkoutProgram[],
  referenceDateMs: number = Date.now(),
): WorkoutProgram | null {
  if (programs.length === 0) return null;
  const d = new Date(referenceDateMs);
  const startOfYear = new Date(d.getFullYear(), 0, 1).getTime();
  const dayOfYear = Math.floor((d.getTime() - startOfYear) / 86_400_000);
  return programs[Math.abs(dayOfYear) % programs.length];
}
