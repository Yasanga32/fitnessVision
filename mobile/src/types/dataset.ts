/**
 * Strongly typed contracts for Automatic Exercise Recognition Dataset Collection
 * Infrastructure (STEP 6.2.1).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for compatibility with
 * Node 22 `--experimental-strip-types`, TypeScript `tsc`, and Babel/Metro.
 *
 * PRIVACY & RESEARCH NOTES:
 * - Strictly opt-in, disabled by default, adult consenting participants only.
 * - Pseudonymous participant codes only (no real names, emails, or PII).
 * - Zero raw video, photographs, audio, GPS, or device identifiers.
 * - Missing coordinates/angles are preserved explicitly as `null` (never zero-filled).
 * - Ground-truth labels come strictly from the human collection operator, never
 *   from existing heuristic exercise trackers.
 */

import type { AnatomicalSide } from './exercise.ts';
import type { JointKey } from '../utils/angles.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

export const DATASET_SCHEMA_VERSION = '1.0.0' as const;
export type DatasetSchemaVersion = typeof DATASET_SCHEMA_VERSION;

export const DATASET_MANIFEST_STORAGE_KEY = 'fitnessVision.datasetManifest.v1';

// ---------------------------------------------------------------------------
// 1. Exercise Recognition Labels & Tracking Status
// ---------------------------------------------------------------------------

export const ExerciseRecognitionLabel = {
  SQUAT: 'squat',
  BICEP_CURL: 'bicep_curl',
  PUSH_UP: 'push_up',
  UNKNOWN: 'unknown',
} as const;

export type ExerciseRecognitionLabel =
  (typeof ExerciseRecognitionLabel)[keyof typeof ExerciseRecognitionLabel];

export const VALID_RECOGNITION_LABELS: readonly ExerciseRecognitionLabel[] = [
  ExerciseRecognitionLabel.SQUAT,
  ExerciseRecognitionLabel.BICEP_CURL,
  ExerciseRecognitionLabel.PUSH_UP,
  ExerciseRecognitionLabel.UNKNOWN,
];

export const UnknownMovementSubtype = {
  STANDING: 'standing',
  SITTING: 'sitting',
  WALKING: 'walking',
  ORDINARY_ARM_MOVEMENT: 'ordinary_arm_movement',
  EXERCISE_TRANSITION: 'exercise_transition',
  OTHER_UNSUPPORTED_EXERCISE: 'other_unsupported_exercise',
} as const;

export type UnknownMovementSubtype =
  (typeof UnknownMovementSubtype)[keyof typeof UnknownMovementSubtype];

/**
 * Explicitly distinguishes absent/lost pose tracking from an UNKNOWN exercise
 * movement. Absence of a detected person is NEVER proof of an unknown exercise.
 */
export const DatasetFrameTrackingStatus = {
  TRACKING: 'TRACKING',
  NO_POSE: 'NO_POSE',
  TRACKING_LOST: 'TRACKING_LOST',
  STALE: 'STALE',
} as const;

export type DatasetFrameTrackingStatus =
  (typeof DatasetFrameTrackingStatus)[keyof typeof DatasetFrameTrackingStatus];

export const DatasetRecordingStatus = {
  IDLE: 'IDLE',
  READY: 'READY',
  RECORDING: 'RECORDING',
  REVIEW: 'REVIEW',
  SAVED: 'SAVED',
  CANCELLED: 'CANCELLED',
  INVALIDATED: 'INVALIDATED',
} as const;

export type DatasetRecordingStatus =
  (typeof DatasetRecordingStatus)[keyof typeof DatasetRecordingStatus];

// ---------------------------------------------------------------------------
// 2. Participant, Session, Consent & Frame Structures
// ---------------------------------------------------------------------------

export interface DatasetConsentRecord {
  consented: boolean;
  isAdultConfirmed: boolean;
  consentedAtIso: string | null;
  consentVersion: string;
}

export interface DatasetParticipant {
  /** Pseudonymous operator-assigned code (e.g. `P001`); never a real name. */
  participantId: string;
  isSynthetic: boolean;
}

export interface DatasetRecordingSession {
  sessionId: string;
  participantId: string;
  createdAtIso: string;
  cameraPosition: 'front' | 'back';
  isMirrored: boolean;
  annotatedCameraView: CameraView;
  conditionTags: string[];
  notes?: string;
}

export interface DatasetLandmark {
  /** MediaPipe Pose landmark index (0..32). */
  index: number;
  /** X normalized by frame width (top-left origin, X right); valid values outside [0,1] are preserved, `null` if unavailable. */
  x: number | null;
  /** Y normalized by frame height (top-left origin, Y down); valid values outside [0,1] are preserved, `null` if unavailable. */
  y: number | null;
  /** MediaPipe relative depth Z (roughly same scale as X, may be negative, NOT meters), or `null` if unavailable. */
  z: number | null;
  /** Landmark visibility [0, 1], or `null` if unavailable. */
  visibility: number | null;
  /** Landmark presence [0, 1], or `null` if unavailable. */
  presence: number | null;
}

