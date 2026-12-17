/**
 * Dataset Readiness Overview & Collection Coverage Summary (STEP 6.2.3a, Tasks 5 & 6).
 *
 * - Strictly separates real participant recordings from synthetic fixtures.
 * - Tracks label, anatomical side, session, and camera-view coverage.
 * - Flags missing/underrepresented categories without ever claiming that any
 *   recording count guarantees model accuracy.
 */

import { AnatomicalSide } from '../types/exercise.ts';
import { CameraView } from '../utils/torsoInclination.ts';
import {
  ExerciseRecognitionLabel,
  VALID_RECOGNITION_LABELS,
  type DatasetManifest,
  type DatasetManifestEntry,
  type ExerciseRecognitionLabel as LabelType,
} from '../types/dataset.ts';

export interface DatasetReadinessOverview {
  totalRecordings: number;
  realRecordingsCount: number;
  syntheticRecordingsCount: number;
  uniqueRealParticipants: number;
  uniqueSyntheticParticipants: number;
  uniqueRealSessions: number;
  totalRealDurationMs: number;
  usableRealRecordings: number;
  corruptedRecordings: number;
  storageUsed: number;
  storageLimit: number;
  labelCountsReal: Record<LabelType, number>;
  labelCountsSynthetic: Record<LabelType, number>;
  sideCoverageReal: {
    bicepCurlLeft: number;
    bicepCurlRight: number;
    pushUpLeft: number;
    pushUpRight: number;
  };
  cameraViewCountsReal: Record<string, number>;
  missingCategories: string[];
  underrepresentedCategories: string[];
  meetsMinimumSplitParticipants: boolean;
  splitReadinessNote: string;
}

export function buildDatasetReadinessOverview(
  manifest: DatasetManifest | null,
  options: { storageLimit?: number; minPerCategoryHighlight?: number } = {},
): DatasetReadinessOverview {
  const storageLimit = options.storageLimit ?? 50;
  const minHighlight = options.minPerCategoryHighlight ?? 3;
  const entries: readonly DatasetManifestEntry[] = manifest?.recordings ?? [];

  const realEntries = entries.filter((e) => !e.isSynthetic);
  const synthEntries = entries.filter((e) => e.isSynthetic);

  const labelCountsReal: Record<LabelType, number> = {
    squat: 0,
    bicep_curl: 0,
    push_up: 0,
    unknown: 0,
  };
  const labelCountsSynthetic: Record<LabelType, number> = {
    squat: 0,
    bicep_curl: 0,
    push_up: 0,
    unknown: 0,
  };

  const realParticipants = new Set<string>();
  const synthParticipants = new Set<string>();
  const realSessions = new Set<string>();
  const cameraViewCountsReal: Record<string, number> = {
    [CameraView.SIDE]: 0,
    [CameraView.THREE_QUARTER]: 0,
    [CameraView.FRONT]: 0,
  };

  let totalRealDurationMs = 0;
  let usableRealRecordings = 0;
  let corruptedRecordings = 0;

  const sideCoverageReal = {
    bicepCurlLeft: 0,
    bicepCurlRight: 0,
    pushUpLeft: 0,
    pushUpRight: 0,
  };

  for (const e of realEntries) {
    realParticipants.add(e.participantId);
    realSessions.add(e.sessionId);
    totalRealDurationMs += Math.max(0, e.durationMs);
    if (e.isCorrupted) {
      corruptedRecordings += 1;
    } else if (e.isUsableForResearch) {
      usableRealRecordings += 1;
    }
    if (e.label in labelCountsReal) {
      labelCountsReal[e.label] += 1;
    }
    cameraViewCountsReal[e.annotatedCameraView] =
      (cameraViewCountsReal[e.annotatedCameraView] ?? 0) + 1;

    if (e.label === ExerciseRecognitionLabel.BICEP_CURL) {
      if (e.selectedSide === AnatomicalSide.LEFT) sideCoverageReal.bicepCurlLeft += 1;
      if (e.selectedSide === AnatomicalSide.RIGHT) sideCoverageReal.bicepCurlRight += 1;
    } else if (e.label === ExerciseRecognitionLabel.PUSH_UP) {
      if (e.selectedSide === AnatomicalSide.LEFT) sideCoverageReal.pushUpLeft += 1;
      if (e.selectedSide === AnatomicalSide.RIGHT) sideCoverageReal.pushUpRight += 1;
    }
  }

  for (const e of synthEntries) {
    synthParticipants.add(e.participantId);
    if (e.isCorrupted) {
      corruptedRecordings += 1;
    }
    if (e.label in labelCountsSynthetic) {
      labelCountsSynthetic[e.label] += 1;
    }
  }

  const missingCategories: string[] = [];
  const underrepresentedCategories: string[] = [];

  for (const lbl of VALID_RECOGNITION_LABELS) {
    const count = labelCountsReal[lbl];
    if (count === 0) {
      missingCategories.push(`label:${lbl}`);
    } else if (count < minHighlight) {
      underrepresentedCategories.push(`label:${lbl} (${count})`);
    }
  }

  if (sideCoverageReal.bicepCurlLeft === 0) missingCategories.push('bicep_curl:LEFT');
  if (sideCoverageReal.bicepCurlRight === 0) missingCategories.push('bicep_curl:RIGHT');
  if (sideCoverageReal.pushUpLeft === 0) missingCategories.push('push_up:LEFT');
  if (sideCoverageReal.pushUpRight === 0) missingCategories.push('push_up:RIGHT');

  const uniqueRealParticipants = realParticipants.size;
  const meetsMinimumSplitParticipants = uniqueRealParticipants >= 3;
  const splitReadinessNote = meetsMinimumSplitParticipants
    ? `Meets the 3-participant technical split minimum (${uniqueRealParticipants} real participants). Meeting this minimum does not guarantee sufficient data for model accuracy.`
    : `Needs at least 3 real participants for subject-separated train/val/test splits (currently ${uniqueRealParticipants}).`;

  return {
    totalRecordings: entries.length,
    realRecordingsCount: realEntries.length,
    syntheticRecordingsCount: synthEntries.length,
    uniqueRealParticipants,
    uniqueSyntheticParticipants: synthParticipants.size,
    uniqueRealSessions: realSessions.size,
    totalRealDurationMs,
    usableRealRecordings,
    corruptedRecordings,
    storageUsed: entries.length,
    storageLimit,
    labelCountsReal,
    labelCountsSynthetic,
    sideCoverageReal,
    cameraViewCountsReal,
    missingCategories,
    underrepresentedCategories,
    meetsMinimumSplitParticipants,
    splitReadinessNote,
  };
}
