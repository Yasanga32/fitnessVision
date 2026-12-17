import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AnatomicalSide } from '../types/exercise';
import { CameraView } from '../utils/torsoInclination';
import {
  DatasetRecordingStatus,
  ExerciseRecognitionLabel,
  VALID_RECOGNITION_LABELS,
  type DatasetConsentRecord,
  type DatasetManifest,
  type DatasetSequence,
} from '../types/dataset';
import type { DatasetReadinessOverview } from '../dataset/datasetCoverage';
import {
  DATASET_EXPORT_SENSITIVITY_WARNING,
  type DatasetExportScope,
} from '../dataset/datasetExport';
import type { StartCollectionInput } from '../hooks/useDatasetCollector';

interface DatasetCollectionModalProps {
  visible: boolean;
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
  onSetConsent: (consented: boolean, isAdultConfirmed: boolean) => void;
  onStartRecording: (input: StartCollectionInput) => boolean;
  onStopRecording: () => void;
  onCancelRecording: () => void;
  onSaveReview: () => void;
  onExportDataset: (scope?: DatasetExportScope) => void;
  onDeleteRecording: (recordingId: string) => void;
  onDeleteParticipant: (participantId: string) => void;
  onDeleteAll: () => void;
  onClose: () => void;
}

const CAMERA_VIEWS: readonly CameraView[] = [
  CameraView.SIDE,
  CameraView.THREE_QUARTER,
  CameraView.FRONT,
];

/**
 * Opt-in Research Mode Dataset Collection Panel (STEP 6.2.1, Tasks 7 & 8).
 * Strictly separated from ordinary workouts; requires explicit adult consent
 * and manual operator labeling before recording.
 */