export interface DatasetJointAngleSample {
  key: JointKey;
  rawAngleDeg: number | null;
  smoothedAngleDeg: number | null;
  isReliable: boolean;
}

export interface DatasetCoordinateConvention {
  origin: 'top_left';
  xDirection: 'right';
  yDirection: 'down';
  normalizedRange: '0_to_1';
  isMirrored: boolean;
  cameraPosition: 'front' | 'back';
}

export interface DatasetPoseFrame {
  frameIndex: number;
  /** Monotonic elapsed timestamp from recording start (ms). */
  timestampMs: number;
  frameWidth: number | null;
  frameHeight: number | null;
  trackingStatus: DatasetFrameTrackingStatus;
  /** Preserved raw MediaPipe landmarks (length 33 when detected, `null` when absent). */
  landmarks: DatasetLandmark[] | null;
  /** Existing shared joint-angle measurements (missing values kept as `null`). */
  jointAngles: DatasetJointAngleSample[];
  /** Optional diagnostic stage from heuristic tracker (NEVER used as ground truth). */
  diagnosticTrackerStage?: string | null;
}

// ---------------------------------------------------------------------------
// 3. Quality Report, Sequence & Manifest
// ---------------------------------------------------------------------------

export interface DatasetQualityCriteria {
  minDurationSec: number;
  maxDurationSec: number;
  targetSampleRateHz: number;
  minEffectiveSampleRateHz: number;
  maxGapMs: number;
  minPoseCoverageRatio: number;
  minLandmarkVisibilityThreshold: number;
}

export const DEFAULT_DATASET_QUALITY_CRITERIA: DatasetQualityCriteria = {
  minDurationSec: 2.0,
  maxDurationSec: 30.0,
  targetSampleRateHz: 15.0,
  minEffectiveSampleRateHz: 8.0,
  maxGapMs: 500,
  minPoseCoverageRatio: 0.5,
  minLandmarkVisibilityThreshold: 0.5,
};

export interface DatasetQualityReport {
  totalFrames: number;
  durationMs: number;
  effectiveSampleRateHz: number;
  missingFrameIntervalCount: number;
  maxGapMs: number;
  poseDetectionCoverage: number;
  landmarkVisibilityCoverage: number;
  missingMeasurementFrames: number;
  invalidTimestampCount: number;
  nonFiniteCoordinateCount: number;
  trackingInterruptionCount: number;
  annotatedCameraView: CameraView;
  isContinuous: boolean;
  /** True only when structurally corrupted (e.g. non-monotonic/empty); difficult tracking is NOT corrupt. */
  isCorrupted: boolean;
  /** Distinguishes structurally usable recordings (even with imperfect visibility) from corrupted ones. */
  isUsableForResearch: boolean;
  warnings: string[];
}

export interface DatasetSequence {
  schemaVersion: DatasetSchemaVersion;
  recordingId: string;
  participantId: string;
  sessionId: string;
  /** Operator-provided ground-truth label (never inferred from tracker). */
  label: ExerciseRecognitionLabel;
  /** Optional subtype when `label === 'unknown'`. */
  unknownSubtype: UnknownMovementSubtype | null;
  /** Supported exercise variant descriptor (e.g. `bodyweight_squat`, `single_arm_curl`, `standard_floor_push_up`). */
  exerciseVariant: string;
  selectedSide: AnatomicalSide | null;
  annotatedCameraView: CameraView;
  coordinateConvention: DatasetCoordinateConvention;
  targetSampleRateHz: number;
  maxDurationSec: number;
  recordedAtIso: string;
  isSynthetic: boolean;
  conditionTags: string[];
  notes?: string;
  frames: DatasetPoseFrame[];
  qualityReport: DatasetQualityReport;
}

export interface DatasetManifestEntry {
  recordingId: string;
  participantId: string;
  sessionId: string;
  label: ExerciseRecognitionLabel;
  exerciseVariant: string;
  selectedSide: AnatomicalSide | null;
  annotatedCameraView: CameraView;
  recordedAtIso: string;
  frameCount: number;
  durationMs: number;
  isSynthetic: boolean;
  isCorrupted: boolean;
  isUsableForResearch: boolean;
  relativePath: string;
}

export interface DatasetManifest {
  schemaVersion: DatasetSchemaVersion;
  updatedAtIso: string;
  totalRecordings: number;
  recordings: DatasetManifestEntry[];
}
