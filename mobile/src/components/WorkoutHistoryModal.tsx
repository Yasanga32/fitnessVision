import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ExerciseTrackingMode } from '../types/exercise';
import type { WorkoutHistoryEntry } from '../types/workout';
import {
  formatDurationMs,
  formatWorkoutTimestamp,
} from '../workouts/workoutFormatting';

interface WorkoutHistoryModalProps {
  visible: boolean;
  entries: readonly WorkoutHistoryEntry[];
  isLoading: boolean;
  error: string | null;
  storageInfo: { backendName: string; isPersistent: boolean };
  onClose: () => void;
  onDeleteEntry: (workoutId: string) => void;
}

/**
 * Local workout history modal displaying completed workouts in
 * reverse-chronological order, expandable per-set details, and two-step
 * delete confirmation.
 */
export const WorkoutHistoryModal: React.FC<WorkoutHistoryModalProps> = ({
  visible,
  entries,
  isLoading,
  error,
  storageInfo,
  onClose,
  onDeleteEntry,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Local Workout History</Text>
              <Text style={styles.subtitle}>
                Storage: {storageInfo.backendName}
                {storageInfo.isPersistent ? ' (persistent)' : ' (session memory)'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close workout history"
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>⚠️ {error}</Text>
            </View>
          ) : null}

          {isLoading ? (
            <Text style={styles.emptyText}>Loading workout history...</Text>
          ) : entries.length === 0 ? (
            <Text style={styles.emptyText}>
              No completed workouts saved yet. Start and finish a workout to see it
              here.
            </Text>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {entries.map((entry) => {
                const { summary } = entry;
                const isExpanded = expandedId === entry.id;
                const isConfirmingDelete = confirmDeleteId === entry.id;

                return (
                  <View key={entry.id} style={styles.entryCard}>
                    <TouchableOpacity
                      onPress={() => {
                        setExpandedId(isExpanded ? null : entry.id);
                        setConfirmDeleteId(null);
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Toggle details for ${summary.name}`}
                    >
                      <View style={styles.entryHeader}>
                        <Text style={styles.entryTitle}>{summary.name}</Text>
                        <Text style={styles.entryDate}>
                          {formatWorkoutTimestamp(summary.finishedAtMs)}
                        </Text>
                      </View>
                      <Text style={styles.entryMeta}>
                        {summary.totalCompletedSets} sets ·{' '}
                        {summary.totalReps > 0 ? `${summary.totalReps} tracked reps` : ''}
                        {summary.totalReps > 0 && (summary.totalHoldDurationSec ?? 0) > 0
                          ? ' · '
                          : ''}
                        {(summary.totalHoldDurationSec ?? 0) > 0
                          ? `${(summary.totalHoldDurationSec ?? 0).toFixed(1)}s hold`
                          : summary.totalReps === 0
                            ? '0 tracked reps'
                            : ''}{' '}
                        · {formatDurationMs(summary.totalElapsedMs)}
                      </Text>
                    </TouchableOpacity>

                    {isExpanded ? (
                      <View style={styles.detailBox}>
                        <Text style={styles.durationLine}>
                          Active {formatDurationMs(summary.activeSetDurationMs)} · Rest{' '}
                          {formatDurationMs(summary.restDurationMs)} · Paused{' '}
                          {formatDurationMs(summary.pausedDurationMs)}
                        </Text>
                        {summary.exercises.map((ex) => (
                          <View key={ex.instanceId} style={styles.exBlock}>
                            <Text style={styles.exName}>
                              {ex.displayName}
                              {ex.selectedSide ? ` (${ex.selectedSide})` : ''}:{' '}
                              {ex.completedSetsCount} sets,{' '}
                              {ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                                ? `${(ex.totalHoldDurationSec ?? 0).toFixed(1)}s hold`
                                : `${ex.totalReps} reps`}
                            </Text>
                            {ex.sets.map((s) => (
                              <Text key={s.id} style={styles.setLine}>
                                · Set {s.setNumber}:{' '}
                                {s.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                                  ? `${(s.actualHoldDurationSec ?? 0).toFixed(1)}s/${s.targetHoldDurationSec ?? 0}s hold`
                                  : `${s.actualReps}/${s.targetReps} reps`}{' '}
                                ({s.status})
                              </Text>
                            ))}
                          </View>
                        ))}
                        <Text style={styles.disclaimer}>
                          {summary.repCountDisclaimer}
                        </Text>

                        {isConfirmingDelete ? (
                          <View style={styles.confirmRow}>
                            <TouchableOpacity
                              style={styles.confirmDeleteBtn}
                              onPress={() => {
                                onDeleteEntry(entry.id);
                                setConfirmDeleteId(null);
                                setExpandedId(null);
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={`Confirm delete ${summary.name}`}
                            >
                              <Text style={styles.confirmDeleteText}>
                                Confirm Delete
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.cancelBtn}
                              onPress={() => setConfirmDeleteId(null)}
                            >
                              <Text style={styles.cancelText}>Cancel</Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <TouchableOpacity
                            style={styles.deleteBtn}
                            onPress={() => setConfirmDeleteId(entry.id)}
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${summary.name}`}
                          >
                            <Text style={styles.deleteText}>Delete Workout</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    maxHeight: '86%',
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 11,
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
    marginBottom: 10,
  },
  errorText: {
    color: '#FF8A80',
    fontSize: 12,
  },
  emptyText: {
    color: '#9E9E9E',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 32,
  },
  list: {
    maxHeight: 420,
  },
  listContent: {
    gap: 10,
    paddingBottom: 12,
  },
  entryCard: {
    backgroundColor: '#202020',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  entryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  entryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  entryDate: {
    fontSize: 11,
    color: '#9E9E9E',
  },
  entryMeta: {
    fontSize: 12,
    color: '#00E5FF',
    marginTop: 4,
    fontWeight: '600',
  },
  detailBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  durationLine: {
    fontSize: 11,
    color: '#BDBDBD',
    marginBottom: 8,
  },
  exBlock: {
    marginBottom: 6,
  },
  exName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E0E0E0',
  },
  setLine: {
    fontSize: 11,
    color: '#9E9E9E',
    marginLeft: 8,
    marginTop: 1,
  },
  disclaimer: {
    fontSize: 10,
    color: '#8E8E8E',
    marginTop: 6,
    marginBottom: 8,
  },
  deleteBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 82, 82, 0.14)',
  },
  deleteText: {
    color: '#FF8A80',
    fontSize: 11,
    fontWeight: '700',
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 8,
  },
  confirmDeleteBtn: {
    backgroundColor: '#FF5252',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  confirmDeleteText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  cancelBtn: {
    backgroundColor: '#2E2E2E',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  cancelText: {
    color: '#E0E0E0',
    fontSize: 11,
    fontWeight: '600',
  },
});
