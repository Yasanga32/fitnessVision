/**
 * Strongly Typed Offline Gamification & Achievements Contracts (STEP 7.7).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * XP and levels are engagement milestones ONLY — never physiological fitness,
 * strength, health, or medical qualification scores.
 */

export const GAMIFICATION_SCHEMA_VERSION = 1 as const;
export const GAMIFICATION_STORAGE_KEY = 'fitnessVision.gamification.v1' as const;

export const XPEventType = {
  FIRST_WORKOUT: 'FIRST_WORKOUT',
  COMPLETED_WORKOUT: 'COMPLETED_WORKOUT',
  PERSONAL_RECORD: 'PERSONAL_RECORD',
  WEEKLY_GOAL: 'WEEKLY_GOAL',
  WEEKLY_CHALLENGE: 'WEEKLY_CHALLENGE',
} as const;

export type XPEventType = (typeof XPEventType)[keyof typeof XPEventType];

export interface XPEvent {
  /** Stable deterministic event ID preventing duplicate awards across restarts/rebuilds. */
  id: string;
  type: XPEventType;
  xpAmount: number;
  label: string;
  sourceId: string;
  awardedAtMs: number;
  dayKey: string;
  isManualParticipation?: boolean;
}

export type LevelTierName =
  | 'Starter'
  | 'Explorer'
  | 'Challenger'
  | 'Dedicated'
  | 'Achiever'
  | 'Veteran';

export interface UserLevel {
  level: number;
  tierName: LevelTierName;
  totalXp: number;
  currentLevelMinXp: number;
  nextLevelMinXp: number;
  xpIntoLevel: number;
  xpRequiredForNextLevel: number;
  progressPercent: number;
  disclaimer: string;
}

export const AchievementCategory = {
  WORKOUT_MILESTONES: 'WORKOUT_MILESTONES',
  CONSISTENCY: 'CONSISTENCY',
  PERFORMANCE: 'PERFORMANCE',
  HEALTHY_HABITS: 'HEALTHY_HABITS',
} as const;

export type AchievementCategory =
  (typeof AchievementCategory)[keyof typeof AchievementCategory];

export const AchievementStatus = {
  LOCKED: 'LOCKED',
  IN_PROGRESS: 'IN_PROGRESS',
  UNLOCKED: 'UNLOCKED',
} as const;

export type AchievementStatus =
  (typeof AchievementStatus)[keyof typeof AchievementStatus];

export interface AchievementDefinition {
  id: string;
  category: AchievementCategory;
  name: string;
  description: string;
  icon: string;
  targetValue: number;
  unit: string;
}

export interface UnlockedAchievement {
  definition: AchievementDefinition;
  status: AchievementStatus;
  currentValue: number;
  targetValue: number;
  progressPercent: number;
  unlockedAtMs: number | null;
}

export const WeeklyChallengeStatus = {
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  EXPIRED: 'EXPIRED',
  PAUSED_SAFETY: 'PAUSED_SAFETY',
} as const;

export type WeeklyChallengeStatus =
  (typeof WeeklyChallengeStatus)[keyof typeof WeeklyChallengeStatus];

export interface WeeklyChallenge {
  id: string;
  weekStartIso: string;
  title: string;
  description: string;
  targetCount: number;
  currentCount: number;
  progressPercent: number;
  status: WeeklyChallengeStatus;
  xpReward: number;
  safetyNote: string | null;
}

export interface MilestoneEvent {
  id: string;
  kind: 'LEVEL_UP' | 'ACHIEVEMENT' | 'CHALLENGE';
  title: string;
  detail: string;
  xpDelta: number;
  createdAtMs: number;
}

export interface GamificationPreferences {
  enabled: boolean;
  celebrationsEnabled: boolean;
}

export const DEFAULT_GAMIFICATION_PREFERENCES: GamificationPreferences = {
  enabled: true,
  celebrationsEnabled: true,
};

export interface GamificationProfile {
  schemaVersion: typeof GAMIFICATION_SCHEMA_VERSION;
  updatedAtMs: number;
  preferences: GamificationPreferences;
  /** Map of achievementId -> first unlocked timestamp (reconciled against live data). */
  achievementUnlockTimestamps: Record<string, number>;
  /** Stable milestone IDs already celebrated so each celebration displays at most once. */
  acknowledgedMilestoneIds: string[];
}

export interface GamificationSummary {
  enabled: boolean;
  level: UserLevel;
  totalXp: number;
  xpEvents: XPEvent[];
  achievements: UnlockedAchievement[];
  unlockedCount: number;
  totalAchievementsCount: number;
  recentAchievement: UnlockedAchievement | null;
  weeklyChallenges: WeeklyChallenge[];
  primaryChallenge: WeeklyChallenge | null;
  weeklyGoalStreakWeeks: number;
  unacknowledgedMilestones: MilestoneEvent[];
  latestWorkoutXpEarned: number;
}
