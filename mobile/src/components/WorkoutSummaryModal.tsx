import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ExerciseTrackingMode } from '../types/exercise';
import type { WorkoutSummary } from '../types/workout';
import type { WorkoutSaveStatus } from '../hooks/useWorkoutSession';
import {
  formatDurationMs,
  formatWorkoutTimestamp,
} from '../workouts/workoutFormatting';

interface WorkoutSummaryModalProps {
  summary: WorkoutSummary | null;
  saveStatus: WorkoutSaveStatus;
  saveError: string | null;
  isPersistentStorage: boolean;
  onRetrySave?: () => void;
  onDone: () => void;
}

/**
 * Completed workout summary modal.
 * Displays factual duration breakdown, completed sets, and AI-tracked
 * movement cycles without invented calories, form scores, or safety claims.
 */
export const WorkoutSummaryModal: React.FC<WorkoutSummaryModalProps> = ({
  summary,
  saveStatus,
  saveError,
  isPersistentStorage,
  onRetrySave,
  onDone,
}) => {
  if (!summary) {
    return null;
  }

  const isError = saveStatus === 'error';
  const isSaving = saveStatus === 'saving';
  const isSaved = saveStatus === 'saved';

  const statusText = isSaving
    ? 'Saving workout...'
    : isError
    ? `Save failed: ${saveError ?? 'Unknown storage error'}`
    : isSaved
    ? isPersistentStorage
      ? 'Workout saved locally'
      : 'Temporary storage only (not persisted across restarts)'
    : 'Preparing to save workout...';

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onDone}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>
            Workout Summary
            {summary.completionKind === 'PARTIAL' ? ' (Partial)' : ''}
          </Text>
          <Text style={styles.subtitle}>
            {summary.programName ?? summary.name} ·{' '}
            {formatWorkoutTimestamp(summary.finishedAtMs)}
            {(summary.exercisesSkippedCount ?? 0) > 0
              ? ` · ${summary.exercisesSkippedCount} skipped`
              : ''}
          </Text>

          {/* Save Status Banner */}
          <View
            style={[
              styles.saveBanner,
              isError && styles.saveBannerError,
              isSaved && !isPersistentStorage && styles.saveBannerWarning,
            ]}
          >
            <Text
              style={[
                styles.saveBannerText,
                isError && styles.saveBannerTextError,
                isSaved && !isPersistentStorage && styles.saveBannerTextWarning,
              ]}
            >
              {statusText}
            </Text>
            {isError && onRetrySave ? (
              <TouchableOpacity
                style={styles.retryButton}
                onPress={onRetrySave}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Retry saving workout"
              >
                <Text style={styles.retryButtonText}>Retry Save</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Headline Metrics */}
          <View style={styles.kpiRow}>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiValue}>{summary.totalCompletedSets}</Text>
              <Text style={styles.kpiLabel}>Completed Sets</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiValue}>
                {summary.totalHoldDurationSec && summary.totalHoldDurationSec > 0 && summary.totalReps === 0
                  ? `${summary.totalHoldDurationSec.toFixed(1)}s`
                  : summary.totalReps}
              </Text>
              <Text style={styles.kpiLabel}>
                {summary.totalHoldDurationSec && summary.totalHoldDurationSec > 0 && summary.totalReps === 0
                  ? 'Tracked Hold'
                  : 'Tracked Reps'}
              </Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiValue}>
                {formatDurationMs(summary.totalElapsedMs)}
              </Text>
              <Text style={styles.kpiLabel}>Total (ex. pause)</Text>
            </View>
          </View>

          {/* Explicit Duration Breakdown */}
          <View style={styles.durationRow}>
            <Text style={styles.durationItem}>
              Active: {formatDurationMs(summary.activeSetDurationMs)}
            </Text>
            <Text style={styles.durationItem}>
              Rest: {formatDurationMs(summary.restDurationMs)}
            </Text>
            <Text style={styles.durationItem}>
              Paused: {formatDurationMs(summary.pausedDurationMs)}
            </Text>
          </View>

          {/* Per-Exercise Breakdown */}
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {summary.exercises.map((ex) => (
              <View key={ex.instanceId} style={styles.exerciseCard}>
                <View style={styles.exHeader}>
                  <Text style={styles.exTitle}>
                    {ex.displayName}
                    {ex.selectedSide ? ` (${ex.selectedSide})` : ''}
                  </Text>
                  <Text style={styles.exTotals}>
                      {ex.completedSetsCount} sets ·{' '}
                      {ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                        ? `${(ex.totalHoldDurationSec ?? 0).toFixed(1)}s hold`
                        : `${ex.totalReps} reps`}
                      {(ex.manualReps ?? 0) > 0 ? ` (+${ex.manualReps} manual)` : ''}
                      {ex.skipped ? ' · SKIPPED' : ''}
                  </Text>
                </View>
                {ex.sets.length === 0 ? (
                  <Text style={styles.setRowText}>No sets recorded</Text>
                ) : (
                  ex.sets.map((s) => (
                    <Text key={s.id} style={styles.setRowText}>
                      Set {s.setNumber}:{' '}
                      {s.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                        ? `${(s.actualHoldDurationSec ?? 0).toFixed(1)}s/${s.targetHoldDurationSec ?? 0}s hold`
                        : `${s.actualReps}/${s.targetReps} reps`}
                      {s.isManualCompletion
                        ? s.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                          ? ` (+${s.manualHoldDurationSec ?? 0}s manual)`
                          : ` (+${s.manualReps ?? 0} manual)`
                        : ''}
                      {s.selectedSide ? ` · ${s.selectedSide}` : ''} · {s.status}
                    </Text>
                  ))
                )}
                {ex.performanceSummary ? (
                  <Text style={styles.setRowText}>
                    {ex.performanceSummary.holdSummary
                      ? `Observed Hold: longest ${ex.performanceSummary.holdSummary.longestUninterruptedHoldSec.toFixed(1)}s · interruptions ${ex.performanceSummary.holdSummary.trackingInterruptions} · availability ${Math.round(ex.performanceSummary.overallMeasurementAvailabilityRatio * 100)}%`
                      : `Observed: avg ${ex.performanceSummary.averageRepDurationSec !== null ? `${ex.performanceSummary.averageRepDurationSec.toFixed(1)}s/rep` : '--'} · ROM ${ex.performanceSummary.averageObservedRangeOfMotion !== null ? `${ex.performanceSummary.averageObservedRangeOfMotion}${ex.performanceSummary.rangeUnit === 'deg' ? '°' : ''}` : '--'} · availability ${Math.round(ex.performanceSummary.overallMeasurementAvailabilityRatio * 100)}%`}
                  </Text>
                ) : null}
              </View>
            ))}
          </ScrollView>

          <Text style={styles.disclaimer}>{summary.repCountDisclaimer}</Text>

          <TouchableOpacity
            style={styles.doneButton}
            onPress={onDone}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Close workout summary"
          >
            <Text style={styles.doneButtonText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.82)',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    backgroundColor: '#161616',
    borderRadius: 18,
    padding: 16,
    maxHeight: '86%',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.35)',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 12,
    color: '#B0BEC5',
    marginTop: 2,
    marginBottom: 10,
  },
  saveBanner: {
    backgroundColor: 'rgba(0, 229, 255, 0.1)',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
  },
  saveBannerError: {
    backgroundColor: 'rgba(255, 82, 82, 0.14)',
    borderColor: 'rgba(255, 82, 82, 0.5)',
  },
  saveBannerWarning: {
    backgroundColor: 'rgba(255, 167, 38, 0.14)',
    borderColor: 'rgba(255, 167, 38, 0.45)',
  },
  saveBannerText: {
    fontSize: 11,
    color: '#00E5FF',
    fontWeight: '600',
  },
  saveBannerTextError: {
    color: '#FF8A80',
  },
  saveBannerTextWarning: {
    color: '#FFB74D',
  },
  retryButton: {
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: '#00E5FF',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  retryButtonText: {
    color: '#0D0D0D',
    fontSize: 11,
    fontWeight: '700',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  kpiBox: {
    flex: 1,
    backgroundColor: '#222222',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  kpiLabel: {
    fontSize: 10,
    color: '#9E9E9E',
    marginTop: 2,
    textAlign: 'center',
  },
  durationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#1D1D1D',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  durationItem: {
    fontSize: 11,
    color: '#BDBDBD',
    fontVariant: ['tabular-nums'],
  },
  list: {
    maxHeight: 240,
    marginBottom: 10,
  },
  listContent: {
    gap: 8,
  },
  exerciseCard: {
    backgroundColor: '#202020',
    borderRadius: 10,
    padding: 10,
  },
  exHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  exTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  exTotals: {
    fontSize: 12,
    fontWeight: '600',
    color: '#00E5FF',
  },
  setRowText: {
    fontSize: 11,
    color: '#BDBDBD',
    marginTop: 2,
  },
  disclaimer: {
    fontSize: 10,
    color: '#9E9E9E',
    textAlign: 'center',
    marginBottom: 10,
  },
  doneButton: {
    backgroundColor: '#00E5FF',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  doneButtonText: {
    color: '#0D0D0D',
    fontSize: 15,
    fontWeight: '700',
  },
});
