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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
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
  buildDatasetReadinessOverview,
  type DatasetReadinessOverview,
} from '../dataset/datasetCoverage';
import {
  buildSelfContainedDatasetExport,
  type DatasetExportScope,
} from '../dataset/datasetExport';
import { DatasetRepository } from '../dataset/datasetRepository';
import type { DatasetFileShareProvider } from '../dataset/datasetSharing';
import { createExpoDatasetShareProvider } from '../dataset/expoDatasetShareProvider';
import { PoseSequenceRecorder } from '../dataset/poseSequenceRecorder';
import {
  resolveResearchModeStatus,
  type ResearchModeStatus,
} from '../dataset/researchModeConfig';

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
  shareProvider?: DatasetFileShareProvider;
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
  researchMode: ResearchModeStatus;
  consent: DatasetConsentRecord;
  status: DatasetRecordingStatus;
  frameCount: number;
  elapsedMs: number;
  reviewSequence: DatasetSequence | null;
  manifest: DatasetManifest | null;
  overview: DatasetReadinessOverview;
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
  exportDataset: (scope?: DatasetExportScope) => Promise<boolean>;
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
    shareProvider: injectedShareProvider,
  } = params;

  const researchMode = useMemo(() => resolveResearchModeStatus(), []);

  const recorderRef = useRef<PoseSequenceRecorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = new PoseSequenceRecorder();
  }

  const repoRef = useRef<DatasetRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current = injectedRepo ?? new DatasetRepository();
  }

  const shareProviderRef = useRef<DatasetFileShareProvider | null>(null);
  if (shareProviderRef.current === null) {
    shareProviderRef.current =
      injectedShareProvider ?? createExpoDatasetShareProvider();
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
      if (!researchMode.enabled) {
        setLastError(researchMode.reason);
        return false;
      }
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

  const exportDataset = useCallback(
    async (
      scope: DatasetExportScope = { kind: 'full_dataset' },
    ): Promise<boolean> => {
      if (!researchMode.enabled) {
        setLastError(researchMode.reason);
        return false;
      }
      const loaded = await repoRef.current!.loadManifest();
      if (!loaded.ok || loaded.manifest.recordings.length === 0) {
        setLastError('No saved dataset recordings available to export.');
        return false;
      }

      const targetEntries = loaded.manifest.recordings.filter((entry) => {
        if (scope.kind === 'single_recording') {
          return entry.recordingId === scope.recordingId;
        }
        if (scope.kind === 'participant') {
          return entry.participantId === scope.participantId;
        }
        return true;
      });

      if (targetEntries.length === 0) {
        setLastError('No recordings match the selected export scope.');
        return false;
      }

      const sequences: DatasetSequence[] = [];
      for (const entry of targetEntries) {
        const seqRes = await repoRef.current!.loadRecording(entry.recordingId);
        if (seqRes.ok && seqRes.sequence) {
          sequences.push(seqRes.sequence);
        }
      }

      if (sequences.length === 0) {
        setLastError('Matching recording files could not be loaded for export.');
        return false;
      }

      const exportObj = buildSelfContainedDatasetExport(
        loaded.manifest,
        sequences,
        scope,
      );
      const fileSuffix =
        scope.kind === 'single_recording'
          ? scope.recordingId
          : scope.kind === 'participant'
          ? `participant_${scope.participantId}`
          : 'full_dataset';
      const fileName = `fitnessVision_${fileSuffix}.json`;

      const writeRes = await repoRef.current!.writeSelfContainedExportFile(
        JSON.stringify(exportObj, null, 2),
        fileName,
        'exports',
      );
      if (!writeRes.ok) {
        setLastError(writeRes.error ?? 'Failed to write dataset export file.');
        return false;
      }

      if (!writeRes.fileUri) {
        setLastNotice(
          `Prepared ${fileName} in temporary store (durable filesystem required for native file sharing).`,
        );
        return true;
      }

      const shareRes = await shareProviderRef.current!.shareFile(
        writeRes.fileUri,
        {
          mimeType: 'application/json',
          dialogTitle: `Export ${fileName}`,
          UTI: 'public.json',
        },
      );

      if (shareRes.ok) {
        setLastError(null);
        setLastNotice(shareRes.message);
        return true;
      }

      setLastError(shareRes.message);
      return false;
    },
    [researchMode],
  );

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

  const overview = useMemo(
    () => buildDatasetReadinessOverview(manifest, { storageLimit: 50 }),
    [manifest],
  );

  return {
    researchMode,
    consent,
    status,
    frameCount,
    elapsedMs,
    reviewSequence,
    manifest,
    overview,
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
