/**
 * Reusable Dataset Recording Quality Evaluator (STEP 6.2.1, Task 5).
 *
 * Evaluates structural integrity, timestamp continuity, sample rate, pose
 * coverage, and landmark visibility. Explicitly distinguishes structurally
 * corrupted recordings from usable real-world recordings containing tracking
 * difficulties. Never evaluates exercise technique or form.
 */

import type { CameraView } from '../utils/torsoInclination.ts';
import {
  DEFAULT_DATASET_QUALITY_CRITERIA,
  DatasetFrameTrackingStatus,
  type DatasetPoseFrame,
  type DatasetQualityCriteria,
  type DatasetQualityReport,
} from '../types/dataset.ts';

export function evaluateDatasetQuality(
  frames: readonly DatasetPoseFrame[],
  annotatedCameraView: CameraView,
  criteriaOverride?: Partial<DatasetQualityCriteria>,
): DatasetQualityReport {
  const criteria: DatasetQualityCriteria = {
    ...DEFAULT_DATASET_QUALITY_CRITERIA,
    ...(criteriaOverride ?? {}),
  };

  const warnings: string[] = [];
  const totalFrames = frames.length;

  if (totalFrames === 0) {
    return {
      totalFrames: 0,
      durationMs: 0,
      effectiveSampleRateHz: 0,
      missingFrameIntervalCount: 0,
      maxGapMs: 0,
      poseDetectionCoverage: 0,
      landmarkVisibilityCoverage: 0,
      missingMeasurementFrames: 0,
      invalidTimestampCount: 0,
      nonFiniteCoordinateCount: 0,
      trackingInterruptionCount: 0,
      annotatedCameraView,
      isContinuous: false,
      isCorrupted: true,
      isUsableForResearch: false,
      warnings: ['Recording contains zero frames.'],
    };
  }

  let invalidTimestampCount = 0;
  let nonFiniteCoordinateCount = 0;
  let missingFrameIntervalCount = 0;
  let maxGapMs = 0;
  let poseDetectedFrames = 0;
  let missingMeasurementFrames = 0;
  let trackingInterruptionCount = 0;
  let visibleLandmarkCount = 0;
  let totalLandmarkSlots = 0;

  let prevTs: number | null = null;
  let prevWasTracking = false;

  for (let i = 0; i < totalFrames; i++) {
    const f = frames[i];

    // Timestamp checks
    if (!Number.isFinite(f.timestampMs) || f.timestampMs < 0) {
      invalidTimestampCount += 1;
    } else if (prevTs !== null) {
      const gap = f.timestampMs - prevTs;
      if (gap <= 0) {
        invalidTimestampCount += 1;
      } else {
        if (gap > maxGapMs) maxGapMs = gap;
        if (gap > criteria.maxGapMs) {
          missingFrameIntervalCount += 1;
        }
      }
    }
    if (Number.isFinite(f.timestampMs) && f.timestampMs >= 0) {
      prevTs = f.timestampMs;
    }

    // Tracking & interruption coverage
    const isTracking =
      f.trackingStatus === DatasetFrameTrackingStatus.TRACKING &&
      f.landmarks !== null &&
      f.landmarks.length > 0;
    if (isTracking) {
      poseDetectedFrames += 1;
    } else if (prevWasTracking) {
      trackingInterruptionCount += 1;
    }
    prevWasTracking = isTracking;

    // Landmark coordinate validity & visibility coverage
    if (f.landmarks) {
      for (const lm of f.landmarks) {
        totalLandmarkSlots += 1;
        const coordsValid =
          (lm.x === null || Number.isFinite(lm.x)) &&
          (lm.y === null || Number.isFinite(lm.y)) &&
          (lm.z === null || Number.isFinite(lm.z));
        if (!coordsValid) {
          nonFiniteCoordinateCount += 1;
        }
        if (
          lm.x !== null &&
          lm.y !== null &&
          (lm.visibility === null ||
            lm.visibility >= criteria.minLandmarkVisibilityThreshold)
        ) {
          visibleLandmarkCount += 1;
        }
      }
    }

    // Missing joint-angle measurements
    const hasAnyReliableAngle = f.jointAngles.some(
      (a) => a.isReliable && a.smoothedAngleDeg !== null,
    );
    if (!hasAnyReliableAngle) {
      missingMeasurementFrames += 1;
    }
  }

  const firstValidTs = frames[0].timestampMs;
  const lastValidTs = frames[totalFrames - 1].timestampMs;
  const durationMs =
    Number.isFinite(firstValidTs) &&
    Number.isFinite(lastValidTs) &&
    lastValidTs >= firstValidTs
      ? lastValidTs - firstValidTs
      : 0;

  const durationSec = durationMs / 1000;
  const effectiveSampleRateHz =
    durationSec > 0 ? Math.round(((totalFrames - 1) / durationSec) * 100) / 100 : 0;

  const poseDetectionCoverage =
    Math.round((poseDetectedFrames / totalFrames) * 1000) / 1000;
  const landmarkVisibilityCoverage =
    totalLandmarkSlots > 0
      ? Math.round((visibleLandmarkCount / totalLandmarkSlots) * 1000) / 1000
      : 0;

  const isContinuous =
    invalidTimestampCount === 0 && missingFrameIntervalCount === 0;

  if (invalidTimestampCount > 0) {
    warnings.push(
      `Detected ${invalidTimestampCount} invalid or non-monotonic timestamp(s).`,
    );
  }
  if (nonFiniteCoordinateCount > 0) {
    warnings.push(
      `Detected ${nonFiniteCoordinateCount} non-finite landmark coordinate(s).`,
    );
  }
  if (durationSec < criteria.minDurationSec) {
    warnings.push(
      `Recording duration (${durationSec.toFixed(2)}s) is shorter than ${criteria.minDurationSec}s.`,
    );
  }
  if (effectiveSampleRateHz > 0 && effectiveSampleRateHz < criteria.minEffectiveSampleRateHz) {
    warnings.push(
      `Effective sample rate (${effectiveSampleRateHz} Hz) is below ${criteria.minEffectiveSampleRateHz} Hz.`,
    );
  }
  if (missingFrameIntervalCount > 0) {
    warnings.push(
      `Contains ${missingFrameIntervalCount} frame gap(s) exceeding ${criteria.maxGapMs}ms (max ${Math.round(maxGapMs)}ms).`,
    );
  }
  if (poseDetectionCoverage < criteria.minPoseCoverageRatio) {
    warnings.push(
      `Low pose detection coverage (${Math.round(poseDetectionCoverage * 100)}%). Usable as a difficult example if annotated accurately.`,
    );
  }

  // Structural corruption vs real-world tracking difficulty
  const isCorrupted =
    invalidTimestampCount > 0 || nonFiniteCoordinateCount > 0;
  const isUsableForResearch = !isCorrupted && totalFrames >= 2;

  return {
    totalFrames,
    durationMs,
    effectiveSampleRateHz,
    missingFrameIntervalCount,
    maxGapMs,
    poseDetectionCoverage,
    landmarkVisibilityCoverage,
    missingMeasurementFrames,
    invalidTimestampCount,
    nonFiniteCoordinateCount,
    trackingInterruptionCount,
    annotatedCameraView,
    isContinuous,
    isCorrupted,
    isUsableForResearch,
    warnings,
  };
}
