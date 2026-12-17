/**
 * Versioned Dataset Export Utilities (STEP 6.2.1, Task 10).
 *
 * Produces a portable research export bundle containing:
 * - `manifest.json`
 * - `data_dictionary.json`
 * - `recordings/<recordingId>.json`
 * - Optional flattened CSV for exploratory analysis.
 *
 * Missing coordinates/angles are preserved explicitly as `null` (JSON) or
 * empty cells (CSV), never misleading zero values.
 */

import {
  DATASET_SCHEMA_VERSION,
  VALID_RECOGNITION_LABELS,
  type DatasetManifest,
  type DatasetSequence,
} from '../types/dataset.ts';
import { ORDERED_JOINT_KEYS } from './featurePreprocessing.ts';

export const DATASET_EXPORT_SENSITIVITY_WARNING =
  'Exported pose and motion sequences may still be potentially sensitive personal data even without video or names. Share only according to participant consent.';

export const DATASET_SELF_CONTAINED_FORMAT =
  'fitnessVision.dataset.bundle.v1' as const;

export type DatasetExportScope =
  | { kind: 'full_dataset' }
  | { kind: 'participant'; participantId: string }
  | { kind: 'single_recording'; recordingId: string };

export interface SelfContainedDatasetExport {
  exportFormat: typeof DATASET_SELF_CONTAINED_FORMAT;
  schemaVersion: string;
  exportedAtIso: string;
  scope: DatasetExportScope;
  sensitivityWarning: string;
  manifest: DatasetManifest;
  dataDictionary: Record<string, unknown>;
  recordings: DatasetSequence[];
}

export interface DatasetExportBundle {
  schemaVersion: string;
  manifestJson: string;
  dataDictionaryJson: string;
  recordingFiles: Record<string, string>;
  flattenedCsv: string;
  sensitivityWarning: string;
}

export function buildDatasetDataDictionary(): Record<string, unknown> {
  return {
    schemaVersion: DATASET_SCHEMA_VERSION,
    purpose:
      'Opt-in on-device pose landmark sequence dataset for future temporal exercise classification research.',
    labels: [...VALID_RECOGNITION_LABELS],
    missingValueRepresentation:
      'Explicit JSON null (or empty CSV cell). Missing landmarks or joint angles are NEVER zero-filled.',
    coordinateConvention: {
      origin: 'top_left',
      xDirection: 'right',
      yDirection: 'down',
      normalizedRange: '0_to_1',
      note: 'Each recording carries explicit isMirrored and cameraPosition flags.',
    },
    orderedJointKeys: [...ORDERED_JOINT_KEYS],
    trackingStatuses: ['TRACKING', 'NO_POSE', 'TRACKING_LOST', 'STALE'],
    privacyNotes: [
      'Contains pseudonymous participantId codes only.',
      'Contains zero raw video, images, audio, GPS, or device identifiers.',
      DATASET_EXPORT_SENSITIVITY_WARNING,
    ],
  };
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSequenceAsCSV(sequence: DatasetSequence): string {
  const headers = [
    'schemaVersion',
    'recordingId',
    'participantId',
    'sessionId',
    'label',
    'exerciseVariant',
    'selectedSide',
    'annotatedCameraView',
    'isMirrored',
    'isSynthetic',
    'frameIndex',
    'timestampMs',
    'trackingStatus',
    ...ORDERED_JOINT_KEYS.flatMap((k) => [`${k}_deg`, `${k}_reliable`]),
  ];

  const rows = sequence.frames.map((frame) => {
    const byKey = new Map(frame.jointAngles.map((a) => [a.key, a]));
    const angleCells = ORDERED_JOINT_KEYS.flatMap((k) => {
      const sample = byKey.get(k);
      return [
        sample && sample.smoothedAngleDeg !== null
          ? sample.smoothedAngleDeg.toFixed(2)
          : '',
        sample ? String(sample.isReliable) : 'false',
      ];
    });

    return [
      sequence.schemaVersion,
      sequence.recordingId,
      sequence.participantId,
      sequence.sessionId,
      sequence.label,
      sequence.exerciseVariant,
      sequence.selectedSide ?? '',
      sequence.annotatedCameraView,
      String(sequence.coordinateConvention.isMirrored),
      String(sequence.isSynthetic),
      frame.frameIndex,
      frame.timestampMs,
      frame.trackingStatus,
      ...angleCells,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function buildDatasetExportBundle(
  manifest: DatasetManifest,
  sequences: readonly DatasetSequence[],
): DatasetExportBundle {
  const recordingFiles: Record<string, string> = {};
  const csvBlocks: string[] = [];

  for (let i = 0; i < sequences.length; i++) {
    const seq = sequences[i];
    recordingFiles[`recordings/${seq.recordingId}.json`] = JSON.stringify(
      seq,
      null,
      2,
    );
    const csv = exportSequenceAsCSV(seq);
    if (i === 0) {
      csvBlocks.push(csv);
    } else {
      const lines = csv.split('\n');
      csvBlocks.push(lines.slice(1).join('\n'));
    }
  }

  return {
    schemaVersion: DATASET_SCHEMA_VERSION,
    manifestJson: JSON.stringify(manifest, null, 2),
    dataDictionaryJson: JSON.stringify(buildDatasetDataDictionary(), null, 2),
    recordingFiles,
    flattenedCsv: csvBlocks.filter((b) => b.length > 0).join('\n'),
    sensitivityWarning: DATASET_EXPORT_SENSITIVITY_WARNING,
  };
}

/**
 * Builds a single self-contained, versioned JSON dataset export file suitable
 * for native file sharing (`expo-sharing`) and direct ingestion by Python
 * `validate_dataset.py` / `dataset_loader.py`.
 */
export function buildSelfContainedDatasetExport(
  manifest: DatasetManifest,
  sequences: readonly DatasetSequence[],
  scope: DatasetExportScope,
  nowIso: string = new Date().toISOString(),
): SelfContainedDatasetExport {
  const filteredSequences = sequences.filter((seq) => {
    if (scope.kind === 'single_recording') {
      return seq.recordingId === scope.recordingId;
    }
    if (scope.kind === 'participant') {
      return seq.participantId === scope.participantId;
    }
    return true;
  });

  const includedIds = new Set(filteredSequences.map((s) => s.recordingId));
  const scopedManifest: DatasetManifest = {
    schemaVersion: manifest.schemaVersion,
    updatedAtIso: nowIso,
    totalRecordings: includedIds.size,
    recordings: manifest.recordings.filter((r) => includedIds.has(r.recordingId)),
  };

  return {
    exportFormat: DATASET_SELF_CONTAINED_FORMAT,
    schemaVersion: DATASET_SCHEMA_VERSION,
    exportedAtIso: nowIso,
    scope,
    sensitivityWarning: DATASET_EXPORT_SENSITIVITY_WARNING,
    manifest: scopedManifest,
    dataDictionary: buildDatasetDataDictionary(),
    recordings: [...filteredSequences],
  };
}
