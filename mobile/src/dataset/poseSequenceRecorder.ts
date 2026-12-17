/**
 * Framework-independent Pose Sequence Recorder for Exercise Recognition
 * Dataset Collection (STEP 6.2.1, Task 4).
 *
 * - Strictly opt-in: requires explicit adult participant consent and explicit
 *   operator label + pseudonymous participantId + sessionId before starting.
 * - Consumes existing shared pose landmarks and joint angles without running
 *   additional MediaPipe inference.
 * - Targets configurable ~15 Hz sampling while preserving real timestamps and
 *   never fabricating missing frames.
 * - Enforces bounded duration (default 30s) and bounded frame capacity.
 * - Rejects duplicate/out-of-order timestamps, sanitizes non-finite values to
 *   `null` (never zero-fills), invalidates on camera change, and locks label
 *   immutably once started.
 */

import type { AnatomicalSide } from '../types/exercise.ts';
import type { Dims, Landmark } from '../types/pose.ts';
import type { JointAngleMeasurement } from '../utils/angles.ts';
import type { CameraView } from '../utils/torsoInclination.ts';
import {
  DATASET_SCHEMA_VERSION,
  DatasetFrameTrackingStatus,
  DatasetRecordingStatus,
  VALID_RECOGNITION_LABELS,
  type DatasetConsentRecord,
  type DatasetCoordinateConvention,
  type DatasetJointAngleSample,
  type DatasetLandmark,
  type DatasetPoseFrame,
  type DatasetQualityCriteria,
  type DatasetSequence,
  type ExerciseRecognitionLabel,
  type UnknownMovementSubtype,
} from '../types/dataset.ts';
import { evaluateDatasetQuality } from './datasetQuality.ts';

export type DatasetClock = () => number;
export type DatasetIdGenerator = (prefix: string) => string;

export interface StartDatasetRecordingConfig {
  participantId: string;
  sessionId: string;
  label: ExerciseRecognitionLabel;
  unknownSubtype?: UnknownMovementSubtype | null;
  exerciseVariant?: string;
  selectedSide?: AnatomicalSide | null;
  annotatedCameraView: CameraView;
  cameraPosition: 'front' | 'back';
  isMirrored: boolean;
  targetSampleRateHz?: number;
  maxDurationSec?: number;
  conditionTags?: string[];
  notes?: string;
  isSynthetic?: boolean;
  consent: DatasetConsentRecord;
}

export interface AppendDatasetFrameInput {
  /** Monotonic wall/performance timestamp in milliseconds. */
  timestampMs: number;
  landmarks: Landmark[] | null;
  frameDimensions: Dims | null;
  jointAngles: JointAngleMeasurement[];
  isPersonDetected: boolean;
  isStale: boolean;
  diagnosticTrackerStage?: string | null;
}

export interface RecorderActionResult {
  ok: boolean;
  reason?: string;
  status: DatasetRecordingStatus;
  sequence?: DatasetSequence | null;
  autoStopped?: boolean;
}

export interface PoseSequenceRecorderOptions {
  clock?: DatasetClock;
  idGenerator?: DatasetIdGenerator;
  qualityCriteria?: Partial<DatasetQualityCriteria>;
}

const DEFAULT_VARIANT_BY_LABEL: Record<ExerciseRecognitionLabel, string> = {
  squat: 'bodyweight_squat',
  bicep_curl: 'single_arm_bicep_curl',
  push_up: 'standard_floor_push_up',
  unknown: 'unknown_movement',
};

function defaultIdGeneratorFactory(clock: DatasetClock): DatasetIdGenerator {
  let seq = 0;
  return (prefix: string) => {
    seq += 1;
    return `${prefix}_${clock()}_${seq}`;
  };
}

