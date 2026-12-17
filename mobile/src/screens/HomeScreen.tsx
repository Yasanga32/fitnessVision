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
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import type { WorkoutProgram } from '../types/program';
import type { UserProfile } from '../types/profile';
import type { WorkoutHistoryEntry, WorkoutSession } from '../types/workout';
import {
  INITIAL_WORKOUT_PROGRAMS,
  programToExerciseConfigurations,
} from '../workouts/workoutPrograms';
import type { CreateWorkoutOptions } from '../workouts/workoutSessionManager';
import { buildPersonalizedWorkoutSuggestions } from '../profile/profilePersonalization';
import {
  aggregateWorkoutHistoryByPeriod,
  computeOverallWorkoutAnalytics,
} from '../analysis/workoutHistoryAnalytics';
import {
  formatDurationMs,
  formatWorkoutTimestamp,
} from '../workouts/workoutFormatting';

interface HomeScreenProps {
  profile?: UserProfile | null;
  history: readonly WorkoutHistoryEntry[];
  pendingRecovery: WorkoutSession | null;
  onQuickStartTrainer: () => void;
  onStartProgram: (options: CreateWorkoutOptions) => void;
  onResumeRecovery: () => void;
  onDiscardRecovery: () => void;
  onOpenWorkoutsTab: () => void;
  onOpenProgressTab: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile = null,
  history,
  pendingRecovery,
  onQuickStartTrainer,
  onStartProgram,
  onResumeRecovery,
  onDiscardRecovery,
  onOpenWorkoutsTab,
  onOpenProgressTab,
}) => {
  const suggestions = useMemo(
    () =>
      buildPersonalizedWorkoutSuggestions(
        INITIAL_WORKOUT_PROGRAMS,
        profile?.preferences ?? null,
      ),
    [profile?.preferences],
  );
  const suggested = suggestions.primarySuggestion;
  const overall = useMemo(
    () => computeOverallWorkoutAnalytics(history),
    [history],
  );
  const weeklyBuckets = useMemo(
    () => aggregateWorkoutHistoryByPeriod(history, 'WEEK'),
    [history],
  );
  const latestWeek =
    weeklyBuckets.length > 0 ? weeklyBuckets[weeklyBuckets.length - 1] : null;
  const recentHistory = history.slice(0, 3);

  const launchProgram = (program: WorkoutProgram) => {
    onStartProgram({
      name: program.name,
      programId: program.id,
      programName: program.name,
      exercises: programToExerciseConfigurations(program),
    });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Brand Header */}
      <View style={styles.header}>
        <Text style={styles.brand}>
          fitness<Text style={styles.brandAccent}>Vision</Text>
        </Text>
        <Text style={styles.tagline}>
          {profile?.displayName
            ? `Welcome back, ${profile.displayName} · Local AI Home Workout Coach`
            : 'On-Device AI Home Workout Coach · 10 Tracked Exercises'}
        </Text>
      </View>

      {/* Continue Unfinished Session Card */}
      {pendingRecovery ? (
        <View style={styles.recoveryCard}>
          <Text style={styles.recoveryTag}>UNFINISHED WORKOUT</Text>
          <Text style={styles.cardTitle}>{pendingRecovery.name}</Text>
          <Text style={styles.cardSub}>
            {pendingRecovery.completedSets.length} sets recorded · Ready to continue
          </Text>
          <View style={styles.rowGap}>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={onResumeRecovery}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Continue Workout</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.ghostBtn}
              onPress={onDiscardRecovery}
              activeOpacity={0.8}
            >
              <Text style={styles.ghostBtnText}>Discard</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Quick Start AI Trainer CTA */}
      <TouchableOpacity
        style={styles.quickStartBanner}
        onPress={onQuickStartTrainer}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Quick start AI Trainer"
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.quickStartTitle}>Quick-Start AI Trainer</Text>
          <Text style={styles.quickStartSub}>
            Open live camera tracking for any of the 10 supported exercises
          </Text>
        </View>
        <View style={styles.goPill}>
          <Text style={styles.goPillText}>START →</Text>
        </View>
      </TouchableOpacity>

      {/* Today's Suggested Workout (from local catalog) */}
      {suggested ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Today&apos;s Suggested Workout</Text>
          <View style={styles.heroCard}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.badgeLime}>{suggested.difficulty}</Text>
              <Text style={styles.metaMuted}>
                ~{suggested.estimatedDurationMin} min · {suggested.equipment}
              </Text>
            </View>
            <Text style={styles.heroTitle}>{suggested.name}</Text>
            <Text style={styles.cardSub}>{suggested.description}</Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => launchProgram(suggested)}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>Start Suggested Workout</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Weekly Activity Overview (real persisted data) */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Weekly Activity</Text>
          <TouchableOpacity onPress={onOpenProgressTab}>
            <Text style={styles.linkText}>View Progress →</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{latestWeek?.workoutCount ?? 0}</Text>
            <Text style={styles.kpiLabel}>Workouts</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{latestWeek?.trackedReps ?? 0}</Text>
            <Text style={styles.kpiLabel}>Tracked Reps</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>
              {overall.streaks.currentStreakDays}d
            </Text>
            <Text style={styles.kpiLabel}>Streak</Text>
          </View>
        </View>
      </View>

      {/* Featured Workout Programs */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Featured Programs</Text>
          <TouchableOpacity onPress={onOpenWorkoutsTab}>
            <Text style={styles.linkText}>All 6 →</Text>
          </TouchableOpacity>
        </View>
        {suggestions.compatiblePrograms.slice(0, 3).map((prog) => (
          <TouchableOpacity
            key={prog.id}
            style={styles.listCard}
            onPress={() => launchProgram(prog)}
            activeOpacity={0.85}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{prog.name}</Text>
              <Text style={styles.metaMuted}>
                {prog.difficulty} · {prog.equipment} · ~{prog.estimatedDurationMin}{' '}
                min
              </Text>
            </View>
            <Text style={styles.linkText}>Start</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Recent Workout Activity */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Recent Activity</Text>
        {recentHistory.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.cardSub}>
              No completed workouts recorded yet. Start a guided workout or open AI
              Trainer to record your first session.
            </Text>
          </View>
        ) : (
          recentHistory.map((entry) => (
            <View key={entry.id} style={styles.listCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>
                  {entry.summary.programName ?? entry.summary.name}
                </Text>
                <Text style={styles.metaMuted}>
                  {formatWorkoutTimestamp(entry.summary.finishedAtMs)} ·{' '}
                  {entry.summary.totalCompletedSets} sets ·{' '}
                  {entry.summary.totalReps} reps ·{' '}
                  {formatDurationMs(entry.summary.totalElapsedMs)}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>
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
    gap: Spacing.lg,
  },
  header: {
    marginTop: Spacing.xs,
  },
  brand: {
    fontSize: Typography.heroSize,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.5,
  },
  brandAccent: {
    color: Colors.accentLime,
  },
  tagline: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  recoveryCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.statusWarning,
    gap: Spacing.sm,
  },
  recoveryTag: {
    color: Colors.statusWarning,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 1,
  },
  quickStartBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.accentLime,
    gap: Spacing.md,
  },
  quickStartTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '700',
  },
  quickStartSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  goPill: {
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  goPillText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.captionSize,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
  heroCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeLime: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
  },
  heroTitle: {
    color: Colors.textPrimary,
    fontSize: 19,
    fontWeight: '800',
  },
  cardTitle: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  cardSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  metaMuted: {
    color: Colors.textMuted,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  primaryBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
    flex: 1,
  },
  primaryBtnText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.bodySize,
  },
  ghostBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    marginTop: Spacing.xs,
  },
  ghostBtnText: {
    color: Colors.textSecondary,
    fontWeight: '700',
    fontSize: Typography.bodySize,
  },
  rowGap: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: 'center',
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
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.md,
  },
  emptyCard: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
});
