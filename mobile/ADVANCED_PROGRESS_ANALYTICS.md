# Advanced Progress Analytics & Performance Insights (STEP 7.5)

## Overview

STEP 7.5 extends the existing `ProgressScreen` and `workoutHistoryAnalytics.ts` utilities into a modular, deterministic, **100% offline** analytics engine with SVG charts (`react-native-svg`, zero new dependencies), an interactive monthly activity calendar, personal records, weekly plan adherence, tracking-quality trends, and structured performance insights.

> **Deferred Milestone Note**: **STEP 7.3.2** (live Supabase configuration, live PostgreSQL RLS verification, live authentication testing, and physical-device verification) remains **intentionally deferred**. STEP 7.5 adds zero cloud tables, zero cloud sync payloads, and zero new charting libraries.

## Architecture

- `mobile/src/analytics/analyticsTypes.ts` — Versioned contracts (`ProgressSummary`, `ExercisePerformanceTrend`, `PersonalRecord`, `ActivityCalendarMonth`, `TrainingConsistencySummary`, `PlanAdherenceSummary`, `TrackingQualitySummary`, `PerformanceInsight`).
- `mobile/src/analytics/progressAnalytics.ts` — Date-range filtering (`7D`, `30D`, `90D`, `All Time`, `Custom`), dashboard summary, tracking quality, and deterministic performance insights.
- `mobile/src/analytics/exerciseAnalytics.ts` — Per-exercise analytics reusing `buildExerciseHistoryTrends`, strictly separating `REPETITIONS` vs `HOLD_DURATION` and disclosing incomplete resistance history.
- `mobile/src/analytics/personalRecords.ts` — Purely derived deterministic PR engine (`MAX_REPS_SET`, `MAX_REPS_WORKOUT`, `LONGEST_HOLD_SEC`, `MAX_WEIGHT_KG`, `MAX_VOLUME_KG`), excluding low-confidence tracking sessions (`availability < 0.70`) and recalculating automatically after workout deletion.
- `mobile/src/analytics/activityCalendar.ts` — Local-calendar Monday-start monthly grid constructed at local noon (`12:00:00`) for DST safety, leap-year support, multi-workout days, and planned rest/missed markers.
- `mobile/src/analytics/trainingConsistency.ts` — Reuses `computeWorkoutStreaks` and `aggregateWorkoutHistoryByPeriod`; separates consecutive calendar-day streaks from weekly goal-adherence streaks (`weeklyGoalStreakWeeks`).
- `mobile/src/analytics/planAdherence.ts` — Integrates with STEP 7.4 `WeeklyTrainingPlan`; excludes future upcoming sessions and planned rest days from elapsed adherence denominators; counts manually substituted completed workouts transparently; returns `adherencePercent: null` when no plan history exists.
- `mobile/src/hooks/useProgressAnalytics.ts` — Memoized React hook + pure `computeProgressAnalyticsSnapshot` orchestrator running outside camera-frame loops.
- `mobile/src/components/AnalyticsCharts.tsx` & `mobile/src/components/ActivityCalendarCard.tsx` — Dark-charcoal/lime SVG bar/line charts and interactive monthly calendar.

## Contracts Prepared for Future Milestones

- **STEP 7.6 (AI Fitness Coach)**: Consumes `PerformanceInsight[]`, `ProgressSummary`, `ExercisePerformanceTrend[]`, and `TrackingQualitySummary` directly.
- **STEP 7.7 (Gamification)**: Reuses `TrainingConsistencySummary` (`weeklyGoalStreakWeeks`, `weeksMeetingGoalCount`, `dailyStreaks`) and `PersonalRecord[]` without introducing XP, levels, or rewards yet.

## Privacy, Account Isolation & Limitations

- Derived strictly from the active account's authorized local repositories (`WorkoutRepository`, `RecommendationRepository`).
- Switching accounts or signing out resets transient analytics selections and isolates all derived data.
- Never fabricates calorie expenditure, body composition, muscle growth, or medical readiness scores.
- Measurement availability reflects 2D camera landmark visibility only — never labeled as biomechanical form accuracy.

## Testing

```bash
cd mobile
npm run test:progress
```