function toFiniteOrNull(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function sanitizeLandmarks(
  landmarks: Landmark[] | null,
): { sanitized: DatasetLandmark[] | null; nonFiniteDetected: number } {
  if (!landmarks || landmarks.length === 0) {
    return { sanitized: null, nonFiniteDetected: 0 };
  }
  let nonFiniteDetected = 0;
  const sanitized: DatasetLandmark[] = landmarks.map((lm, index) => {
    const x = toFiniteOrNull(lm.x);
    const y = toFiniteOrNull(lm.y);
    const z = toFiniteOrNull(lm.z);
    if (x === null || y === null || z === null) {
      nonFiniteDetected += 1;
    }
    return {
      index,
      x,
      y,
      z,
      visibility: toFiniteOrNull(lm.visibility),
      presence: toFiniteOrNull(lm.presence),
    };
  });
  return { sanitized, nonFiniteDetected };
}

function sanitizeJointAngles(
  measurements: readonly JointAngleMeasurement[],
): DatasetJointAngleSample[] {
  return measurements.map((m) => ({
    key: m.key,
    rawAngleDeg: toFiniteOrNull(m.rawAngle),
    smoothedAngleDeg: toFiniteOrNull(m.smoothedAngle),
    isReliable: Boolean(m.reliability.isReliable),
  }));
}

export class PoseSequenceRecorder {
  private readonly clock: DatasetClock;
  private readonly generateId: DatasetIdGenerator;
  private readonly qualityCriteria?: Partial<DatasetQualityCriteria>;

  private status: DatasetRecordingStatus = DatasetRecordingStatus.IDLE;
  private activeConfig: {
    recordingId: string;
    participantId: string;
    sessionId: string;
    label: ExerciseRecognitionLabel;
    unknownSubtype: UnknownMovementSubtype | null;
    exerciseVariant: string;
    selectedSide: AnatomicalSide | null;
    annotatedCameraView: CameraView;
    coordinateConvention: DatasetCoordinateConvention;
    targetSampleRateHz: number;
    minSampleIntervalMs: number;
    maxDurationMs: number;
    maxFrames: number;
    conditionTags: string[];
    notes?: string;
    isSynthetic: boolean;
    startedAtIso: string;
  } | null = null;

  private frames: DatasetPoseFrame[] = [];
  private firstInputTimestampMs: number | null = null;
  private lastAcceptedInputTimestampMs: number | null = null;
  private lastAcceptedElapsedMs: number | null = null;
  private rejectedDuplicateOrOutOfOrderCount = 0;
  private detectedNonFiniteCount = 0;
  private completedSequence: DatasetSequence | null = null;

  constructor(options: PoseSequenceRecorderOptions = {}) {
    this.clock = options.clock ?? (() => Date.now());
    this.generateId = options.idGenerator ?? defaultIdGeneratorFactory(this.clock);
    this.qualityCriteria = options.qualityCriteria;
  }

  public getStatus(): DatasetRecordingStatus {
    return this.status;
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  public getElapsedDurationMs(): number {
    return this.lastAcceptedElapsedMs ?? 0;
  }

  public getActiveRecordingLabel(): ExerciseRecognitionLabel | null {
    return this.activeConfig?.label ?? null;
  }

  public getReviewSequence(): DatasetSequence | null {
    return this.completedSequence;
  }

  public getDiagnostics(): {
    status: DatasetRecordingStatus;
    frameCount: number;
    elapsedMs: number;
    rejectedTimestampCount: number;
    detectedNonFiniteCount: number;
  } {
    return {
      status: this.status,
      frameCount: this.frames.length,
      elapsedMs: this.lastAcceptedElapsedMs ?? 0,
      rejectedTimestampCount: this.rejectedDuplicateOrOutOfOrderCount,
      detectedNonFiniteCount: this.detectedNonFiniteCount,
    };
  }

  public startRecording(config: StartDatasetRecordingConfig): RecorderActionResult {
    if (this.status === DatasetRecordingStatus.RECORDING) {
      return {
        ok: false,
        reason: 'A dataset recording is already in progress.',
        status: this.status,
      };
    }

    if (!config.consent.consented || !config.consent.isAdultConfirmed) {
      return {
        ok: false,
        reason:
          'Explicit adult participant consent is required before dataset recording.',
        status: this.status,
      };
    }

    const participantId = config.participantId.trim();
    const sessionId = config.sessionId.trim();
    if (participantId.length === 0) {
      return {
        ok: false,
        reason: 'A pseudonymous participant code is required.',
        status: this.status,
      };
    }
    if (sessionId.length === 0) {
      return {
        ok: false,
        reason: 'A recording session code is required.',
        status: this.status,
      };
    }
    if (!VALID_RECOGNITION_LABELS.includes(config.label)) {
      return {
        ok: false,
        reason: `Unsupported exercise label '${String(config.label)}'.`,
        status: this.status,
      };
    }

    const targetSampleRateHz =
      config.targetSampleRateHz &&
      Number.isFinite(config.targetSampleRateHz) &&
      config.targetSampleRateHz > 0
        ? Math.min(30, Math.max(5, config.targetSampleRateHz))
        : 15;

    const maxDurationSec =
      config.maxDurationSec &&
      Number.isFinite(config.maxDurationSec) &&
      config.maxDurationSec > 0
        ? Math.min(60, Math.max(3, config.maxDurationSec))
        : 30;

    const minSampleIntervalMs = Math.floor(1000 / targetSampleRateHz);
    const maxDurationMs = Math.round(maxDurationSec * 1000);
    // Strict memory cap: ~1.1x target frames + 30 buffer
    const maxFrames = Math.ceil(maxDurationSec * targetSampleRateHz * 1.1) + 30;

    this.frames = [];
    this.firstInputTimestampMs = null;
    this.lastAcceptedInputTimestampMs = null;
    this.lastAcceptedElapsedMs = null;
    this.rejectedDuplicateOrOutOfOrderCount = 0;
    this.detectedNonFiniteCount = 0;
    this.completedSequence = null;

    this.activeConfig = {
      recordingId: this.generateId('rec'),
      participantId,
      sessionId,
      label: config.label,
      unknownSubtype:
        config.label === 'unknown' ? (config.unknownSubtype ?? null) : null,
      exerciseVariant:
        config.exerciseVariant?.trim() || DEFAULT_VARIANT_BY_LABEL[config.label],
      selectedSide: config.selectedSide ?? null,
      annotatedCameraView: config.annotatedCameraView,
      coordinateConvention: {
        origin: 'top_left',
        xDirection: 'right',
        yDirection: 'down',
        normalizedRange: '0_to_1',
        isMirrored: config.isMirrored,
        cameraPosition: config.cameraPosition,
      },
      targetSampleRateHz,
      minSampleIntervalMs,
      maxDurationMs,
      maxFrames,
      conditionTags: [...(config.conditionTags ?? [])],
      notes: config.notes,
      isSynthetic: config.isSynthetic === true,
      startedAtIso: new Date(this.clock()).toISOString(),
    };

    this.status = DatasetRecordingStatus.RECORDING;
    return { ok: true, status: this.status };
  }

  public appendFrame(input: AppendDatasetFrameInput): RecorderActionResult {
    if (this.status !== DatasetRecordingStatus.RECORDING || !this.activeConfig) {
      return {
        ok: false,
        reason: 'Recorder is not actively recording.',
        status: this.status,
      };
    }

    if (!Number.isFinite(input.timestampMs) || input.timestampMs < 0) {
      this.rejectedDuplicateOrOutOfOrderCount += 1;
      return {
        ok: false,
        reason: 'Rejected non-finite or negative timestamp.',
        status: this.status,
      };
    }

    if (this.lastAcceptedInputTimestampMs !== null) {
      const delta = input.timestampMs - this.lastAcceptedInputTimestampMs;
      if (delta <= 0) {
        this.rejectedDuplicateOrOutOfOrderCount += 1;
        return {
          ok: false,
          reason: 'Rejected duplicate or out-of-order timestamp.',
          status: this.status,
        };
      }
      // Enforce target sample rate (~15 Hz) without fabricating frames
      if (delta < this.activeConfig.minSampleIntervalMs) {
        return {
          ok: true,
          reason: 'Sub-sampled frame skipped to maintain target rate.',
          status: this.status,
        };
      }
    }

    if (this.firstInputTimestampMs === null) {
      this.firstInputTimestampMs = input.timestampMs;
    }

    const elapsedMs = Math.round(input.timestampMs - this.firstInputTimestampMs);

    // Enforce bounded duration & bounded frame capacity
    if (
      elapsedMs > this.activeConfig.maxDurationMs ||
      this.frames.length >= this.activeConfig.maxFrames
    ) {
      const stopped = this.stopRecording();
      return {
        ...stopped,
        autoStopped: true,
      };
    }

    const { sanitized, nonFiniteDetected } = sanitizeLandmarks(input.landmarks);
    if (nonFiniteDetected > 0) {
      this.detectedNonFiniteCount += nonFiniteDetected;
    }

    let trackingStatus: DatasetFrameTrackingStatus;
    if (!input.isPersonDetected || sanitized === null) {
      trackingStatus = DatasetFrameTrackingStatus.NO_POSE;
    } else if (input.isStale) {
      trackingStatus = DatasetFrameTrackingStatus.STALE;
    } else {
      trackingStatus = DatasetFrameTrackingStatus.TRACKING;
    }

    const frame: DatasetPoseFrame = {
      frameIndex: this.frames.length,
      timestampMs: elapsedMs,
      frameWidth: toFiniteOrNull(input.frameDimensions?.width),
      frameHeight: toFiniteOrNull(input.frameDimensions?.height),
      trackingStatus,
      landmarks: sanitized,
      jointAngles: sanitizeJointAngles(input.jointAngles),
      diagnosticTrackerStage: input.diagnosticTrackerStage ?? null,
    };

    this.frames.push(frame);
    this.lastAcceptedInputTimestampMs = input.timestampMs;
    this.lastAcceptedElapsedMs = elapsedMs;

    if (
      elapsedMs >= this.activeConfig.maxDurationMs ||
      this.frames.length >= this.activeConfig.maxFrames
    ) {
      const stopped = this.stopRecording();
      return {
        ...stopped,
        autoStopped: true,
      };
    }

    return { ok: true, status: this.status };
  }

  public stopRecording(): RecorderActionResult {
    if (this.status !== DatasetRecordingStatus.RECORDING || !this.activeConfig) {
      return {
        ok: false,
        reason: 'No active recording to stop.',
        status: this.status,
      };
    }

    const cfg = this.activeConfig;
    const qualityReport = evaluateDatasetQuality(
      this.frames,
      cfg.annotatedCameraView,
      {
        ...(this.qualityCriteria ?? {}),
        targetSampleRateHz: cfg.targetSampleRateHz,
        maxDurationSec: cfg.maxDurationMs / 1000,
      },
    );

    const sequence: DatasetSequence = {
      schemaVersion: DATASET_SCHEMA_VERSION,
      recordingId: cfg.recordingId,
      participantId: cfg.participantId,
      sessionId: cfg.sessionId,
      label: cfg.label,
      unknownSubtype: cfg.unknownSubtype,
      exerciseVariant: cfg.exerciseVariant,
      selectedSide: cfg.selectedSide,
      annotatedCameraView: cfg.annotatedCameraView,
      coordinateConvention: { ...cfg.coordinateConvention },
      targetSampleRateHz: cfg.targetSampleRateHz,
      maxDurationSec: cfg.maxDurationMs / 1000,
      recordedAtIso: cfg.startedAtIso,
      isSynthetic: cfg.isSynthetic,
      conditionTags: [...cfg.conditionTags],
      notes: cfg.notes,
      frames: [...this.frames],
      qualityReport,
    };

    this.completedSequence = sequence;
    this.status = DatasetRecordingStatus.REVIEW;
    return { ok: true, status: this.status, sequence };
  }

  public cancelRecording(reason = 'Cancelled by operator.'): RecorderActionResult {
    this.frames = [];
    this.activeConfig = null;
    this.completedSequence = null;
    this.firstInputTimestampMs = null;
    this.lastAcceptedInputTimestampMs = null;
    this.lastAcceptedElapsedMs = null;
    this.status = DatasetRecordingStatus.CANCELLED;
    return { ok: true, reason, status: this.status };
  }

  /**
   * Camera changes alter mirroring and viewpoint mid-sequence, so any active
   * recording is immediately invalidated.
   */
  public handleCameraChange(): RecorderActionResult {
    if (this.status !== DatasetRecordingStatus.RECORDING) {
      return { ok: true, status: this.status };
    }
    this.frames = [];
    this.activeConfig = null;
    this.completedSequence = null;
    this.status = DatasetRecordingStatus.INVALIDATED;
    return {
      ok: true,
      reason: 'Recording invalidated because camera position changed mid-sequence.',
      status: this.status,
    };
  }

  public handleAppBackground(): RecorderActionResult {
    if (this.status === DatasetRecordingStatus.RECORDING) {
      return this.cancelRecording('Recording stopped because app was backgrounded.');
    }
    return { ok: true, status: this.status };
  }

  public markSaved(): void {
    if (this.status === DatasetRecordingStatus.REVIEW) {
      this.status = DatasetRecordingStatus.SAVED;
    }
  }

  public reset(): void {
    this.frames = [];
    this.activeConfig = null;
    this.completedSequence = null;
    this.firstInputTimestampMs = null;
    this.lastAcceptedInputTimestampMs = null;
    this.lastAcceptedElapsedMs = null;
    this.rejectedDuplicateOrOutOfOrderCount = 0;
    this.detectedNonFiniteCount = 0;
    this.status = DatasetRecordingStatus.IDLE;
  }
}
