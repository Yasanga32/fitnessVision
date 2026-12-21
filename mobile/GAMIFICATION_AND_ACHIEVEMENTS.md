# Gamification, Achievements & User Engagement (STEP 7.7)

## Overview

STEP 7.7 adds a **100% offline, deterministic, sustainable engagement system** built above STEP 7.4 recommendations, STEP 7.5 progress analytics, and STEP 7.6 offline coaching — with zero new npm dependencies and zero cloud sync changes.

> **Deferred Milestone Note**: **STEP 7.3.2** (live Supabase configuration, live PostgreSQL RLS verification, live authentication testing, and physical-device verification) remains **intentionally deferred**.

## XP Rules & Daily Limits

| Event | XP | Eligibility & Guardrails |
| --- | --- | --- |
| First Completed Workout | `100 XP` | First completed workout with ≥1 completed set |
| Qualifying Completed Workout | `50 XP` | Capped at **1 workout XP award per local calendar day** (`MAX_WORKOUT_XP_EVENTS_PER_DAY = 1`) to discourage overtraining/farming |
| Eligible New Personal Record | `25 XP` | Verified STEP 7.5 PRs only (`availability ≥ 70%`, non-manual sets) |
| Weekly Training Goal Completed | `100 XP` | Per tracked week meeting `targetDaysPerWeek` |
| Weekly Challenge Completed | `100 XP` | Per completed safety-approved weekly challenge |

Unfinished workouts, cancelled workouts, raw repetition counts, and excessive daily volume never award XP. Manual completions count toward participation rewards but are never represented as camera-verified performance.

## Level Tiers

- **Level 1–2**: Starter (`0`, `150` XP)
- **Level 3–4**: Explorer (`350`, `600` XP)
- **Level 5–7**: Challenger (`900`, `1250`, `1650` XP)
- **Level 8–10**: Dedicated (`2100`, `2600`, `3150` XP)
- **Level 11–15**: Achiever (`+600` XP/level)
- **Level 16+**: Veteran (`+750` XP/level)

Engagement levels reflect app participation milestones only — never strength, health, or professional qualifications.

## Achievements (15 Total)

- **Workout Milestones (6)**: First Step (1), Building Momentum (5), Double Digits (10), Quarter Century (25), Fifty Strong (50), Century Club (100).
- **Consistency (3)**: Weekly Goal Met (1w), Two-Week Rhythm (2w streak), Monthly Consistency (4w streak).
- **Performance (3)**: First Personal Record, All-Rounder (PRs across 3 supported exercises), Verified Progress (first comparable PR improvement).
- **Healthy Habits (3)**: Mindful Athlete (first optional feedback), Plan Finisher (completed weekly plan), Smart Recovery (first fatigue/soreness/recovery reflection).

## Idempotency, Deletion Reconciliation & Safety

- XP, levels, achievements, and challenges are **deterministically rebuilt** from authoritative completed workout history, PRs, plans, and feedback — preventing duplicate awards across restarts/re-renders and reconciling cleanly when a workout is deleted.
- Only preferences, first-seen achievement timestamps, and acknowledged milestone IDs are persisted locally per account (`fitnessVision.gamification.v1` vs `.account.<accountId>`).
- Safety and recovery ALWAYS override XP, streaks, and challenges: when pain is reported, workout challenges enter `PAUSED_SAFETY`.
- Milestone celebration banners are dismissible, non-blocking, reduced-motion friendly, celebrated at most once, and NEVER displayed during `isSessionProtected` (camera setup, countdowns, or active sets).

## Testing

```bash
cd mobile
npm run test:gamification
```
