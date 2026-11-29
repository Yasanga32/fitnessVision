/**
 * Real-World Torso Inclination Validation & Annotation Tool.
 *
 * Provides structured observation recording, comparison against ground-truth
 * reference measurements (manual goniometer or expert video annotations),
 * and statistical validation metrics (MAE, RMSE, View Classification Accuracy,
 * Front Rejection Rate, and Stage-by-Stage Angular Stability).
 */

import type { CameraView, TorsoInclinationResult } from './torsoInclination';
import type { SquatStage } from './squatStage';

export type GroundTruthView = 'SIDE' | 'THREE_QUARTER' | 'FRONT';

export interface TorsoObservation {
  frameId: number | string;
  timestampSec: number;
  cameraPosition: 'front' | 'back';
  stage: SquatStage;
  measuredRawAngle: number | null;
  measuredSmoothedAngle: number | null;
  referenceAngle: number | null; // Ground-truth reference angle in degrees
  inferredView: CameraView;
  actualView: GroundTruthView;
  isReliable: boolean;
  reasons: string[];
  ratio?: number | null;
  notes?: string;
}

export interface StageStabilityMetric {
  sampleCount: number;
  meanAngleDeg: number;
  stdDevDeg: number;
  meanFrameJitterDeg: number; // Mean absolute difference between consecutive frames
}

export interface TorsoValidationSummary {
  totalObservations: number;
  comparedObservationsCount: number;
  maeDeg: number | null; // Mean Absolute Error
  rmseDeg: number | null; // Root Mean Square Error
  maxErrorDeg: number | null; // Maximum single-frame deviation
  viewAccuracyPercent: number; // Viewpoint classification accuracy
  frontRejectionRatePercent: number; // Percentage of FRONT views rejected correctly
  stageMetrics: Partial<Record<SquatStage, StageStabilityMetric>>;
}

/**
 * Create a structured validation observation from a live pipeline measurement.
 */
export function createTorsoObservation(
  frameId: number | string,
  timestampSec: number,
  stage: SquatStage,
  torsoResult: TorsoInclinationResult,
  actualView: GroundTruthView = 'SIDE',
  referenceAngle: number | null = null,
  cameraPosition: 'front' | 'back' = 'front',
  notes?: string
): TorsoObservation {
  return {
    frameId,
    timestampSec,
    cameraPosition,
    stage,
    measuredRawAngle: torsoResult.rawAngle,
    measuredSmoothedAngle: torsoResult.smoothedAngle,
    referenceAngle,
    inferredView: torsoResult.cameraView,
    actualView,
    isReliable: torsoResult.isReliable,
    reasons: [...torsoResult.reasons],
    ratio: torsoResult.ratio ?? null,
    notes,
  };
}

/**
 * Compute statistical validation summary metrics from a sequence of observations.
 */
