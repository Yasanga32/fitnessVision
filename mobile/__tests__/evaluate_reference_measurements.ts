/**
 * Reference Measurement Evaluation Tool (STEP 5.3).
 *
 * Compares app telemetry observations (exported as CSV or JSON) against
 * manually annotated reference video timestamps or physical inclinometer data.
 *
 * Strictly adheres to Requirement 8:
 * Calculates MAE, RMSE, and error distributions ONLY when actual ground-truth
 * reference measurements are supplied.
 */

import fs from 'fs';
import path from 'path';
import {
  computeValidationSummary,
  formatValidationReport,
} from '../src/utils/torsoValidation.ts';
import type {
  TorsoObservation,
  GroundTruthView,
  TorsoValidationSummary,
} from '../src/utils/torsoValidation.ts';

export interface ReferenceAnnotation {
  timestampSec: number;
  referenceAngle: number;
  actualView?: GroundTruthView;
  notes?: string;
}

/**
 * Parse observations from a JSON string or file path.
 */
export function parseObservationsFromJSON(jsonString: string): TorsoObservation[] {
  const parsed = JSON.parse(jsonString);
  if (Array.isArray(parsed)) {
    return parsed as TorsoObservation[];
  }
  if (parsed.observations && Array.isArray(parsed.observations)) {
    return parsed.observations as TorsoObservation[];
  }
  throw new Error('Invalid observation JSON format: missing array or observations key.');
}

/**
 * Parse observations from a CSV string.
 */
export function parseObservationsFromCSV(csvString: string): TorsoObservation[] {
  const lines = csvString.trim().split(/\r?\n/);
  if (lines.length <= 1) return [];

  const headers = lines[0].split(',').map((h) => h.trim());
  const observations: TorsoObservation[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Simple CSV row parser (handles basic commas)
    const cols = line.split(',');
    if (cols.length < 10) continue;

    const frameId = cols[0];
    const timestampSec = parseFloat(cols[1]);
    const cameraPosition = (cols[2] === 'back' ? 'back' : 'front') as 'front' | 'back';
    const stage = cols[3] as any;
    const rawAngle = cols[4] !== '' && cols[4] !== 'null' ? parseFloat(cols[4]) : null;
    const smoothedAngle = cols[5] !== '' && cols[5] !== 'null' ? parseFloat(cols[5]) : null;
    const referenceAngle = cols[6] !== '' && cols[6] !== 'null' ? parseFloat(cols[6]) : null;
    const inferredView = cols[7] as any;
    const actualView = (cols[8] as any) || 'SIDE';
    const isReliable = cols[9] === 'true';
    const ratio = cols[10] !== '' && cols[10] !== 'null' ? parseFloat(cols[10]) : null;
    const reasons = cols[11] ? cols[11].split(';').map((r) => r.trim()).filter(Boolean) : [];
    const notes = cols[12] || undefined;

    observations.push({
      frameId,
      timestampSec,
      cameraPosition,
      stage,
      measuredRawAngle: rawAngle,
      measuredSmoothedAngle: smoothedAngle,
      referenceAngle,
      inferredView,
      actualView,
      isReliable,
      reasons,
      ratio,
      notes,
    });
  }

  return observations;
}

/**
 * Merge manual external reference annotations into recorded app observations
 * using nearest-timestamp matching (within toleranceSec).
 */
export function pairObservationsWithReference(
  observations: TorsoObservation[],
  referenceAnnotations: ReferenceAnnotation[],
  toleranceSec: number = 0.066 // ~2 frames at 30fps
): TorsoObservation[] {
  return observations.map((obs) => {
    // Find closest reference annotation within toleranceSec
    let closest: ReferenceAnnotation | null = null;
    let minDiff = Infinity;

    for (const ref of referenceAnnotations) {
      const diff = Math.abs(ref.timestampSec - obs.timestampSec);
      if (diff <= toleranceSec && diff < minDiff) {
        minDiff = diff;
        closest = ref;
      }
    }

    if (closest) {
      return {
        ...obs,
        referenceAngle: closest.referenceAngle,
        actualView: closest.actualView ?? obs.actualView,
        notes: closest.notes ?? obs.notes,
      };
    }

    return obs;
  });
}

/**
 * Evaluate observations and print detailed report.
 */
export function evaluateSession(
  observations: TorsoObservation[],
  sessionTitle: string = 'Session Evaluation'
): TorsoValidationSummary {
  console.log(`\n================================================================`);
  console.log(`EVALUATING: ${sessionTitle}`);
  console.log(`================================================================`);

  const summary = computeValidationSummary(observations);

  if (summary.comparedObservationsCount === 0) {
    console.log(`ℹ️ [NOTE]: No ground-truth reference measurements were supplied.`);
    console.log(`  MAE, RMSE, and Max Error cannot be calculated.`);
    console.log(`  Telemetry frames recorded: ${summary.totalObservations}`);
    console.log(`  Viewpoint Distribution:`);
    const viewCounts: Record<string, number> = {};
    for (const o of observations) {
      viewCounts[o.inferredView] = (viewCounts[o.inferredView] || 0) + 1;
    }
    for (const [view, cnt] of Object.entries(viewCounts)) {
      console.log(`    ${view.padEnd(16)}: ${cnt} frames`);
    }
    return summary;
  }

  console.log(formatValidationReport(summary));
  return summary;
}
