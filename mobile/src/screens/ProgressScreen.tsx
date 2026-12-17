import React, { useMemo } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  Typography,
} from '../theme/designSystem';
import type { WorkoutHistoryEntry } from '../types/workout';
import { computeOverallWorkoutAnalytics } from '../analysis/workoutHistoryAnalytics';
import {
  formatDurationMs,
  formatWorkoutTimestamp,
} from '../workouts/workoutFormatting';

interface ProgressScreenProps {
  history: readonly WorkoutHistoryEntry[];
  isLoading: boolean;
  error: string | null;
  onOpenFullHistory: () => void;
}

/**
 * Initial commercial Progress screen powered by real persisted WorkoutRepository
 * data and `workoutHistoryAnalytics`. Never displays artificial form or safety scores.
 */
export const ProgressScreen: React.FC<ProgressScreenProps> = ({
  history,
  isLoading,
  error,
  onOpenFullHistory,
}) => {
  const analytics = useMemo(
    () => computeOverallWorkoutAnalytics(history),
    [history],
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Progress</Text>
      <Text style={styles.subtitle}>
        Locally persisted workout totals · Full charts scheduled for STEP 7.6
      </Text>

      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>⚠️ {error}</Text>
        </View>
      ) : null}

      {/* Headline KPIs */}
      <View style={styles.grid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{analytics.totalWorkouts}</Text>
          <Text style={styles.kpiLabel}>Total Workouts</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>
            {formatDurationMs(analytics.totalTrainingDurationMs)}
          </Text>
          <Text style={styles.kpiLabel}>Training Time</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{analytics.totalTrackedReps}</Text>
          <Text style={styles.kpiLabel}>AI-Tracked Reps</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>
            {analytics.totalTrackedHoldSec.toFixed(0)}s
          </Text>
          <Text style={styles.kpiLabel}>Tracked Hold</Text>
        </View>
      </View>

      {/* Streak & manual totals bar */}
      <View style={styles.infoCard}>
        <Text style={styles.infoLine}>
          Current Streak: {analytics.streaks.currentStreakDays} day(s) · Longest:{' '}
          {analytics.streaks.longestStreakDays} day(s)
        </Text>
        {analytics.totalManualReps > 0 || analytics.totalManualHoldSec > 0 ? (
          <Text style={styles.infoSub}>
            Manually recorded (separate): {analytics.totalManualReps} reps ·{' '}
            {analytics.totalManualHoldSec.toFixed(0)}s hold
          </Text>
        ) : null}
      </View>

      {/* Recent Workout History */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Workout History</Text>
        <TouchableOpacity onPress={onOpenFullHistory}>
          <Text style={styles.linkText}>Manage History →</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View style={styles.emptyCard}>
          <Text style={styles.infoSub}>Loading local workout history...</Text>
        </View>
      ) : history.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.infoSub}>
            No completed workouts saved yet. Finish a guided or custom workout to
            track your history here.
          </Text>
        </View>
      ) : (
        history.map((entry) => {
          const s = entry.summary;
          return (
            <View key={entry.id} style={styles.historyCard}>
              <View style={styles.historyHeader}>
                <Text style={styles.historyTitle}>
                  {s.programName ?? s.name}
                </Text>
                <Text style={styles.historyDate}>
                  {formatWorkoutTimestamp(s.finishedAtMs)}
                </Text>
              </View>
              <Text style={styles.historyMeta}>
                {s.totalCompletedSets} sets · {s.totalReps} tracked reps
                {(s.totalHoldDurationSec ?? 0) > 0
                  ? ` · ${(s.totalHoldDurationSec ?? 0).toFixed(0)}s hold`
                  : ''}{' '}
                · {formatDurationMs(s.totalElapsedMs)}
                {s.completionKind === 'PARTIAL' ? ' · Partial' : ''}
              </Text>
            </View>
          );
        })
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  title: {
    fontSize: Typography.h1Size,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  subtitle: {
    fontSize: Typography.captionSize,
    color: Colors.textSecondary,
    marginTop: -6,
  },
  errorCard: {
    backgroundColor: Colors.statusErrorBg,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.statusError,
  },
  errorText: {
    color: Colors.statusError,
    fontSize: Typography.captionSize,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  kpiCard: {
    width: '48%',
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  kpiValue: {
    color: Colors.accentLime,
    fontSize: 22,
    fontWeight: '800',
  },
  kpiLabel: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  infoCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 4,
  },
  infoLine: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '600',
  },
  infoSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '700',
  },
  linkText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.lg,
  },
  historyCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 4,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyTitle: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  historyDate: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
  },
  historyMeta: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
});
