/**
 * React hook for opt-in Research Dataset Collection (STEP 6.2.1, Tasks 7, 8 & 14).
 *
 * - Strictly opt-in and disabled by default.
 * - Consumes existing shared pose landmarks and joint angles without running
 *   duplicate MediaPipe inference or per-frame React state churn.
 * - Prevents simultaneous managed workouts and dataset recording.
 * - Invalidates active recording on camera switch and cancels on app backgrounding
 *   or consent withdrawal.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Share } from 'react-native';
import type { AppStateStatus } from 'react-native';

import type { AnatomicalSide } from '../types/exercise';
import type { Dims, Landmark } from '../types/pose';
import type { JointAngleMeasurement } from '../utils/angles';
import type { CameraView } from '../utils/torsoInclination';
import {
  DatasetRecordingStatus,
  type DatasetConsentRecord,
  type DatasetManifest,
  type DatasetSequence,
  type ExerciseRecognitionLabel,
  type UnknownMovementSubtype,
} from '../types/dataset';
import {
  DATASET_EXPORT_SENSITIVITY_WARNING,
  buildDatasetExportBundle,
} from '../dataset/datasetExport';
import { DatasetRepository } from '../dataset/datasetRepository';
import { PoseSequenceRecorder } from '../dataset/poseSequenceRecorder';

export interface UseDatasetCollectorParams {
  landmarks: Landmark[] | null;
  frameDimensions: Dims | null;
  measurements: JointAngleMeasurement[];
  isPersonDetected: boolean;
  isStale: boolean;
  cameraPosition: 'front' | 'back';
  isWorkoutActive: boolean;
  diagnosticTrackerStage?: string | null;
  repository?: DatasetRepository;
}

export interface StartCollectionInput {
  participantId: string;
  sessionId: string;
  label: ExerciseRecognitionLabel;
  unknownSubtype?: UnknownMovementSubtype | null;
  selectedSide?: AnatomicalSide | null;
  annotatedCameraView: CameraView;
  maxDurationSec?: number;
  conditionTags?: string[];
  notes?: string;
}

export interface UseDatasetCollectorResult {
  consent: DatasetConsentRecord;
  status: DatasetRecordingStatus;
  frameCount: number;
  elapsedMs: number;
  reviewSequence: DatasetSequence | null;
  manifest: DatasetManifest | null;
  storageInfo: {
    fileStoreBackend: string;
    isDurableFileStore: boolean;
    manifestBackend: string;
  };
  lastError: string | null;
  lastNotice: string | null;
  setConsent: (consented: boolean, isAdultConfirmed: boolean) => void;
  startRecording: (input: StartCollectionInput) => boolean;
  stopRecording: () => void;
  cancelRecording: () => void;
  saveReviewRecording: () => Promise<boolean>;
  exportDataset: () => Promise<boolean>;
  deleteRecording: (recordingId: string) => Promise<void>;
  deleteParticipantRecordings: (participantId: string) => Promise<void>;
  deleteAllRecordings: () => Promise<void>;
  resetRecorder: () => void;
}

export function useDatasetCollector(
  params: UseDatasetCollectorParams,
): UseDatasetCollectorResult {
  const {
    landmarks,
    frameDimensions,
    measurements,
    isPersonDetected,
    isStale,
    cameraPosition,
    isWorkoutActive,
    diagnosticTrackerStage,
    repository: injectedRepo,
  } = params;

  const recorderRef = useRef<PoseSequenceRecorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = new PoseSequenceRecorder();
  }

  const repoRef = useRef<DatasetRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current = injectedRepo ?? new DatasetRepository();
  }

  const [consent, setConsentState] = useState<DatasetConsentRecord>({
    consented: false,
    isAdultConfirmed: false,
    consentedAtIso: null,
    consentVersion: '1.0',
  });
  const [status, setStatus] = useState<DatasetRecordingStatus>(
    DatasetRecordingStatus.IDLE,
  );
  const [frameCount, setFrameCount] = useState<number>(0);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [reviewSequence, setReviewSequence] = useState<DatasetSequence | null>(
    null,
  );
  const [manifest, setManifest] = useState<DatasetManifest | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastNotice, setLastNotice] = useState<string | null>(null);

  const lastHudUpdateMsRef = useRef<number>(0);

  const refreshManifest = useCallback(async () => {
    const res = await repoRef.current!.loadManifest();
    if (res.ok) {
      setManifest(res.manifest);
    } else {
      setManifest(res.manifest);
      setLastError(res.error ?? 'Failed to load dataset manifest.');
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      const reconciled = await repoRef.current!.reconcileStartupManifest();
      if (!mounted) return;
      setManifest(reconciled.manifest);
      if (!reconciled.ok && reconciled.error) {
        setLastError(reconciled.error);
      } else if (reconciled.orphanedRecordingIds.length > 0) {
        setLastNotice(
          `Reconciled ${reconciled.orphanedRecordingIds.length} orphaned manifest entry(s) whose recording files were missing.`,
        );
      }
    };
    void hydrate();
    return () => {
      mounted = false;
    };
  }, []);

  // Append frames only while RECORDING; throttle HUD state updates to ~4 Hz
  useEffect(() => {
    if (status !== DatasetRecordingStatus.RECORDING) {
      return;
    }
    const nowMs = performance.now();
    const res = recorderRef.current!.appendFrame({
      timestampMs: nowMs,
      landmarks,
      frameDimensions,
      jointAngles: measurements,
      isPersonDetected,
      isStale,
      diagnosticTrackerStage,
    });

    if (res.autoStopped) {
      setStatus(res.status);
      setFrameCount(recorderRef.current!.getFrameCount());
      setElapsedMs(recorderRef.current!.getElapsedDurationMs());
      setReviewSequence(res.sequence ?? null);
      setLastNotice('Maximum recording duration reached. Ready for review.');
      return;
    }

    if (nowMs - lastHudUpdateMsRef.current >= 250) {
      lastHudUpdateMsRef.current = nowMs;
      setFrameCount(recorderRef.current!.getFrameCount());
      setElapsedMs(recorderRef.current!.getElapsedDurationMs());
    }
  }, [
    status,
    landmarks,
    frameDimensions,
    measurements,
    isPersonDetected,
    isStale,
    diagnosticTrackerStage,
  ]);

  // Invalidate active recording if camera position changes mid-sequence
  const prevCamRef = useRef(cameraPosition);
  useEffect(() => {
    if (prevCamRef.current !== cameraPosition) {
      prevCamRef.current = cameraPosition;
      const res = recorderRef.current!.handleCameraChange();
      if (res.status === DatasetRecordingStatus.INVALIDATED) {
        setStatus(res.status);
        setFrameCount(0);
        setElapsedMs(0);
        setReviewSequence(null);
        setLastError(res.reason ?? 'Recording invalidated by camera switch.');
      }
    }
  }, [cameraPosition]);

  // Cancel active recording on app backgrounding
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        const res = recorderRef.current!.handleAppBackground();
        if (res.status === DatasetRecordingStatus.CANCELLED) {
          setStatus(res.status);
          setFrameCount(0);
          setElapsedMs(0);
          setReviewSequence(null);
          setLastNotice('Dataset recording stopped on app background.');
        }
      }
    });
    return () => sub.remove();
  }, []);

  const setConsent = useCallback((consented: boolean, isAdultConfirmed: boolean) => {
    const allowed = consented && isAdultConfirmed;
    setConsentState({
      consented,
      isAdultConfirmed,
      consentedAtIso: allowed ? new Date().toISOString() : null,
      consentVersion: '1.0',
    });
    if (!allowed && recorderRef.current!.getStatus() === DatasetRecordingStatus.RECORDING) {
      recorderRef.current!.cancelRecording('Consent withdrawn.');
      setStatus(DatasetRecordingStatus.CANCELLED);
      setFrameCount(0);
      setElapsedMs(0);
      setReviewSequence(null);
      setLastNotice('Recording stopped because consent was withdrawn.');
    }
  }, []);

  const startRecording = useCallback(
    (input: StartCollectionInput): boolean => {
      if (isWorkoutActive) {
        setLastError(
          'Finish or discard the active managed workout before recording dataset sequences.',
        );
        return false;
      }

      const res = recorderRef.current!.startRecording({
        participantId: input.participantId,
        sessionId: input.sessionId,
        label: input.label,
        unknownSubtype: input.unknownSubtype,
        selectedSide: input.selectedSide,
        annotatedCameraView: input.annotatedCameraView,
        cameraPosition,
        isMirrored: cameraPosition === 'front',
        targetSampleRateHz: 15,
        maxDurationSec: input.maxDurationSec ?? 30,
        conditionTags: input.conditionTags,
        notes: input.notes,
        consent,
      });

      if (!res.ok) {
        setLastError(res.reason ?? 'Unable to start dataset recording.');
        return false;
      }

      lastHudUpdateMsRef.current = 0;
      setLastError(null);
      setLastNotice(null);
      setReviewSequence(null);
      setFrameCount(0);
      setElapsedMs(0);
      setStatus(res.status);
      return true;
    },
    [cameraPosition, consent, isWorkoutActive],
  );

  const stopRecording = useCallback(() => {
    const res = recorderRef.current!.stopRecording();
    if (res.ok) {
      setStatus(res.status);
      setFrameCount(recorderRef.current!.getFrameCount());
      setElapsedMs(recorderRef.current!.getElapsedDurationMs());
      setReviewSequence(res.sequence ?? null);
      setLastError(null);
    }
  }, []);

  const cancelRecording = useCallback(() => {
    recorderRef.current!.cancelRecording();
    setStatus(DatasetRecordingStatus.CANCELLED);
    setFrameCount(0);
    setElapsedMs(0);
    setReviewSequence(null);
    setLastNotice('Recording cancelled.');
  }, []);

  const saveReviewRecording = useCallback(async (): Promise<boolean> => {
    if (!reviewSequence) {
      setLastError('No completed recording available to save.');
      return false;
    }
    const res = await repoRef.current!.saveRecording(reviewSequence);
    if (!res.ok) {
      setLastError(res.error ?? 'Failed to save dataset recording.');
      return false;
    }
    recorderRef.current!.markSaved();
    setStatus(DatasetRecordingStatus.SAVED);
    setLastError(null);
    const info = repoRef.current!.getStorageInfo();
    setLastNotice(
      info.isDurableFileStore
        ? `Saved recording ${reviewSequence.recordingId} to local file storage.`
        : `Saved ${reviewSequence.recordingId} in temporary memory store (install expo-file-system for durable disk storage).`,
    );
    await refreshManifest();
    return true;
  }, [reviewSequence, refreshManifest]);

  const exportDataset = useCallback(async (): Promise<boolean> => {
    const loaded = await repoRef.current!.loadManifest();
    if (!loaded.ok || loaded.manifest.recordings.length === 0) {
      setLastError('No saved dataset recordings available to export.');
      return false;
    }
    const sequences: DatasetSequence[] = [];
    for (const entry of loaded.manifest.recordings) {
      const seqRes = await repoRef.current!.loadRecording(entry.recordingId);
      if (seqRes.ok && seqRes.sequence) {
        sequences.push(seqRes.sequence);
      }
    }
    const bundle = buildDatasetExportBundle(loaded.manifest, sequences);
    const writeRes = await repoRef.current!.writeExportBundle(bundle, 'exports');
    if (!writeRes.ok) {
      setLastError(writeRes.error ?? 'Failed to write dataset export files.');
      return false;
    }

    const locationNote = writeRes.exportRootUri
      ? `Exported ${writeRes.writtenFiles.length} file(s) to:\n${writeRes.exportRootUri}`
      : `Prepared ${writeRes.writtenFiles.length} file(s) in temporary store.`;

    try {
      await Share.share({
        title: 'fitnessVision Research Dataset Export',
        message: `${DATASET_EXPORT_SENSITIVITY_WARNING}\n\n${locationNote}\n\nFiles:\n${writeRes.writtenFiles.join('\n')}`,
      });
      setLastNotice(
        `Exported ${sequences.length} recording(s) (${writeRes.writtenFiles.length} files).`,
      );
      return true;
    } catch (err) {
      setLastError(
        err instanceof Error ? err.message : 'Unable to share dataset export summary.',
      );
      return false;
    }
  }, []);

  const deleteRecording = useCallback(
    async (recordingId: string) => {
      await repoRef.current!.deleteRecording(recordingId);
      await refreshManifest();
      setLastNotice(`Deleted recording ${recordingId}.`);
    },
    [refreshManifest],
  );

  const deleteParticipantRecordings = useCallback(
    async (participantId: string) => {
      const res = await repoRef.current!.deleteParticipantRecordings(participantId);
      await refreshManifest();
      if (res.ok) {
        setLastNotice(
          `Deleted ${res.deletedCount} recording(s) for participant ${participantId}.`,
        );
      } else {
        setLastError(res.error ?? 'Failed to delete participant recordings.');
      }
    },
    [refreshManifest],
  );

  const deleteAllRecordings = useCallback(async () => {
    await repoRef.current!.deleteAllDatasetRecordings();
    await refreshManifest();
    setLastNotice('All local dataset recordings deleted (workout history untouched).');
  }, [refreshManifest]);

  const resetRecorder = useCallback(() => {
    recorderRef.current!.reset();
    setStatus(DatasetRecordingStatus.IDLE);
    setFrameCount(0);
    setElapsedMs(0);
    setReviewSequence(null);
    setLastError(null);
    setLastNotice(null);
  }, []);

  return {
    consent,
    status,
    frameCount,
    elapsedMs,
    reviewSequence,
    manifest,
    storageInfo: repoRef.current!.getStorageInfo(),
    lastError,
    lastNotice,
    setConsent,
    startRecording,
    stopRecording,
    cancelRecording,
    saveReviewRecording,
    exportDataset,
    deleteRecording,
    deleteParticipantRecordings,
    deleteAllRecordings,
    resetRecorder,
  };
}
