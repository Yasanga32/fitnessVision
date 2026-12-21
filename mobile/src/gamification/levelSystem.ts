/**
 * Deterministic Level Progression System (STEP 7.7, Section 4).
 *
 * Tiers:
 * - Level 1–2: Starter
 * - Level 3–4: Explorer
 * - Level 5–7: Challenger
 * - Level 8–10: Dedicated
 * - Level 11–15: Achiever
 * - Level 16+: Veteran
 */

import type { LevelTierName, UserLevel } from './gamificationTypes.ts';

export const LEVEL_DISCLAIMER =
  'XP and engagement levels reflect app participation milestones only — not real-world strength, health, or professional training qualifications.';

const EXPLICIT_THRESHOLDS: readonly number[] = [
  0, // Level 1
  150, // Level 2
  350, // Level 3
  600, // Level 4
  900, // Level 5
  1250, // Level 6
  1650, // Level 7
  2100, // Level 8
  2600, // Level 9
  3150, // Level 10
  3750, // Level 11
  4350, // Level 12
  4950, // Level 13
  5550, // Level 14
  6150, // Level 15
  6900, // Level 16
];

export function getMinXpForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= EXPLICIT_THRESHOLDS.length) {
    return EXPLICIT_THRESHOLDS[safeLevel - 1];
  }
  const extraLevels = safeLevel - EXPLICIT_THRESHOLDS.length;
  return EXPLICIT_THRESHOLDS[EXPLICIT_THRESHOLDS.length - 1] + extraLevels * 750;
}

export function getTierNameForLevel(level: number): LevelTierName {
  if (level <= 2) return 'Starter';
  if (level <= 4) return 'Explorer';
  if (level <= 7) return 'Challenger';
  if (level <= 10) return 'Dedicated';
  if (level <= 15) return 'Achiever';
  return 'Veteran';
}

export function computeUserLevel(rawTotalXp: number): UserLevel {
  const totalXp = Math.max(0, Math.floor(Number.isFinite(rawTotalXp) ? rawTotalXp : 0));

  let level = 1;
  while (getMinXpForLevel(level + 1) <= totalXp) {
    level += 1;
    if (level >= 100) break; // safety cap
  }

  const currentLevelMinXp = getMinXpForLevel(level);
  const nextLevelMinXp = getMinXpForLevel(level + 1);
  const span = Math.max(1, nextLevelMinXp - currentLevelMinXp);
  const xpIntoLevel = totalXp - currentLevelMinXp;
  const xpRequiredForNextLevel = Math.max(0, nextLevelMinXp - totalXp);
  const progressPercent = Math.min(100, Math.round((xpIntoLevel / span) * 100));

  return {
    level,
    tierName: getTierNameForLevel(level),
    totalXp,
    currentLevelMinXp,
    nextLevelMinXp,
    xpIntoLevel,
    xpRequiredForNextLevel,
    progressPercent,
    disclaimer: LEVEL_DISCLAIMER,
  };
}
