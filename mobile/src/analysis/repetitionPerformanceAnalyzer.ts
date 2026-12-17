/**
 * Reusable Repetition & Hold Performance Analyzer (STEP 6.3.3, Section 2).
 *
 * Strictly observational & read-only with respect to exercise trackers:
 * - Never alters repetition counts or tracker state machines.
 * - Records repetition duration, observed range of motion, stage durations,
 *   tracking interruptions, completed vs incomplete cycles, and measurement
 *   availability ratio.
 * - Keeps HOLD_DURATION exercises (Plank) strictly separate from repetition cycles.
 * - Rejects stale/mismatched tracker generations cleanly.
 */

import {
  ExerciseTrackingMode,
  type ExerciseFrameOutput,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import {
  ExerciseMeasurementStatus,
  type ExerciseMeasurementSnapshot,
  type ExercisePerformanceSummary,
  type HoldPerformanceSummary,
  type RepetitionPerformanceRecord,
} from '../types/performance.ts';
import {
  extractExerciseMeasurementSnapshot,
  type ExtractMeasurementProfileOptions,
} from './exerciseMeasurementProfiles.ts';

export interface PerformanceAnalyzerIngestOptions
  extends ExtractMeasurementProfileOptions {
  expectedExerciseId: ExerciseTypeId;
  expectedTrackerGeneration: number;
  outputTrackerGeneration: number;
}

interface ActiveCycleBuffer {
  startedAtSec: number;
  lastTimestampSec: number;
  lastStage: string;
  stageDurationsSec: Record<string, number>;
  minVal: number | null;
  maxVal: number | null;
  interruptions: number;
  unreliableFrames: number;
  totalFrames: number;
  availableFrames: number;
}

export class RepetitionPerformanceAnalyzer {
  private boundExerciseId: ExerciseTypeId | null = null;
  private boundGeneration: number | null = null;
  private lastObservedReps = 0;
  private lastIngestedTimestampSec: number | null = null;
  private lastObservedHoldSec = 0;
  private activeCycle: ActiveCycleBuffer | null = null;
  private completedRecords: RepetitionPerformanceRecord[] = [];
  private incompleteRecords: RepetitionPerformanceRecord[] = [];
  private totalFrames = 0;
  private reliableFrames = 0;
  private totalInterruptions = 0;
  private lastWasReliable = true;

  // Hold-duration specific accumulators (kept strictly separate from reps)
  private holdTotalSec = 0;
  private currentUninterruptedHoldSec = 0;
  private longestUninterruptedHoldSec = 0;
  private holdSegmentCount = 0;
  private wasHolding = false;
  private holdMinAlignDeg: number | null = null;
  private holdMaxAlignDeg: number | null = null;

  public resetSession(): void {
    this.boundExerciseId = null;
    this.boundGeneration = null;
    this.lastObservedReps = 0;
    this.lastIngestedTimestampSec = null;
    this.lastObservedHoldSec = 0;
    this.activeCycle = null;
    this.completedRecords = [];
    this.incompleteRecords = [];
    this.totalFrames = 0;
    this.reliableFrames = 0;
    this.totalInterruptions = 0;
    this.lastWasReliable = true;
    this.holdTotalSec = 0;
    this.currentUninterruptedHoldSec = 0;
    this.longestUninterruptedHoldSec = 0;
    this.holdSegmentCount = 0;
    this.wasHolding = false;
    this.holdMinAlignDeg = null;
    this.holdMaxAlignDeg = null;
  }

  public abortActiveCycle(timestampSec?: number): void {
    if (this.activeCycle && this.boundExerciseId) {
      const endSec = timestampSec ?? this.activeCycle.lastTimestampSec;
      this.incompleteRecords.push(
        this.finalizeCycleBuffer(
          this.activeCycle,
          this.boundExerciseId,
          0,
          endSec,
          false,
          null,
          null,
        ),
      );
    }
    this.activeCycle = null;
    this.wasHolding = false;
    this.currentUninterruptedHoldSec = 0;
  }

  public ingest(
    output: ExerciseFrameOutput<any, any> | null,
    options: PerformanceAnalyzerIngestOptions,
  ): ExerciseMeasurementSnapshot | null {
    if (
      !output ||
      options.isStale === true ||
      output.exerciseId !== options.expectedExerciseId ||
      options.outputTrackerGeneration !== options.expectedTrackerGeneration
    ) {
      return null;
    }

    // Re-bind cleanly if exercise or tracker generation changed
    if (
      this.boundExerciseId !== options.expectedExerciseId ||
      this.boundGeneration !== options.expectedTrackerGeneration
    ) {
      this.abortActiveCycle(output.diagnostics.timestampSec);
      this.boundExerciseId = options.expectedExerciseId;
      this.boundGeneration = options.expectedTrackerGeneration;
      this.lastObservedReps = output.repetition.reps;
      this.lastObservedHoldSec = output.repetition.holdDurationSec ?? 0;
      this.lastIngestedTimestampSec = null;
      this.lastWasReliable = true;
      this.wasHolding = false;
      this.currentUninterruptedHoldSec = 0;
    }

    const snapshot = extractExerciseMeasurementSnapshot(output, options);
    const ts = snapshot.timestampSec;

    // Process each accepted tracker frame at most once (deduplicate repeated React renders)
    if (
      this.lastIngestedTimestampSec !== null &&
      ts === this.lastIngestedTimestampSec &&
      output.repetition.reps === this.lastObservedReps &&
      (output.repetition.holdDurationSec ?? 0) === this.lastObservedHoldSec
    ) {
      return null;
    }
    this.lastIngestedTimestampSec = ts;

    this.totalFrames += 1;
    if (snapshot.isReliableForAnalysis) {
      this.reliableFrames += 1;
    }
    if (this.lastWasReliable && !snapshot.isReliableForAnalysis) {
      this.totalInterruptions += 1;
      this.currentUninterruptedHoldSec = 0;
      if (this.activeCycle) {
        this.activeCycle.interruptions += 1;
      }
    }
    this.lastWasReliable = snapshot.isReliableForAnalysis;

    // 1. HOLD_DURATION exercises (Plank) — never populate repetition records
    if (snapshot.trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
      const isHolding = Boolean(output.repetition.isHolding);
      const rawHold = output.repetition.holdDurationSec ?? 0;
      const deltaHold = Math.max(0, rawHold - this.lastObservedHoldSec);
      this.lastObservedHoldSec = rawHold;

      if (isHolding && !this.wasHolding) {
        this.holdSegmentCount += 1;
        this.currentUninterruptedHoldSec = 0;
      }
      if (!isHolding) {
        this.currentUninterruptedHoldSec = 0;
      } else if (deltaHold > 0) {
        this.currentUninterruptedHoldSec =
          Math.round((this.currentUninterruptedHoldSec + deltaHold) * 1000) /
          1000;
        if (this.currentUninterruptedHoldSec > this.longestUninterruptedHoldSec) {
          this.longestUninterruptedHoldSec = this.currentUninterruptedHoldSec;
        }
      }
      this.wasHolding = isHolding;
      this.holdTotalSec = Math.max(this.holdTotalSec, rawHold);
      const alignMetric = snapshot.measurements.find(
        (m) => m.key === 'shoulder_hip_alignment' && m.status === ExerciseMeasurementStatus.AVAILABLE,
      );
      if (alignMetric && alignMetric.value !== null) {
        this.holdMinAlignDeg =
          this.holdMinAlignDeg === null
            ? alignMetric.value
            : Math.min(this.holdMinAlignDeg, alignMetric.value);
        this.holdMaxAlignDeg =
          this.holdMaxAlignDeg === null
            ? alignMetric.value
            : Math.max(this.holdMaxAlignDeg, alignMetric.value);
      }
      return snapshot;
    }

    // 2. REPETITIONS exercises
    const reps = output.repetition.reps;
    const isInProgress = output.repetition.isInProgress;
    const stage = String(output.stage.stage);

    // Handle external rep reset cleanly
    if (reps < this.lastObservedReps) {
      this.abortActiveCycle(ts);
      this.lastObservedReps = reps;
    }

    // Start tracking a cycle when movement enters in-progress
    if (isInProgress && !this.activeCycle) {
      this.activeCycle = {
        startedAtSec: ts,
        lastTimestampSec: ts,
        lastStage: stage,
        stageDurationsSec: {},
        minVal: snapshot.primaryRangeValue,
        maxVal: snapshot.primaryRangeValue,
        interruptions: 0,
        unreliableFrames: snapshot.isReliableForAnalysis ? 0 : 1,
        totalFrames: 1,
        availableFrames: snapshot.primaryRangeValue !== null ? 1 : 0,
      };
    } else if (this.activeCycle) {
      const dt = Math.max(0, ts - this.activeCycle.lastTimestampSec);
      if (dt > 0 && dt <= 1.0) {
        this.activeCycle.stageDurationsSec[this.activeCycle.lastStage] =
          Math.round(
            ((this.activeCycle.stageDurationsSec[this.activeCycle.lastStage] ?? 0) +
              dt) *
              1000,
          ) / 1000;
      }
      this.activeCycle.lastTimestampSec = ts;
      this.activeCycle.lastStage = stage;
      this.activeCycle.totalFrames += 1;
      if (!snapshot.isReliableForAnalysis) {
        this.activeCycle.unreliableFrames += 1;
      }
      if (snapshot.primaryRangeValue !== null) {
        this.activeCycle.availableFrames += 1;
        this.activeCycle.minVal =
          this.activeCycle.minVal === null
            ? snapshot.primaryRangeValue
            : Math.min(this.activeCycle.minVal, snapshot.primaryRangeValue);
        this.activeCycle.maxVal =
          this.activeCycle.maxVal === null
            ? snapshot.primaryRangeValue
            : Math.max(this.activeCycle.maxVal, snapshot.primaryRangeValue);
      }
    }

    // Completed repetition detected (strictly from tracker rep delta)
    if (reps > this.lastObservedReps) {
      const buf = this.activeCycle ?? {
        startedAtSec: ts,
        lastTimestampSec: ts,
        lastStage: stage,
        stageDurationsSec: {},
        minVal: snapshot.primaryRangeValue,
        maxVal: snapshot.primaryRangeValue,
        interruptions: 0,
        unreliableFrames: 0,
        totalFrames: 1,
        availableFrames: snapshot.primaryRangeValue !== null ? 1 : 0,
      };
      this.completedRecords.push(
        this.finalizeCycleBuffer(
          buf,
          output.exerciseId,
          reps,
          ts,
          true,
          snapshot.primaryRangeMetricKey,
          snapshot.primaryRangeUnit,
        ),
      );
      this.activeCycle = null;
      this.lastObservedReps = reps;
    } else if (!isInProgress && this.activeCycle) {
      // Movement left in-progress without incrementing rep -> incomplete cycle
      this.incompleteRecords.push(
        this.finalizeCycleBuffer(
          this.activeCycle,
          output.exerciseId,
          0,
          ts,
          false,
          snapshot.primaryRangeMetricKey,
          snapshot.primaryRangeUnit,
        ),
      );
      this.activeCycle = null;
    }

    return snapshot;
  }

  public getCompletedRepRecords(): readonly RepetitionPerformanceRecord[] {
    return this.completedRecords;
  }

  public getIncompleteCycleRecords(): readonly RepetitionPerformanceRecord[] {
    return this.incompleteRecords;
  }

  public getSummary(
    exerciseId: ExerciseTypeId,
    trackingMode: ExerciseTrackingMode,
  ): ExercisePerformanceSummary {
    const overallAvailability =
      this.totalFrames > 0
        ? Math.round((this.reliableFrames / this.totalFrames) * 1000) / 1000
        : 0;

    if (trackingMode === ExerciseTrackingMode.HOLD_DURATION) {
      const holdSummary: HoldPerformanceSummary = {
        exerciseId,
        totalHoldDurationSec: Math.round(this.holdTotalSec * 1000) / 1000,
        longestUninterruptedHoldSec:
          Math.round(this.longestUninterruptedHoldSec * 1000) / 1000,
        holdSegmentCount: this.holdSegmentCount,
        trackingInterruptions: this.totalInterruptions,
        observedMinAlignmentDeg: this.holdMinAlignDeg,
        observedMaxAlignmentDeg: this.holdMaxAlignDeg,
        measurementAvailabilityRatio: overallAvailability,
      };
      return {
        exerciseId,
        trackingMode,
        completedCyclesCount: 0,
        incompleteCyclesCount: 0,
        averageRepDurationSec: null,
        averageObservedRangeOfMotion: null,
        rangeMetricKey: null,
        rangeUnit: null,
        totalTrackingInterruptions: this.totalInterruptions,
        overallMeasurementAvailabilityRatio: overallAvailability,
        holdSummary,
      };
    }

    const completed = this.completedRecords;
    const avgDuration =
      completed.length > 0
        ? Math.round(
            (completed.reduce((s, r) => s + r.durationSec, 0) / completed.length) *
              1000,
          ) / 1000
        : null;
    const romRecords = completed.filter((r) => r.observedRangeOfMotion !== null);
    const avgRom =
      romRecords.length > 0
        ? Math.round(
            (romRecords.reduce((s, r) => s + (r.observedRangeOfMotion ?? 0), 0) /
              romRecords.length) *
              100,
          ) / 100
        : null;

    return {
      exerciseId,
      trackingMode,
      completedCyclesCount: completed.length,
      incompleteCyclesCount: this.incompleteRecords.length,
      averageRepDurationSec: avgDuration,
      averageObservedRangeOfMotion: avgRom,
      rangeMetricKey: completed[0]?.rangeMetricKey ?? null,
      rangeUnit: completed[0]?.rangeUnit ?? null,
      totalTrackingInterruptions: this.totalInterruptions,
      overallMeasurementAvailabilityRatio: overallAvailability,
      holdSummary: null,
    };
  }

  private finalizeCycleBuffer(
    buf: ActiveCycleBuffer,
    exerciseId: ExerciseTypeId,
    repNumber: number,
    completedAtSec: number,
    completed: boolean,
    rangeMetricKey: string | null,
    rangeUnit: RepetitionPerformanceRecord['rangeUnit'],
  ): RepetitionPerformanceRecord {
    const durationSec = Math.max(
      0,
      Math.round((completedAtSec - buf.startedAtSec) * 1000) / 1000,
    );
    const rom =
      buf.minVal !== null && buf.maxVal !== null
        ? Math.round((buf.maxVal - buf.minVal) * 100) / 100
        : null;
    const availRatio =
      buf.totalFrames > 0
        ? Math.round((buf.availableFrames / buf.totalFrames) * 1000) / 1000
        : 0;

    return {
      repNumber,
      exerciseId,
      startedAtSec: buf.startedAtSec,
      completedAtSec,
      durationSec,
      completed,
      rangeMetricKey,
      rangeUnit,
      observedMinValue: buf.minVal,
      observedMaxValue: buf.maxVal,
      observedRangeOfMotion: rom,
      stageDurationsSec: { ...buf.stageDurationsSec },
      trackingInterruptions: buf.interruptions,
      hadUnreliableFrames: buf.unreliableFrames > 0,
      measurementAvailabilityRatio: availRatio,
    };
  }
}
