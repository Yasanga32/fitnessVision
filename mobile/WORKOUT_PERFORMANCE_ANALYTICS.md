# Live Workout Performance Analytics & Persistence (STEP 6.3.6)

## Architecture & Live Integration Points

- **Live Ingestion (`WorkoutSessionManager.ingestTrackerOutput`)**:
  - Maintains a per-`exerciseInstanceId` `RepetitionPerformanceAnalyzer` map inside `WorkoutSessionManager` (zero extra React re-renders, zero duplicated MediaPipe inference).
  - Feeds frames to the analyzer **only after** all `ACTIVE_SET`, `isStale`, `isReadinessConfirmed`, `readinessRawState === 'READY'`, `exerciseId`, and `trackerGeneration` gates pass.
  - Deduplicates repeated frames (`lastIngestedTimestampSec` + unchanged rep/hold counts) so each accepted frame is processed at most once.
  - Aborts in-progress analyzer cycles cleanly on set completion, cancellation, pause, exercise skip, or side/camera switch.
- **Durable Persistence (`WorkoutRepository`)**:
  - `WorkoutSessionManager.buildSummary()` attaches compact `ExercisePerformanceSummary` objects to `WorkoutExerciseSummary.performanceSummary`.
  - `WorkoutRepository` validates optional `performanceSummary` payloads during load while remaining 100% backward-compatible with legacy v1 history entries where `performanceSummary` is omitted.
  - **Storage growth characteristics**: Only compact scalar summaries (~250–400 bytes per exercise instance) are persisted in AsyncStorage; raw camera frames, continuous landmark sequences, and per-frame logs are **never** stored.

## Persisted Analytics Schema (`ExercisePerformanceSummary`)

- `exerciseId`, `trackingMode` (`REPETITIONS` | `HOLD_DURATION`)
- `completedCyclesCount`, `incompleteCyclesCount`
- `averageRepDurationSec`, `averageObservedRangeOfMotion`, `rangeMetricKey`, `rangeUnit`
- `totalTrackingInterruptions`, `overallMeasurementAvailabilityRatio`
- `holdSummary` (Plank only, strictly separate from repetitions):
  - `targetHoldDurationSec`, `totalHoldDurationSec`, `longestUninterruptedHoldSec`, `manualHoldDurationSec`, `holdSegmentCount`, `trackingInterruptions`, `observedMinAlignmentDeg`, `observedMaxAlignmentDeg`, `measurementAvailabilityRatio`

## Historical Analytics Utilities (`src/analysis/workoutHistoryAnalytics.ts`)

- `aggregateWorkoutHistoryByPeriod(entries, 'DAY' | 'WEEK' | 'MONTH')` — local calendar day, Monday-start local week, and local month totals.
- `computeWorkoutStreaks(entries, referenceDateMs)` — local-calendar day (`YYYY-MM-DD`) streak policy; multiple workouts on the same day count once; streak stays active if the latest workout was today or yesterday.
- `buildExerciseHistoryTrends(entries, exerciseId)` — chronological per-exercise observed trends keeping tracked and manually recorded results strictly separate.
- `computeOverallWorkoutAnalytics(entries, referenceDateMs)` — overall frequency, tracked vs. manual totals, training duration, and streaks.