export const DatasetCollectionModal: React.FC<DatasetCollectionModalProps> = ({
  visible,
  consent,
  status,
  frameCount,
  elapsedMs,
  reviewSequence,
  manifest,
  overview,
  storageInfo,
  lastError,
  lastNotice,
  onSetConsent,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  onSaveReview,
  onExportDataset,
  onDeleteRecording,
  onDeleteParticipant,
  onDeleteAll,
  onClose,
}) => {
  const [participantId, setParticipantId] = useState<string>('P001');
  const [sessionId, setSessionId] = useState<string>('S001');
  const [selectedLabel, setSelectedLabel] =
    useState<ExerciseRecognitionLabel | null>(null);
  const [selectedSide, setSelectedSide] = useState<AnatomicalSide | null>(
    AnatomicalSide.LEFT,
  );
  const [annotatedView, setAnnotatedView] = useState<CameraView>(CameraView.SIDE);
  const [maxDurationSec, setMaxDurationSec] = useState<number>(20);
  const [pendingExportScope, setPendingExportScope] =
    useState<DatasetExportScope | null>(null);

  const isRecording = status === DatasetRecordingStatus.RECORDING;
  const canStart =
    consent.consented &&
    consent.isAdultConfirmed &&
    selectedLabel !== null &&
    participantId.trim().length > 0 &&
    sessionId.trim().length > 0 &&
    !isRecording;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Research Dataset Collector</Text>
              <Text style={styles.subtitle}>
                Opt-in · Landmarks & angles only (no video/audio/GPS)
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close dataset collector"
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {lastError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>⚠️ {lastError}</Text>
            </View>
          ) : null}
          {lastNotice ? (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{lastNotice}</Text>
            </View>
          ) : null}

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {/* Consent & Privacy Disclosure */}
            <View style={styles.consentCard}>
              <Text style={styles.sectionLabel}>Consent & Privacy (Required)</Text>
              <Text style={styles.consentBody}>
                Collects pseudonymous MediaPipe 2D/3D pose landmarks and joint angles for
                future exercise-recognition research. No raw video, photos, audio, GPS, or
                device IDs are collected. Storage: {storageInfo.fileStoreBackend}{' '}
                ({storageInfo.isDurableFileStore ? 'durable device storage' : 'temporary memory only'}).
                Data is never uploaded automatically. Pseudonymous pose data is not
                completely anonymous and may remain sensitive when exported.
              </Text>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Participant is an adult (18+)
                </Text>
                <Switch
                  value={consent.isAdultConfirmed}
                  onValueChange={(v) => onSetConsent(consent.consented, v)}
                  trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                  thumbColor={consent.isAdultConfirmed ? '#00E5FF' : '#9E9E9E'}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Explicit opt-in consent granted
                </Text>
                <Switch
                  value={consent.consented}
                  onValueChange={(v) => onSetConsent(v, consent.isAdultConfirmed)}
                  trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                  thumbColor={consent.consented ? '#00E5FF' : '#9E9E9E'}
                />
              </View>
            </View>

            {/* Pseudonymous Codes */}
            <View style={styles.inputRow}>
              <View style={styles.inputCol}>
                <Text style={styles.sectionLabel}>Participant Code</Text>
                <TextInput
                  style={styles.input}
                  value={participantId}
                  onChangeText={setParticipantId}
                  editable={!isRecording}
                  placeholder="P001"
                  placeholderTextColor="#757575"
                />
              </View>
              <View style={styles.inputCol}>
                <Text style={styles.sectionLabel}>Session Code</Text>
                <TextInput
                  style={styles.input}
                  value={sessionId}
                  onChangeText={setSessionId}
                  editable={!isRecording}
                  placeholder="S001"
                  placeholderTextColor="#757575"
                />
              </View>
            </View>

            {/* Explicit Operator Ground-Truth Label */}
            <Text style={styles.sectionLabel}>
              Operator Ground-Truth Label (Manual Selection)
            </Text>
            <View style={styles.chipRow}>
              {VALID_RECOGNITION_LABELS.map((lbl) => {
                const active = selectedLabel === lbl;
                return (
                  <TouchableOpacity
                    key={lbl}
                    style={[styles.chip, active && styles.chipActive]}
                    disabled={isRecording}
                    onPress={() => setSelectedLabel(lbl)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Anatomical Side & Camera View */}
            {selectedLabel === ExerciseRecognitionLabel.BICEP_CURL ||
            selectedLabel === ExerciseRecognitionLabel.PUSH_UP ? (
              <>
                <Text style={styles.sectionLabel}>Anatomical Side</Text>
                <View style={styles.chipRow}>
                  {[AnatomicalSide.LEFT, AnatomicalSide.RIGHT].map((side) => {
                    const active = selectedSide === side;
                    return (
                      <TouchableOpacity
                        key={side}
                        style={[styles.chip, active && styles.chipActive]}
                        disabled={isRecording}
                        onPress={() => setSelectedSide(side)}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                        >
                          {side}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}

            <Text style={styles.sectionLabel}>Annotated Camera View & Max Duration</Text>
            <View style={styles.chipRow}>
              {CAMERA_VIEWS.map((view) => {
                const active = annotatedView === view;
                return (
                  <TouchableOpacity
                    key={view}
                    style={[styles.chip, active && styles.chipActive]}
                    disabled={isRecording}
                    onPress={() => setAnnotatedView(view)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {view}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={styles.chip}
                disabled={isRecording}
                onPress={() =>
                  setMaxDurationSec((prev) => (prev >= 30 ? 10 : prev + 5))
                }
              >
                <Text style={styles.chipText}>Max: {maxDurationSec}s</Text>
              </TouchableOpacity>
            </View>

            {/* Recording Status & Controls */}
            <View style={styles.statusCard}>
              <Text style={styles.statusLine}>
                Status: {status} · Frames: {frameCount} ·{' '}
                {(elapsedMs / 1000).toFixed(1)}s
              </Text>
              <View style={styles.buttonRow}>
                {!isRecording ? (
                  <TouchableOpacity
                    style={[
                      styles.primaryBtn,
                      !canStart && styles.btnDisabled,
                    ]}
                    disabled={!canStart}
                    onPress={() => {
                      if (!selectedLabel) return;
                      onStartRecording({
                        participantId,
                        sessionId,
                        label: selectedLabel,
                        selectedSide:
                          selectedLabel === ExerciseRecognitionLabel.BICEP_CURL ||
                          selectedLabel === ExerciseRecognitionLabel.PUSH_UP
                            ? selectedSide
                            : null,
                        annotatedCameraView: annotatedView,
                        maxDurationSec,
                      });
                    }}
                  >
                    <Text style={styles.primaryBtnText}>Start Recording</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={onStopRecording}
                    >
                      <Text style={styles.primaryBtnText}>Stop & Review</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dangerBtn}
                      onPress={onCancelRecording}
                    >
                      <Text style={styles.dangerBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>

            {/* Quality Review Card */}
            {reviewSequence ? (
              <View style={styles.reviewCard}>
                <Text style={styles.sectionLabel}>Recording Quality Review</Text>
                <Text style={styles.reviewLine}>
                  ID: {reviewSequence.recordingId} · Label: {reviewSequence.label}
                </Text>
                <Text style={styles.reviewLine}>
                  Frames: {reviewSequence.qualityReport.totalFrames} · Rate:{' '}
                  {reviewSequence.qualityReport.effectiveSampleRateHz} Hz · Pose
                  Coverage:{' '}
                  {Math.round(
                    reviewSequence.qualityReport.poseDetectionCoverage * 100,
                  )}
                  %
                </Text>
                <Text style={styles.reviewLine}>
                  Status:{' '}
                  {reviewSequence.qualityReport.isCorrupted
                    ? 'CORRUPTED'
                    : reviewSequence.qualityReport.isUsableForResearch
                    ? 'USABLE FOR RESEARCH'
                    : 'TOO SHORT'}
                </Text>
                {reviewSequence.qualityReport.warnings.map((w, i) => (
                  <Text key={i} style={styles.warningLine}>
                    • {w}
                  </Text>
                ))}
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={onSaveReview}
                >
                  <Text style={styles.primaryBtnText}>Save Recording</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Collection Readiness & Coverage Overview (Tasks 5 & 6) */}
            <View style={styles.savedCard}>
              <Text style={styles.sectionLabel}>
                Collection Readiness Overview (Storage: {overview.storageUsed}/{overview.storageLimit})
              </Text>
              <Text style={styles.reviewLine}>
                Real: {overview.realRecordingsCount} ({overview.uniqueRealParticipants} participants,{' '}
                {overview.uniqueRealSessions} sessions,{' '}
                {(overview.totalRealDurationMs / 1000).toFixed(1)}s) · Usable:{' '}
                {overview.usableRealRecordings} · Corrupt: {overview.corruptedRecordings}
              </Text>
              {overview.syntheticRecordingsCount > 0 ? (
                <Text style={styles.warningLine}>
                  Synthetic Fixtures (Excluded from Real Training):{' '}
                  {overview.syntheticRecordingsCount}
                </Text>
              ) : null}
              <Text style={styles.reviewLine}>
                Real Labels: Squat {overview.labelCountsReal.squat} · Curl{' '}
                {overview.labelCountsReal.bicep_curl} (L:{overview.sideCoverageReal.bicepCurlLeft}/R:
                {overview.sideCoverageReal.bicepCurlRight}) · Push-Up{' '}
                {overview.labelCountsReal.push_up} (L:{overview.sideCoverageReal.pushUpLeft}/R:
                {overview.sideCoverageReal.pushUpRight}) · Unknown{' '}
                {overview.labelCountsReal.unknown}
              </Text>
              <Text style={styles.consentBody}>{overview.splitReadinessNote}</Text>
              {overview.missingCategories.length > 0 ? (
                <Text style={styles.warningLine}>
                  Missing: {overview.missingCategories.slice(0, 6).join(', ')}
                </Text>
              ) : null}
            </View>

            {/* Saved Recordings & Scoped Export Confirmation */}
            <View style={styles.savedCard}>
              <View style={styles.savedHeader}>
                <Text style={styles.sectionLabel}>
                  Saved Recordings ({manifest?.totalRecordings ?? 0})
                </Text>
                <View style={styles.savedActions}>
                  <TouchableOpacity
                    style={styles.smallBtn}
                    onPress={() => setPendingExportScope({ kind: 'full_dataset' })}
                  >
                    <Text style={styles.smallBtnText}>Export All</Text>
                  </TouchableOpacity>
                  {(manifest?.totalRecordings ?? 0) > 0 && participantId.trim().length > 0 ? (
                    <TouchableOpacity
                      style={styles.smallBtn}
                      onPress={() =>
                        setPendingExportScope({
                          kind: 'participant',
                          participantId: participantId.trim(),
                        })
                      }
                    >
                      <Text style={styles.smallBtnText}>
                        Exp {participantId.trim()}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {(manifest?.totalRecordings ?? 0) > 0 && participantId.trim().length > 0 ? (
                    <TouchableOpacity
                      style={styles.smallDangerBtn}
                      onPress={() => onDeleteParticipant(participantId.trim())}
                    >
                      <Text style={styles.smallDangerText}>
                        Del {participantId.trim()}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {(manifest?.totalRecordings ?? 0) > 0 ? (
                    <TouchableOpacity
                      style={styles.smallDangerBtn}
                      onPress={onDeleteAll}
                    >
                      <Text style={styles.smallDangerText}>Delete All</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              {pendingExportScope ? (
                <View style={styles.reviewCard}>
                  <Text style={styles.warningLine}>
                    ⚠️ {DATASET_EXPORT_SENSITIVITY_WARNING}
                  </Text>
                  <View style={styles.buttonRow}>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={() => {
                        onExportDataset(pendingExportScope);
                        setPendingExportScope(null);
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Confirm Export</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dangerBtn}
                      onPress={() => setPendingExportScope(null)}
                    >
                      <Text style={styles.dangerBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}

              {(manifest?.recordings ?? []).slice(0, 6).map((entry) => (
                <View key={entry.recordingId} style={styles.savedRow}>
                  <Text style={styles.savedRowText} numberOfLines={1}>
                    {entry.isSynthetic ? '[SYNTH] ' : ''}
                    {entry.participantId} · {entry.label} · {entry.frameCount}f
                  </Text>
                  <View style={styles.savedActions}>
                    <TouchableOpacity
                      onPress={() =>
                        setPendingExportScope({
                          kind: 'single_recording',
                          recordingId: entry.recordingId,
                        })
                      }
                    >
                      <Text style={styles.smallBtnText}>Exp</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => onDeleteRecording(entry.recordingId)}
                    >
                      <Text style={styles.smallDangerText}>Del</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.82)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    maxHeight: '90%',
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 10.5,
    color: '#9E9E9E',
    marginTop: 2,
  },
  closeBtn: {
    padding: 8,
  },
  closeBtnText: {
    fontSize: 16,
    color: '#BDBDBD',
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: 'rgba(255, 82, 82, 0.16)',
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
  },
  errorText: {
    color: '#FF8A80',
    fontSize: 11,
  },
  noticeBox: {
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
  },
  noticeText: {
    color: '#00E5FF',
    fontSize: 11,
  },
  scroll: {
    maxHeight: 500,
  },
  scrollContent: {
    gap: 10,
    paddingBottom: 14,
  },
  consentCard: {
    backgroundColor: '#202020',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  consentBody: {
    fontSize: 10.5,
    color: '#BDBDBD',
    lineHeight: 15,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  switchLabel: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#B0BEC5',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  inputCol: {
    flex: 1,
    gap: 4,
  },
  input: {
    backgroundColor: '#222222',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    color: '#FFFFFF',
    fontSize: 13,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#242424',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  chipActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.18)',
    borderColor: '#00E5FF',
  },
  chipText: {
    fontSize: 11.5,
    color: '#BDBDBD',
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  statusCard: {
    backgroundColor: '#202020',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  statusLine: {
    fontSize: 12,
    color: '#00E5FF',
    fontWeight: '700',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: '#00E5FF',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.4,
  },
  primaryBtnText: {
    color: '#0D0D0D',
    fontSize: 12.5,
    fontWeight: '700',
  },
  dangerBtn: {
    flex: 1,
    backgroundColor: 'rgba(255, 82, 82, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.5)',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  dangerBtnText: {
    color: '#FF8A80',
    fontSize: 12.5,
    fontWeight: '700',
  },
  reviewCard: {
    backgroundColor: '#1E2428',
    borderRadius: 10,
    padding: 10,
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.35)',
  },
  reviewLine: {
    fontSize: 11.5,
    color: '#E0E0E0',
  },
  warningLine: {
    fontSize: 10.5,
    color: '#FFB74D',
  },
  savedCard: {
    backgroundColor: '#202020',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  savedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  savedActions: {
    flexDirection: 'row',
    gap: 6,
  },
  smallBtn: {
    backgroundColor: 'rgba(0, 229, 255, 0.16)',
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  smallBtnText: {
    color: '#00E5FF',
    fontSize: 11,
    fontWeight: '700',
  },
  smallDangerBtn: {
    backgroundColor: 'rgba(255, 82, 82, 0.16)',
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  smallDangerText: {
    color: '#FF8A80',
    fontSize: 11,
    fontWeight: '700',
  },
  savedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  savedRowText: {
    fontSize: 11,
    color: '#BDBDBD',
    flex: 1,
    marginRight: 8,
  },
});
