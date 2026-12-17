/**
 * Deterministic Synthetic Dataset Fixtures (STEP 6.2.1, Task 12).
 *
 * Explicitly marked `isSynthetic: true`. Used ONLY to verify dataset schema,
 * preprocessing, quality evaluation, and import/export contracts. Never used
 * to report real-world classifier accuracy or presented as real participants.
 */

import { AnatomicalSide } from '../types/exercise.ts';
import { CameraView } from '../utils/torsoInclination.ts';
import {
  DATASET_SCHEMA_VERSION,
  DatasetFrameTrackingStatus,
  ExerciseRecognitionLabel,
  UnknownMovementSubtype,
  type DatasetLandmark,
  type DatasetPoseFrame,
  type DatasetSequence,
} from '../types/dataset.ts';
import { evaluateDatasetQuality } from './datasetQuality.ts';

function createSyntheticLandmarks(
  phase: number,
  options: { dropHip?: boolean; injectNaN?: boolean } = {},
): DatasetLandmark[] {
  const landmarks: DatasetLandmark[] = [];
  for (let i = 0; i < 33; i++) {
    let x: number | null = 0.5 + (i % 2 === 0 ? 0.05 : -0.05);
    let y: number | null = 0.2 + (i / 33) * 0.6 + Math.sin(phase) * 0.05;
    let visibility: number | null = 0.95;

    if (i === 11 || i === 12) {
      y = 0.3;
    } else if (i === 23 || i === 24) {
      y = 0.55;
      if (options.dropHip) {
        x = null;
        y = null;
        visibility = 0.1;
      }
    }
    if (options.injectNaN && i === 13) {
      x = Number.NaN;
    }
    landmarks.push({ index: i, x, y, z: 0, visibility, presence: 0.95 });
  }
  return landmarks;
}

function buildSyntheticSequence(params: {
  recordingId: string;
  participantId: string;
  sessionId: string;
  label: ExerciseRecognitionLabel;
  unknownSubtype?: UnknownMovementSubtype | null;
  selectedSide?: AnatomicalSide | null;
  frameCount?: number;
  dropHipsOnOdd?: boolean;
  trackingLossMiddle?: boolean;
  corruptTimestamp?: boolean;
}): DatasetSequence {
  const count = params.frameCount ?? 35;
  const frames: DatasetPoseFrame[] = [];

  for (let i = 0; i < count; i++) {
    const phase = (i / Math.max(1, count - 1)) * Math.PI * 2;
    const isLost =
      params.trackingLossMiddle === true && i >= 12 && i <= 16;
    const ts =
      params.corruptTimestamp === true && i === 10
        ? i * 67 - 200
        : i * 67;

    frames.push({
      frameIndex: i,
      timestampMs: ts,
      frameWidth: 720,
      frameHeight: 1280,
      trackingStatus: isLost
        ? DatasetFrameTrackingStatus.NO_POSE
        : DatasetFrameTrackingStatus.TRACKING,
      landmarks: isLost
        ? null
        : createSyntheticLandmarks(phase, {
            dropHip: params.dropHipsOnOdd === true && i % 2 === 1,
          }),
      jointAngles: [
        {
          key: 'L-Elb',
          rawAngleDeg: isLost ? null : 140 - Math.sin(phase) * 40,
          smoothedAngleDeg: isLost ? null : 140 - Math.sin(phase) * 40,
          isReliable: !isLost,
        },
        {
          key: 'R-Elb',
          rawAngleDeg: isLost ? null : 140 - Math.sin(phase) * 40,
          smoothedAngleDeg: isLost ? null : 140 - Math.sin(phase) * 40,
          isReliable: !isLost,
        },
        {
          key: 'L-Hip',
          rawAngleDeg: isLost ? null : 160 - Math.sin(phase) * 35,
          smoothedAngleDeg: isLost ? null : 160 - Math.sin(phase) * 35,
          isReliable: !isLost,
        },
        {
          key: 'R-Hip',
          rawAngleDeg: isLost ? null : 160 - Math.sin(phase) * 35,
          smoothedAngleDeg: isLost ? null : 160 - Math.sin(phase) * 35,
          isReliable: !isLost,
        },
        {
          key: 'L-Knee',
          rawAngleDeg: isLost ? null : 170 - Math.sin(phase) * 50,
          smoothedAngleDeg: isLost ? null : 170 - Math.sin(phase) * 50,
          isReliable: !isLost,
        },
        {
          key: 'R-Knee',
          rawAngleDeg: isLost ? null : 170 - Math.sin(phase) * 50,
          smoothedAngleDeg: isLost ? null : 170 - Math.sin(phase) * 50,
          isReliable: !isLost,
        },
      ],
    });
  }

  const qualityReport = evaluateDatasetQuality(frames, CameraView.SIDE);

  return {
    schemaVersion: DATASET_SCHEMA_VERSION,
    recordingId: params.recordingId,
    participantId: params.participantId,
    sessionId: params.sessionId,
    label: params.label,
    unknownSubtype: params.unknownSubtype ?? null,
    exerciseVariant:
      params.label === ExerciseRecognitionLabel.SQUAT
        ? 'bodyweight_squat'
        : params.label === ExerciseRecognitionLabel.BICEP_CURL
        ? 'single_arm_bicep_curl'
        : params.label === ExerciseRecognitionLabel.PUSH_UP
        ? 'standard_floor_push_up'
        : 'unknown_movement',
    selectedSide: params.selectedSide ?? null,
    annotatedCameraView: CameraView.SIDE,
    coordinateConvention: {
      origin: 'top_left',
      xDirection: 'right',
      yDirection: 'down',
      normalizedRange: '0_to_1',
      isMirrored: true,
      cameraPosition: 'front',
    },
    targetSampleRateHz: 15,
    maxDurationSec: 30,
    recordedAtIso: '2026-01-01T00:00:00.000Z',
    isSynthetic: true,
    conditionTags: ['synthetic_fixture'],
    notes: 'Synthetic test fixture only — not real participant data.',
    frames,
    qualityReport,
  };
}