export function computeValidationSummary(
  observations: TorsoObservation[]
): TorsoValidationSummary {
  if (observations.length === 0) {
    return {
      totalObservations: 0,
      comparedObservationsCount: 0,
      maeDeg: null,
      rmseDeg: null,
      maxErrorDeg: null,
      viewAccuracyPercent: 0,
      frontRejectionRatePercent: 0,
      stageMetrics: {},
    };
  }

  let totalAbsoluteError = 0;
  let totalSquaredError = 0;
  let maxError = 0;
  let comparedCount = 0;

  let correctViewCount = 0;
  let totalFrontCount = 0;
  let correctFrontRejectionCount = 0;

  // Group by squat stage for stability analysis
  const stageGroups: Partial<Record<SquatStage, number[]>> = {};

  for (const obs of observations) {
    // 1. Viewpoint evaluation
    if (obs.inferredView === obs.actualView) {
      correctViewCount++;
    }

    if (obs.actualView === 'FRONT') {
      totalFrontCount++;
      // Front view is correctly handled if it is marked UNRELIABLE
      if (!obs.isReliable) {
        correctFrontRejectionCount++;
      }
    }

    // 2. Numerical accuracy evaluation against reference ground truth
    // Only evaluate accuracy on reliable measurements where reference angle is provided
    const measured = obs.measuredSmoothedAngle ?? obs.measuredRawAngle;
    if (obs.isReliable && measured !== null && obs.referenceAngle !== null) {
      const error = Math.abs(measured - obs.referenceAngle);
      totalAbsoluteError += error;
      totalSquaredError += error * error;
      if (error > maxError) {
        maxError = error;
      }
      comparedCount++;
    }

    // 3. Stage stability aggregation
    if (obs.isReliable && measured !== null) {
      if (!stageGroups[obs.stage]) {
        stageGroups[obs.stage] = [];
      }
      stageGroups[obs.stage]!.push(measured);
    }
  }

  const mae = comparedCount > 0 ? totalAbsoluteError / comparedCount : null;
  const rmse = comparedCount > 0 ? Math.sqrt(totalSquaredError / comparedCount) : null;
  const maxErr = comparedCount > 0 ? maxError : null;
  const viewAccuracy = (correctViewCount / observations.length) * 100.0;
  const frontRejectionRate =
    totalFrontCount > 0 ? (correctFrontRejectionCount / totalFrontCount) * 100.0 : 100.0;

  const stageMetrics: Partial<Record<SquatStage, StageStabilityMetric>> = {};
  for (const [st, angles] of Object.entries(stageGroups) as [SquatStage, number[]][]) {
    if (angles && angles.length > 0) {
      const count = angles.length;
      const mean = angles.reduce((sum, v) => sum + v, 0) / count;
      const variance = angles.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / count;
      const stdDev = Math.sqrt(variance);

      let jitterSum = 0;
      for (let i = 1; i < count; i++) {
        jitterSum += Math.abs(angles[i] - angles[i - 1]);
      }
      const meanJitter = count > 1 ? jitterSum / (count - 1) : 0;

      stageMetrics[st] = {
        sampleCount: count,
        meanAngleDeg: Math.round(mean * 100) / 100,
        stdDevDeg: Math.round(stdDev * 100) / 100,
        meanFrameJitterDeg: Math.round(meanJitter * 100) / 100,
      };
    }
  }

  return {
    totalObservations: observations.length,
    comparedObservationsCount: comparedCount,
    maeDeg: mae !== null ? Math.round(mae * 1000) / 1000 : null,
    rmseDeg: rmse !== null ? Math.round(rmse * 1000) / 1000 : null,
    maxErrorDeg: maxErr !== null ? Math.round(maxErr * 1000) / 1000 : null,
    viewAccuracyPercent: Math.round(viewAccuracy * 10) / 10,
    frontRejectionRatePercent: Math.round(frontRejectionRate * 10) / 10,
    stageMetrics,
  };
}

/**
 * Format a human-readable validation report table for logs or documentation.
 */
export function formatValidationReport(summary: TorsoValidationSummary): string {
  const lines: string[] = [];
  lines.push('================================================================');
  lines.push('TORSO INCLINATION REAL-WORLD VALIDATION SUMMARY');
  lines.push('================================================================');
  lines.push(`Total Frames Evaluated:       ${summary.totalObservations}`);
  lines.push(`Ground-Truth Paired Frames:   ${summary.comparedObservationsCount}`);
  lines.push(`Mean Absolute Error (MAE):    ${summary.maeDeg !== null ? `${summary.maeDeg.toFixed(2)}°` : 'N/A'}`);
  lines.push(`Root Mean Square Error (RMSE): ${summary.rmseDeg !== null ? `${summary.rmseDeg.toFixed(2)}°` : 'N/A'}`);
  lines.push(`Maximum Deviation:            ${summary.maxErrorDeg !== null ? `${summary.maxErrorDeg.toFixed(2)}°` : 'N/A'}`);
  lines.push(`View Classification Accuracy: ${summary.viewAccuracyPercent.toFixed(1)}%`);
  lines.push(`Frontal View Rejection Rate:  ${summary.frontRejectionRatePercent.toFixed(1)}%`);
  lines.push('----------------------------------------------------------------');
  lines.push('Stage-by-Stage Angular Stability:');
  for (const [st, m] of Object.entries(summary.stageMetrics)) {
    if (m) {
      lines.push(
        `  ${st.padEnd(12)} | Samples: ${String(m.sampleCount).padStart(3)} | Mean: ${m.meanAngleDeg.toFixed(1).padStart(5)}° | StdDev: ${m.stdDevDeg.toFixed(2).padStart(4)}° | Jitter: ${m.meanFrameJitterDeg.toFixed(2).padStart(4)}°/frame`
      );
    }
  }
  lines.push('================================================================');
  return lines.join('\n');
}

