/**
 * Real-Time Camera Readiness Engine (STEP 6.3.4, Section 2 & 3).
 *
 * Framework-independent state machine supporting:
 * - NO_PERSON_DETECTED
 * - REQUIRED_LANDMARKS_MISSING
 * - BODY_FRAMING_INSUFFICIENT
 * - CAMERA_VIEW_UNSUITABLE
 * - TRACKING_UNSTABLE
 * - STABILIZING
 * - READY
 *
 * Implements temporal stabilization (`stabilizationDurationMs`) and exit
 * hysteresis (`stateChangeDebounceMs`) to prevent rapidly oscillating messages.
 * Never infers exact physical distance, camera height, or guarantees safe form.
 */

import {
  AnatomicalSide,
  ExerciseId,
  TrackingReliabilityLevel,
  type ExerciseFrameOutput,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import type { Landmark } from '../types/pose.ts';
import {
  CameraReadinessState,
  type CameraReadinessSnapshot,
  type CameraSetupProfile,
  type LandmarkVisibilityIndicator,
} from '../types/readiness.ts';
import {
  LANDMARK_DISPLAY_LABELS,
  getCameraSetupProfile,
  getRequiredLandmarksForSide,
} from './cameraProfiles.ts';
import { isLandmarkInFrame } from '../utils/angles.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export interface CameraReadinessConfig {
  minVisibility: number;
  minPresence: number;
  stabilizationDurationMs: number;
  stateChangeDebounceMs: number;
  maxStaleGapMs: number;
}

export const DEFAULT_CAMERA_READINESS_CONFIG: CameraReadinessConfig = {
  minVisibility: 0.5,
  minPresence: 0.5,
  stabilizationDurationMs: 800,
  stateChangeDebounceMs: 300,
  maxStaleGapMs: 750,
};

export interface CameraReadinessInput {
  exerciseId: ExerciseTypeId;
  selectedSide: AnatomicalSide | null;
  landmarks: Landmark[] | null;
  frameDimensions: { width: number; height: number } | null;
  output: ExerciseFrameOutput<any, any> | null;
  expectedTrackerGeneration: number;
  outputTrackerGeneration: number;
  isPersonDetected: boolean;
  isStale: boolean;
  timestampMs: number;
}

function buildInstruction(
  state: CameraReadinessState,
  profile: CameraSetupProfile,
  selectedSide: AnatomicalSide | null,
  missingLabels: readonly string[],
): { primary: string; secondary: string | null } {
  switch (state) {
    case CameraReadinessState.NO_PERSON_DETECTED:
      return {
        primary: 'Move into the camera frame.',
        secondary: `Position yourself so your ${profile.requiredBodyRegionLabel.toLowerCase()} is visible.`,
      };
    case CameraReadinessState.REQUIRED_LANDMARKS_MISSING:
      if (profile.requiresSelectedSide && selectedSide) {
        return {
          primary: `Ensure your selected ${selectedSide.toLowerCase()} side is visible.`,
          secondary:
            missingLabels.length > 0
              ? `Not clearly visible: ${missingLabels.slice(0, 3).join(', ')}.`
              : profile.framingInstruction,
        };
      }
      return {
        primary: 'Adjust the phone so the required body region is visible.',
        secondary:
          missingLabels.length > 0
            ? `Not clearly visible: ${missingLabels.slice(0, 3).join(', ')}.`
            : profile.framingInstruction,
      };
    case CameraReadinessState.BODY_FRAMING_INSUFFICIENT:
      return {
        primary: profile.framingInstruction,
        secondary: `Keep your ${profile.requiredBodyRegionLabel.toLowerCase()} comfortably inside the frame.`,
      };
    case CameraReadinessState.CAMERA_VIEW_UNSUITABLE:
      return {
        primary: profile.viewInstruction,
        secondary: `Preferred view: ${profile.preferredCameraViews.join(' / ')}.`,
      };
    case CameraReadinessState.TRACKING_UNSTABLE:
      return {
        primary: 'Hold steady while tracking recovers.',
        secondary: 'Check lighting and keep required landmarks unobstructed.',
      };
    case CameraReadinessState.STABILIZING:
      return {
        primary: 'Hold your position while tracking stabilizes.',
        secondary: 'Almost ready to start.',
      };
    case CameraReadinessState.READY:
      return {
        primary: 'Camera setup ready.',
        secondary: 'Ready to begin exercise tracking.',
      };
  }
}

export class CameraReadinessEngine {
  private readonly cfg: CameraReadinessConfig;
  private boundExerciseId: ExerciseTypeId | null = null;
  private boundSide: AnatomicalSide | null = null;
  private boundGeneration: number | null = null;

  private stableState: CameraReadinessState =
    CameraReadinessState.NO_PERSON_DETECTED;
  private pendingState: CameraReadinessState | null = null;
  private pendingSinceMs: number | null = null;
  private stabilizingSinceMs: number | null = null;
  private lastTimestampMs: number | null = null;

