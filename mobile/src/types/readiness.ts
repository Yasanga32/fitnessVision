/**
 * Strongly typed contracts for Intelligent Camera Positioning & Workout
 * Readiness (STEP 6.3.4).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 *
 * NOTE: Camera readiness assesses 2D landmark visibility, framing, and
 * approximate viewpoint suitability only. It never claims to measure exact
 * physical distance, camera height, or guarantee correct/safe exercise form.
 */

import type { AnatomicalSide, ExerciseTypeId } from './exercise.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

export const CameraReadinessState = {
  NO_PERSON_DETECTED: 'NO_PERSON_DETECTED',
  REQUIRED_LANDMARKS_MISSING: 'REQUIRED_LANDMARKS_MISSING',
  BODY_FRAMING_INSUFFICIENT: 'BODY_FRAMING_INSUFFICIENT',
  CAMERA_VIEW_UNSUITABLE: 'CAMERA_VIEW_UNSUITABLE',
  TRACKING_UNSTABLE: 'TRACKING_UNSTABLE',
  STABILIZING: 'STABILIZING',
  READY: 'READY',
} as const;

export type CameraReadinessState =
  (typeof CameraReadinessState)[keyof typeof CameraReadinessState];

export const BodyFramingRegion = {
  FULL_BODY: 'FULL_BODY',
  UPPER_BODY: 'UPPER_BODY',
  FLOOR_FULL_BODY: 'FLOOR_FULL_BODY',
  LOWER_BODY_AND_FOOT: 'LOWER_BODY_AND_FOOT',
} as const;

export type BodyFramingRegion =
  (typeof BodyFramingRegion)[keyof typeof BodyFramingRegion];

export const ReadinessGatePhase = {
  IDLE: 'IDLE',
  CHECKING: 'CHECKING',
  COUNTDOWN: 'COUNTDOWN',
  ACTIVE: 'ACTIVE',
  INTERRUPTED: 'INTERRUPTED',
} as const;

export type ReadinessGatePhase =
  (typeof ReadinessGatePhase)[keyof typeof ReadinessGatePhase];

export interface CameraSetupProfile {
  readonly exerciseId: ExerciseTypeId;
  readonly displayName: string;
  readonly preferredCameraViews: readonly CameraView[];
  readonly acceptableCameraViews: readonly CameraView[];
  readonly requiredBodyRegion: BodyFramingRegion;
  readonly requiredBodyRegionLabel: string;
  readonly requiresSelectedSide: boolean;
  /** Landmarks required when LEFT side is selected (or bilateral when requiresSelectedSide=false). */
  readonly leftRequiredLandmarks: readonly number[];
  /** Landmarks required when RIGHT side is selected (or bilateral when requiresSelectedSide=false). */
  readonly rightRequiredLandmarks: readonly number[];
  /** Minimum normalized bounding-box span of required landmarks along primary axis (provisional). */
  readonly minRequiredSpanRatio: number;
  /** Maximum normalized bounding-box span before user is too close / clipped (provisional). */
  readonly maxRequiredSpanRatio: number;
  /** Minimum margin from frame border [0..1] for required landmarks (provisional). */
  readonly minEdgeMarginRatio: number;
  readonly viewInstruction: string;
  readonly framingInstruction: string;
  readonly setupNotes: readonly string[];
}

export interface LandmarkVisibilityIndicator {
  readonly landmarkIndex: number;
  readonly label: string;
  readonly isVisible: boolean;
  readonly visibility: number;
  readonly presence: number;
}

export interface CameraReadinessSnapshot {
  readonly exerciseId: ExerciseTypeId;
  readonly selectedSide: AnatomicalSide | null;
  readonly state: CameraReadinessState;
  readonly rawState: CameraReadinessState;
  readonly isReady: boolean;
  readonly stabilizationProgress: number;
  readonly stabilizationElapsedMs: number;
  readonly requiredStabilizationMs: number;
  readonly preferredCameraViews: readonly CameraView[];
  readonly detectedCameraView: CameraView;
  readonly instruction: string;
  readonly secondaryInstruction: string | null;
  readonly missingLandmarkLabels: readonly string[];
  readonly landmarkIndicators: readonly LandmarkVisibilityIndicator[];
  readonly reasons: readonly string[];
  readonly timestampMs: number;
  readonly trackerGeneration: number;
}