/**
 * Export observations as a standard comma-separated CSV string.
 */
export function exportObservationsAsCSV(observations: TorsoObservation[]): string {
  const headers = [
    'frame_id',
    'timestamp_sec',
    'camera_position',
    'stage',
    'measured_raw_angle',
    'measured_smoothed_angle',
    'reference_angle',
    'inferred_view',
    'actual_view',
    'is_reliable',
    'ratio',
    'reasons',
    'notes',
  ];

  const escapeCSV = (val: any): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = observations.map((obs) =>
    [
      escapeCSV(obs.frameId),
      escapeCSV(obs.timestampSec.toFixed(3)),
      escapeCSV(obs.cameraPosition),
      escapeCSV(obs.stage),
      escapeCSV(obs.measuredRawAngle !== null ? obs.measuredRawAngle.toFixed(2) : ''),
      escapeCSV(obs.measuredSmoothedAngle !== null ? obs.measuredSmoothedAngle.toFixed(2) : ''),
      escapeCSV(obs.referenceAngle !== null ? obs.referenceAngle.toFixed(2) : ''),
      escapeCSV(obs.inferredView),
      escapeCSV(obs.actualView),
      escapeCSV(obs.isReliable ? 'true' : 'false'),
      escapeCSV(obs.ratio !== null && obs.ratio !== undefined ? obs.ratio.toFixed(3) : ''),
      escapeCSV(obs.reasons.join('; ')),
      escapeCSV(obs.notes ?? ''),
    ].join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Export observations as structured JSON string.
 */
export function exportObservationsAsJSON(
  observations: TorsoObservation[],
  sessionMetadata: {
    sessionName?: string;
    actualView?: GroundTruthView;
    recordedAt?: string;
    notes?: string;
  } = {}
): string {
  const payload = {
    session_name: sessionMetadata.sessionName ?? 'torso_validation_session',
    recorded_at: sessionMetadata.recordedAt ?? new Date().toISOString(),
    actual_view: sessionMetadata.actualView ?? 'SIDE',
    notes: sessionMetadata.notes ?? 'fitnessVision mobile observation telemetry',
    total_frames: observations.length,
    observations,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Opt-in observation recorder for physical-device validation sessions.
 * Records telemetry (angles, viewpoint, stages) WITHOUT saving raw video frames.
 */
export class TorsoObservationRecorder {
  private _isRecording: boolean = false;
  private _observations: TorsoObservation[] = [];
  private _sessionName: string = '';
  private _actualView: GroundTruthView = 'SIDE';
  private _startTimeSec: number = 0;
  private _frameCount: number = 0;

  public startRecording(sessionName: string = 'session', actualView: GroundTruthView = 'SIDE'): void {
    this._isRecording = true;
    this._observations = [];
    this._sessionName = sessionName;
    this._actualView = actualView;
    this._startTimeSec = performance.now() / 1000.0;
    this._frameCount = 0;
  }

  public recordFrame(
    stage: SquatStage,
    torsoResult: TorsoInclinationResult,
    cameraPosition: 'front' | 'back' = 'front',
    referenceAngle: number | null = null,
    notes?: string
  ): TorsoObservation | null {
    if (!this._isRecording) return null;
    this._frameCount++;
    const nowSec = performance.now() / 1000.0;
    const elapsedSec = nowSec - this._startTimeSec;

    const obs = createTorsoObservation(
      this._frameCount,
      elapsedSec,
      stage,
      torsoResult,
      this._actualView,
      referenceAngle,
      cameraPosition,
      notes
    );
    this._observations.push(obs);
    return obs;
  }

  public stopRecording(): TorsoObservation[] {
    this._isRecording = false;
    return [...this._observations];
  }

  public isRecording(): boolean {
    return this._isRecording;
  }

  public getObservations(): TorsoObservation[] {
    return [...this._observations];
  }

  public getObservationCount(): number {
    return this._observations.length;
  }

  public clear(): void {
    this._observations = [];
    this._frameCount = 0;
  }

  public exportAsJSON(): string {
    return exportObservationsAsJSON(this._observations, {
      sessionName: this._sessionName,
      actualView: this._actualView,
    });
  }

  public exportAsCSV(): string {
    return exportObservationsAsCSV(this._observations);
  }
}