  constructor(config: Partial<CameraReadinessConfig> = {}) {
    this.cfg = { ...DEFAULT_CAMERA_READINESS_CONFIG, ...config };
  }

  public getConfig(): CameraReadinessConfig {
    return { ...this.cfg };
  }

  public reset(): void {
    this.boundExerciseId = null;
    this.boundSide = null;
    this.boundGeneration = null;
    this.stableState = CameraReadinessState.NO_PERSON_DETECTED;
    this.pendingState = null;
    this.pendingSinceMs = null;
    this.stabilizingSinceMs = null;
    this.lastTimestampMs = null;
  }

  public evaluate(input: CameraReadinessInput): CameraReadinessSnapshot {
    const profile =
      getCameraSetupProfile(input.exerciseId) ??
      getCameraSetupProfile(ExerciseId.SQUAT)!;

    // Reset temporal stabilization on exercise switch, side switch, or tracker generation change
    if (
      this.boundExerciseId !== input.exerciseId ||
      this.boundSide !== input.selectedSide ||
      this.boundGeneration !== input.expectedTrackerGeneration
    ) {
      this.boundExerciseId = input.exerciseId;
      this.boundSide = input.selectedSide;
      this.boundGeneration = input.expectedTrackerGeneration;
      this.stableState = CameraReadinessState.NO_PERSON_DETECTED;
      this.pendingState = null;
      this.pendingSinceMs = null;
      this.stabilizingSinceMs = null;
      this.lastTimestampMs = null;
    }

    const nowMs = Number.isFinite(input.timestampMs) ? input.timestampMs : 0;
    const gapExceeded =
      this.lastTimestampMs !== null &&
      nowMs - this.lastTimestampMs > this.cfg.maxStaleGapMs;
    if (gapExceeded) {
      this.stabilizingSinceMs = null;
    }
    this.lastTimestampMs = nowMs;

    const requiredIndices = getRequiredLandmarksForSide(
      profile,
      input.selectedSide,
    );
    const indicators: LandmarkVisibilityIndicator[] = [];
    const missingLabels: string[] = [];
    const reasons: string[] = [];
    const detectedView =
      input.output?.reliability.cameraView ?? CameraView.UNKNOWN;

    let rawState: CameraReadinessState = CameraReadinessState.STABILIZING;

    // 1. Person detection & frame dimensions check
    if (
      !input.isPersonDetected ||
      !input.landmarks ||
      input.landmarks.length < 33 ||
      !input.frameDimensions ||
      input.frameDimensions.width <= 0 ||
      input.frameDimensions.height <= 0
    ) {
      rawState = CameraReadinessState.NO_PERSON_DETECTED;
      reasons.push('No person detected in camera frame.');
      for (const idx of requiredIndices) {
        const label = LANDMARK_DISPLAY_LABELS[idx] ?? `Landmark ${idx}`;
        indicators.push({
          landmarkIndex: idx,
          label,
          isVisible: false,
          visibility: 0,
          presence: 0,
        });
        missingLabels.push(label);
      }
    } else if (
      input.isStale ||
      !input.output ||
      input.output.exerciseId !== input.exerciseId ||
      input.outputTrackerGeneration !== input.expectedTrackerGeneration
    ) {
      rawState = CameraReadinessState.TRACKING_UNSTABLE;
      reasons.push('Waiting for fresh, generation-matched pose output.');
    } else {
      // 2. Check required landmarks visibility/presence
      let minX = 1;
      let maxX = 0;
      let minY = 1;
      let maxY = 0;

      for (const idx of requiredIndices) {
        const lm = input.landmarks[idx];
        const label = LANDMARK_DISPLAY_LABELS[idx] ?? `Landmark ${idx}`;
        const vis = lm && Number.isFinite(lm.visibility ?? 0) ? (lm.visibility ?? 1) : 0;
        const pres = lm && Number.isFinite(lm.presence ?? 0) ? (lm.presence ?? 1) : 0;
        const finite = lm !== undefined && Number.isFinite(lm.x) && Number.isFinite(lm.y);
        const inFrame = finite && isLandmarkInFrame(lm);
        const visible =
          inFrame && vis >= this.cfg.minVisibility && pres >= this.cfg.minPresence;

        indicators.push({
          landmarkIndex: idx,
          label,
          isVisible: visible,
          visibility: Math.round(vis * 100) / 100,
          presence: Math.round(pres * 100) / 100,
        });

        if (!visible) {
          missingLabels.push(label);
        } else {
          minX = Math.min(minX, lm.x);
          maxX = Math.max(maxX, lm.x);
          minY = Math.min(minY, lm.y);
          maxY = Math.max(maxY, lm.y);
        }
      }

      if (missingLabels.length > 0) {
        rawState = CameraReadinessState.REQUIRED_LANDMARKS_MISSING;
        reasons.push(`Missing required landmarks: ${missingLabels.join(', ')}.`);
      } else {
        // 3. Framing check on required landmarks only (never forces full-body for upper-body exercises)
        const spanX = maxX - minX;
        const spanY = maxY - minY;
        const primarySpan = Math.max(spanX, spanY);
        const margin = profile.minEdgeMarginRatio;
        const clipped =
          minX < margin ||
          maxX > 1 - margin ||
          minY < margin ||
          maxY > 1 - margin;

        if (primarySpan < profile.minRequiredSpanRatio) {
          rawState = CameraReadinessState.BODY_FRAMING_INSUFFICIENT;
          reasons.push('Required body region appears too small in frame.');
        } else if (primarySpan > profile.maxRequiredSpanRatio || clipped) {
          rawState = CameraReadinessState.BODY_FRAMING_INSUFFICIENT;
          reasons.push('Required body region is too close to the frame border.');
        } else if (detectedView === CameraView.UNKNOWN) {
          // Uncertain camera view is never treated as a confirmed suitable view
          rawState = CameraReadinessState.TRACKING_UNSTABLE;
          reasons.push(
            'Camera viewpoint uncertain; hold steady for clear view classification.',
          );
        } else if (!profile.acceptableCameraViews.includes(detectedView)) {
          // 4. Camera view suitability
          rawState = CameraReadinessState.CAMERA_VIEW_UNSUITABLE;
          reasons.push(
            `Detected ${detectedView} view; preferred ${profile.preferredCameraViews.join('/')}.`,
          );
        } else if (
          input.output.reliability.isTrackingLost ||
          input.output.reliability.level === TrackingReliabilityLevel.LOST
        ) {
          // 5. Tracking stability check
          rawState = CameraReadinessState.TRACKING_UNSTABLE;
          reasons.push('Pose tracking lost or unstable.');
        } else {
          // All checks passed -> enter or advance STABILIZING -> READY
          rawState = CameraReadinessState.STABILIZING;
        }
      }
    }

    // Temporal stabilization & hysteresis arbitration
    let stabilizationElapsedMs = 0;
    if (rawState === CameraReadinessState.STABILIZING) {
      this.pendingState = null;
      this.pendingSinceMs = null;

      if (this.stabilizingSinceMs === null) {
        this.stabilizingSinceMs = nowMs;
      }
      stabilizationElapsedMs = Math.max(0, nowMs - this.stabilizingSinceMs);
      if (stabilizationElapsedMs >= this.cfg.stabilizationDurationMs) {
        this.stableState = CameraReadinessState.READY;
      } else {
        this.stableState = CameraReadinessState.STABILIZING;
      }
    } else {
      this.stabilizingSinceMs = null;

      // Immediate transition on NO_PERSON_DETECTED or TRACKING_UNSTABLE when already unready;
      // apply debounce when leaving READY or switching between non-ready states to prevent flicker.
      if (rawState === this.stableState) {
        this.pendingState = null;
        this.pendingSinceMs = null;
      } else if (
        this.stableState === CameraReadinessState.NO_PERSON_DETECTED
      ) {
        this.stableState = rawState;
        this.pendingState = null;
        this.pendingSinceMs = null;
      } else {
        if (this.pendingState !== rawState) {
          this.pendingState = rawState;
          this.pendingSinceMs = nowMs;
        }
        const pendingElapsed =
          this.pendingSinceMs !== null ? nowMs - this.pendingSinceMs : 0;
        if (pendingElapsed >= this.cfg.stateChangeDebounceMs) {
          this.stableState = rawState;
          this.pendingState = null;
          this.pendingSinceMs = null;
        }
      }
    }

    const isReady = this.stableState === CameraReadinessState.READY;
    const stabilizationProgress = isReady
      ? 1
      : this.stableState === CameraReadinessState.STABILIZING
        ? Math.min(
            1,
            Math.round(
              (stabilizationElapsedMs / Math.max(1, this.cfg.stabilizationDurationMs)) *
                1000,
            ) / 1000,
          )
        : 0;

    const { primary, secondary } = buildInstruction(
      this.stableState,
      profile,
      input.selectedSide,
      missingLabels,
    );

    return {
      exerciseId: input.exerciseId,
      selectedSide: input.selectedSide,
      state: this.stableState,
      rawState,
      isReady,
      stabilizationProgress,
      stabilizationElapsedMs,
      requiredStabilizationMs: this.cfg.stabilizationDurationMs,
      preferredCameraViews: profile.preferredCameraViews,
      detectedCameraView: detectedView,
      instruction: primary,
      secondaryInstruction: secondary,
      missingLandmarkLabels: missingLabels,
      landmarkIndicators: indicators,
      reasons,
      timestampMs: nowMs,
      trackerGeneration: input.expectedTrackerGeneration,
    };
  }
}
