import React, { useMemo, useState } from 'react';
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
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import {
  FVAchievementBadge,
  FVEmptyState,
  FVLoadingState,
  FVStatusBanner,
} from '../components/ui/DesignSystemPrimitives';
import { ExerciseTrackingMode } from '../types/exercise';
import type { WorkoutHistoryEntry } from '../types/workout';
import type {
  UserTrainingFeedback,
  WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes';
import type { WeeklyCoachingReport } from '../coach/coachTypes';
import {
  AchievementStatus,
  type GamificationSummary,
} from '../gamification/gamificationTypes';
import { AnalyticsDateRangePreset } from '../analytics/analyticsTypes';
import { useProgressAnalytics } from '../hooks/useProgressAnalytics';
import { SimpleBarChart, SimpleLineChart } from '../components/AnalyticsCharts';
import { ActivityCalendarCard } from '../components/ActivityCalendarCard';
import {
  formatDurationMs,
  formatWorkoutTimestamp,
} from '../workouts/workoutFormatting';

interface ProgressScreenProps {
  history: readonly WorkoutHistoryEntry[];
  feedbackHistory?: readonly UserTrainingFeedback[];
  activePlan?: WeeklyTrainingPlan | null;
  weeklyCoachingReport?: WeeklyCoachingReport | null;
  gamification?: GamificationSummary | null;
  targetDaysPerWeek?: number;
  accountId?: string | null;
  isLoading: boolean;
  error: string | null;
  onOpenFullHistory: () => void;
  onAskCoachAboutProgress?: () => void;
}

const RANGE_OPTIONS: readonly { preset: AnalyticsDateRangePreset; label: string }[] = [
  { preset: AnalyticsDateRangePreset.LAST_7_DAYS, label: '7D' },
  { preset: AnalyticsDateRangePreset.LAST_30_DAYS, label: '30D' },
  { preset: AnalyticsDateRangePreset.LAST_90_DAYS, label: '90D' },
  { preset: AnalyticsDateRangePreset.ALL_TIME, label: 'All Time' },
];

/**
 * Advanced Progress Analytics & Performance Insights Screen (STEP 7.5).
 * Purely derived from the active account's local completed workout history,
 * weekly training plan, and optional feedback. Zero fabricated calories or
 * medical/physiological scores.
 */
export const ProgressScreen: React.FC<ProgressScreenProps> = ({
  history,
  feedbackHistory = [],
  activePlan = null,
  weeklyCoachingReport = null,
  gamification = null,
  targetDaysPerWeek = 3,
  accountId = null,
  isLoading,
  error,
  onOpenFullHistory,
  onAskCoachAboutProgress,
}) => {
  const {
    snapshot,
    dateRangePreset,
    setDateRangePreset,
    calendarMonth,
    stepCalendarMonth,
    selectedDayKey,
    setSelectedDayKey,
  } = useProgressAnalytics({
    history,
    feedbackHistory,
    activePlan,
    targetDaysPerWeek,
    accountId,
  });

  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(
    null,
  );

  const activeExerciseTrend = useMemo(() => {
    if (snapshot.exerciseTrends.length === 0) return null;
    return (
      snapshot.exerciseTrends.find((t) => t.exerciseId === selectedExerciseId) ??
      snapshot.exerciseTrends[0]
    );
  }, [snapshot.exerciseTrends, selectedExerciseId]);

  const weeklyFreqChartData = useMemo(
    () =>
      snapshot.consistency.weeklyBuckets.map((b) => ({
        label: b.periodKey,
        value: b.workoutCount,
      })),
    [snapshot.consistency.weeklyBuckets],
  );

  const weeklyDurationChartData = useMemo(
    () =>
      snapshot.consistency.weeklyBuckets.map((b) => ({
        label: b.periodKey,
        value: Math.round(b.totalDurationMs / 60_000),
      })),
    [snapshot.consistency.weeklyBuckets],
  );

  const exerciseLineData = useMemo(() => {
    if (!activeExerciseTrend) return [];
    const isHold =
      activeExerciseTrend.trackingMode === ExerciseTrackingMode.HOLD_DURATION;
    return activeExerciseTrend.trendPoints.map((pt) => ({
      label: pt.dayKey,
      value: isHold ? Math.round(pt.trackedHoldSec) : pt.trackedReps,
    }));
  }, [activeExerciseTrend]);

  const { summary, consistency, planAdherence, trackingQuality } = snapshot;
  const activeRangeLabel =
    RANGE_OPTIONS.find((o) => o.preset === dateRangePreset)?.label ?? '30D';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title} accessibilityRole="header">
        Progress
      </Text>
      <Text style={styles.subtitle}>
        Offline analytics derived from your local completed workouts · Window:{' '}
        {activeRangeLabel}
      </Text>

      {error ? (
        <FVStatusBanner tone="error" title="History Error" message={error} />
      ) : null}

      {/* Date Range Selector */}
      <View style={styles.pillRow}>
        {RANGE_OPTIONS.map((opt) => {
          const active = dateRangePreset === opt.preset;
          return (
            <TouchableOpacity
              key={opt.preset}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => setDateRangePreset(opt.preset)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Filter progress to ${opt.label}`}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Headline KPIs */}
      <View style={styles.grid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{summary.completedWorkouts}</Text>
          <Text style={styles.kpiLabel}>Completed Workouts</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>
            {formatDurationMs(summary.totalTrainingDurationMs)}
          </Text>
          <Text style={styles.kpiLabel}>Training Time</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{summary.totalRepetitions}</Text>
          <Text style={styles.kpiLabel}>AI-Tracked Reps</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>
            {summary.totalTimedHoldSec.toFixed(0)}s
          </Text>
          <Text style={styles.kpiLabel}>Tracked Hold</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{summary.totalCompletedSets}</Text>
          <Text style={styles.kpiLabel}>Completed Sets</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{summary.weeklyTrainingFrequency}/wk</Text>
          <Text style={styles.kpiLabel}>
            Avg Freq · {summary.activeTrainingDays}d active
          </Text>
        </View>
      </View>

      {/* Weekly Coaching Report (STEP 7.6) */}
      {weeklyCoachingReport ? (
        <View style={styles.infoCard}>
          <View style={styles.sectionHeader}>
            <Text style={styles.cardHeading}>
              Weekly Coaching Report ({weeklyCoachingReport.isPartialWeek ? 'In Progress' : 'Completed'})
            </Text>
            {onAskCoachAboutProgress ? (
              <TouchableOpacity onPress={onAskCoachAboutProgress}>
                <Text style={styles.linkText}>Ask Coach →</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <Text style={styles.infoLine}>
            Week of {weeklyCoachingReport.weekStartIso}:{' '}
            {weeklyCoachingReport.completedWorkouts} workout(s) ·{' '}
            {weeklyCoachingReport.totalReps} reps ·{' '}
            {weeklyCoachingReport.totalHoldSec}s hold
          </Text>
          <Text style={styles.infoSub}>{weeklyCoachingReport.adherenceNote}</Text>
          <Text style={styles.metaMuted}>{weeklyCoachingReport.nextWeekFocus}</Text>
        </View>
      ) : null}

      {/* Performance Insights */}
      {snapshot.insights.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Performance Insights</Text>
          {snapshot.insights.map((ins) => (
            <View key={ins.id} style={styles.infoCard}>
              <Text style={styles.infoLine}>{ins.title}</Text>
              <Text style={styles.infoSub}>{ins.detail}</Text>
              <Text style={styles.metaMuted}>{ins.comparablePeriodLabel}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Frequency & Duration Charts */}
      <SimpleBarChart
        title={`Weekly Workout Frequency (${activeRangeLabel})`}
        unit="workouts/wk"
        data={weeklyFreqChartData}
      />
      <SimpleBarChart
        title={`Weekly Training Duration (${activeRangeLabel})`}
        unit="minutes/wk"
        data={weeklyDurationChartData}
      />

      {/* Interactive Monthly Activity Calendar */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Activity Calendar</Text>
        <ActivityCalendarCard
          month={calendarMonth}
          selectedDayKey={selectedDayKey}
          onSelectDay={setSelectedDayKey}
          onPrevMonth={() => stepCalendarMonth(-1)}
          onNextMonth={() => stepCalendarMonth(1)}
        />
      </View>

      {/* Consistency & Weekly Plan Adherence */}
      <View style={styles.infoCard}>
        <Text style={styles.cardHeading}>Consistency & Plan Adherence</Text>
        <Text style={styles.infoLine}>
          Weekly Goal Streak: {consistency.weeklyGoalStreakWeeks} wk(s) · Daily
          Streak: {consistency.dailyStreaks.currentStreakDays}d (Longest:{' '}
          {consistency.dailyStreaks.longestStreakDays}d)
        </Text>
        <Text style={styles.infoSub}>
          This week: {consistency.currentWeekWorkouts}/
          {consistency.targetDaysPerWeek} workout(s) · Planned rest days are not
          penalized.
        </Text>
        {planAdherence.adherencePercent !== null ? (
          <Text style={styles.infoSub}>
            Elapsed Plan Adherence: {planAdherence.adherencePercent}% (
            {planAdherence.completedPlannedSessions}/
            {planAdherence.plannedElapsedSessions} elapsed ·{' '}
            {planAdherence.upcomingSessions} upcoming · {planAdherence.restDays}{' '}
            rest)
          </Text>
        ) : (
          <Text style={styles.metaMuted}>
            {planAdherence.insufficientDataReason ??
              'Insufficient plan history for adherence.'}
          </Text>
        )}
      </View>

      {/* Achievements & Engagement Level Overview (STEP 7.7) */}
      {gamification && gamification.enabled ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            Achievements ({gamification.unlockedCount}/
            {gamification.totalAchievementsCount})
          </Text>
          <View style={styles.infoCard}>
            <Text style={styles.infoLine}>
              Level {gamification.level.level} ({gamification.level.tierName}) ·{' '}
              {gamification.totalXp} XP
            </Text>
            <Text style={styles.infoSub}>
              {gamification.level.xpRequiredForNextLevel} XP to Level{' '}
              {gamification.level.level + 1}
            </Text>
            <Text style={styles.metaMuted}>{gamification.level.disclaimer}</Text>
          </View>
          {gamification.achievements.map((ach) => {
            const isUnlocked = ach.status === AchievementStatus.UNLOCKED;
            return (
              <FVAchievementBadge
                key={ach.definition.id}
                achievementId={ach.definition.id}
                icon={ach.definition.icon}
                name={ach.definition.name}
                description={ach.definition.description}
                unlocked={isUnlocked}
                progressLabel={
                  isUnlocked
                    ? 'UNLOCKED'
                    : `${ach.currentValue}/${ach.targetValue}`
                }
              />
            );
          })}
        </View>
      ) : null}

      {/* Personal Records */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Personal Records</Text>
        {snapshot.personalRecords.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.infoSub}>
              No verified personal records yet. Complete reliably tracked sets to
              establish your personal records.
            </Text>
          </View>
        ) : (
          snapshot.personalRecords.slice(0, 6).map((pr) => (
            <View key={pr.id} style={styles.historyCard}>
              <View style={styles.historyHeader}>
                <Text style={styles.historyTitle}>
                  {pr.displayName} · {pr.recordType.replace(/_/g, ' ')}
                </Text>
                <Text style={styles.prValue}>
                  {pr.value} {pr.unit}
                </Text>
              </View>
              <Text style={styles.historyMeta}>
                Achieved {formatWorkoutTimestamp(pr.achievedAtMs)}
                {pr.previousValue !== null
                  ? ` · Previous: ${pr.previousValue} ${pr.unit}`
                  : ''}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Exercise-Specific Detail Analytics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Exercise Performance Trends</Text>
        {snapshot.exerciseTrends.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.infoSub}>
              Complete workouts with tracked exercises to view per-exercise trends.
            </Text>
          </View>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillRow}
            >
              {snapshot.exerciseTrends.map((t) => {
                const active = activeExerciseTrend?.exerciseId === t.exerciseId;
                return (
                  <TouchableOpacity
                    key={t.exerciseId}
                    style={[styles.pill, active && styles.pillActive]}
                    onPress={() => setSelectedExerciseId(t.exerciseId)}
                  >
                    <Text
                      style={[styles.pillText, active && styles.pillTextActive]}
                    >
                      {t.displayName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {activeExerciseTrend ? (
              <View style={{ gap: Spacing.sm }}>
                <View style={styles.infoCard}>
                  <Text style={styles.infoLine}>
                    {activeExerciseTrend.displayName} ({activeExerciseTrend.totalCompletedSessions}{' '}
                    sessions · {activeExerciseTrend.totalCompletedSets} sets)
                  </Text>
                  {activeExerciseTrend.trackingMode ===
                  ExerciseTrackingMode.HOLD_DURATION ? (
                    <Text style={styles.infoSub}>
                      Best hold: {activeExerciseTrend.bestHoldDurationSec ?? 0}s ·
                      Total hold: {activeExerciseTrend.totalHoldDurationSec}s
                    </Text>
                  ) : (
                    <Text style={styles.infoSub}>
                      Total reps: {activeExerciseTrend.totalRepetitions} · Best set:{' '}
                      {activeExerciseTrend.bestRepsPerSet ?? 0} reps · Avg/set:{' '}
                      {activeExerciseTrend.averageRepsPerSet ?? 0}
                    </Text>
                  )}
                  {activeExerciseTrend.averageMeasurementAvailabilityRatio !==
                  null ? (
                    <Text style={styles.metaMuted}>
                      Avg landmark availability:{' '}
                      {Math.round(
                        activeExerciseTrend.averageMeasurementAvailabilityRatio *
                          100,
                      )}
                      %
                    </Text>
                  ) : null}
                  {activeExerciseTrend.hasIncompleteResistanceData ? (
                    <Text style={styles.metaMuted}>
                      Note: Resistance weight was only entered on some sessions.
                    </Text>
                  ) : null}
                </View>

                <SimpleLineChart
                  title={`${activeExerciseTrend.displayName} Trend`}
                  unit={
                    activeExerciseTrend.trackingMode ===
                    ExerciseTrackingMode.HOLD_DURATION
                      ? 'sec'
                      : 'reps'
                  }
                  data={exerciseLineData}
                />
              </View>
            ) : null}
          </>
        )}
      </View>

      {/* Tracking Quality Disclosure */}
      <View style={styles.infoCard}>
        <Text style={styles.cardHeading}>2D Tracking Quality Note</Text>
        <Text style={styles.metaMuted}>{trackingQuality.limitationNote}</Text>
      </View>

      {/* Recent Workout History */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Workout History</Text>
        <TouchableOpacity onPress={onOpenFullHistory}>
          <Text style={styles.linkText}>Manage History →</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <FVLoadingState message="Loading local workout history..." />
      ) : history.length === 0 ? (
        <FVEmptyState
          title="No completed workouts yet"
          message="Finish a guided or custom workout to track your local history, personal records, and trends."
        />
      ) : (
        history.slice(0, 10).map((entry) => {
          const s = entry.summary;
          const hasManualData =
            (s.totalManualReps ?? 0) > 0 ||
            (s.totalManualHoldDurationSec ?? 0) > 0;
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
                {hasManualData ? ' · Includes manual entries' : ''}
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
  section: {
    gap: Spacing.sm,
  },
  pillRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  pill: {
    minHeight: TouchTarget.minHeight - 6,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.bgCard,
  },
  pillActive: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  pillText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    fontWeight: '600',
  },
  pillTextActive: {
    color: Colors.accentLime,
    fontWeight: '800',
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
    fontSize: 20,
    fontWeight: '800',
  },
  kpiLabel: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
    marginTop: 2,
  },
  cardHeading: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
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
    fontWeight: '700',
  },
  infoSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  metaMuted: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 16,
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
  prValue: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '800',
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
    gap: Spacing.sm,
  },
  historyTitle: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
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