export function createSyntheticDatasetFixtures(): Record<string, DatasetSequence> {
  return {
    squat: buildSyntheticSequence({
      recordingId: 'synth_rec_squat_1',
      participantId: 'SYNTH_P01',
      sessionId: 'SYNTH_S01',
      label: ExerciseRecognitionLabel.SQUAT,
    }),
    bicepCurl: buildSyntheticSequence({
      recordingId: 'synth_rec_curl_1',
      participantId: 'SYNTH_P02',
      sessionId: 'SYNTH_S02',
      label: ExerciseRecognitionLabel.BICEP_CURL,
      selectedSide: AnatomicalSide.LEFT,
    }),
    pushUp: buildSyntheticSequence({
      recordingId: 'synth_rec_pushup_1',
      participantId: 'SYNTH_P03',
      sessionId: 'SYNTH_S03',
      label: ExerciseRecognitionLabel.PUSH_UP,
      selectedSide: AnatomicalSide.RIGHT,
    }),
    unknown: buildSyntheticSequence({
      recordingId: 'synth_rec_unknown_1',
      participantId: 'SYNTH_P04',
      sessionId: 'SYNTH_S04',
      label: ExerciseRecognitionLabel.UNKNOWN,
      unknownSubtype: UnknownMovementSubtype.STANDING,
    }),
    missingLandmarks: buildSyntheticSequence({
      recordingId: 'synth_rec_missing_1',
      participantId: 'SYNTH_P05',
      sessionId: 'SYNTH_S05',
      label: ExerciseRecognitionLabel.SQUAT,
      dropHipsOnOdd: true,
    }),
    trackingLoss: buildSyntheticSequence({
      recordingId: 'synth_rec_loss_1',
      participantId: 'SYNTH_P06',
      sessionId: 'SYNTH_S06',
      label: ExerciseRecognitionLabel.PUSH_UP,
      trackingLossMiddle: true,
    }),
    corruptTimestamps: buildSyntheticSequence({
      recordingId: 'synth_rec_corrupt_1',
      participantId: 'SYNTH_P07',
      sessionId: 'SYNTH_S07',
      label: ExerciseRecognitionLabel.SQUAT,
      corruptTimestamp: true,
    }),
  };
}
