/**
 * Strongly typed contracts for Exercise-Specific Measurement Profiles,
 * Repetition Performance Analysis, and Workout Analytics Preparation
 * (STEP 6.3.3).
 *
 * Strictly factual & observational:
 * - Never invents form-quality percentages, pose accuracy scores, or safety scores.
 * - Keeps time-based (HOLD_DURATION) analysis separate from repetition-based analysis.
 * - Never stores raw camera frames or continuous landmark sequences.
 */

import type {
  ExerciseTrackingMode,
  ExerciseTypeId,
  TrackingReliabilityLevel,
} from './exercise.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

export const ExerciseMeasurementStatus = {
  AVAILABLE: 'AVAILABLE',
  UNAVAILABLE: 'UNAVAILABLE',
  UNRELIABLE: 'UNRELIABLE',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
} as const;

export type ExerciseMeasurementStatus =
  (typeof ExerciseMeasurementStatus)[keyof typeof ExerciseMeasurementStatus];

export interface ExerciseProfileMeasurement {
  key: string;
  label: string;
  unit: 'deg' | 'ratio' | 'sec' | 'count' | 'percent';
  value: number | null;
  status: ExerciseMeasurementStatus;
  isReliable: boolean;
  reason?: string;
}

export interface ExerciseMeasurementSnapshot {
  exerciseId: ExerciseTypeId;
  trackingMode: ExerciseTrackingMode;
  timestampSec: number;
  cameraView: CameraView;
  reliabilityLevel: TrackingReliabilityLevel;
  isReliableForAnalysis: boolean;
  measurements: ExerciseProfileMeasurement[];
  primaryRangeMetricKey: string | null;
  primaryRangeUnit: 'deg' | 'ratio' | 'sec' | 'percent' | null;
  primaryRangeValue: number | null;
  limitations: string[];
}

export interface RepetitionPerformanceRecord {
  repNumber: number;
  exerciseId: ExerciseTypeId;
  startedAtSec: number;
  completedAtSec: number;
  durationSec: number;
  completed: boolean;
  rangeMetricKey: string | null;
  rangeUnit: 'deg' | 'ratio' | 'sec' | 'percent' | null;
  observedMinValue: number | null;
  observedMaxValue: number | null;
  observedRangeOfMotion: number | null;
  stageDurationsSec: Record<string, number>;
  trackingInterruptions: number;
  hadUnreliableFrames: boolean;
  measurementAvailabilityRatio: number;
}

export interface HoldPerformanceSummary {
  exerciseId: ExerciseTypeId;
  targetHoldDurationSec?: number;
  totalHoldDurationSec: number;
  longestUninterruptedHoldSec: number;
  manualHoldDurationSec?: number;
  holdSegmentCount: number;
  trackingInterruptions: number;
  observedMinAlignmentDeg: number | null;
  observedMaxAlignmentDeg: number | null;
  measurementAvailabilityRatio: number;
}

/**
 * Compact, backward-compatible performance summary suitable for optional
 * attachment to WorkoutExercise / WorkoutSummary analytics without persisting
 * raw frames or landmark sequences.
 */
export interface ExercisePerformanceSummary {
  exerciseId: ExerciseTypeId;
  trackingMode: ExerciseTrackingMode;
  completedCyclesCount: number;
  incompleteCyclesCount: number;
  averageRepDurationSec: number | null;
  averageObservedRangeOfMotion: number | null;
  rangeMetricKey: string | null;
  rangeUnit: 'deg' | 'ratio' | 'sec' | 'percent' | null;
  totalTrackingInterruptions: number;
  overallMeasurementAvailabilityRatio: number;
  holdSummary: HoldPerformanceSummary | null;
}
