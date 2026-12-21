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
import type { TrainingDay, UserProfile } from '../types/profile';
import type { WorkoutHistoryEntry, WorkoutSession } from '../types/workout';
import {
  PerceivedDifficulty,
  type RecommendationResult,
  type UserTrainingFeedback,
} from '../recommendations/recommendationTypes';
import type { DailyCoachingBrief } from '../coach/coachTypes';
import type { GamificationSummary } from '../gamification/gamificationTypes';
import { WeeklyPlanCard } from '../components/WeeklyPlanCard';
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
  recommendation?: RecommendationResult | null;
  dailyBrief?: DailyCoachingBrief | null;
  gamification?: GamificationSummary | null;
  feedbackHistory?: readonly UserTrainingFeedback[];
  onQuickStartTrainer: () => void;
  onOpenCoach?: () => void;
  onStartProgram: (options: CreateWorkoutOptions) => void;
  onResumeRecovery: () => void;
  onDiscardRecovery: () => void;
  onOpenWorkoutsTab: () => void;
  onOpenProgressTab: () => void;
  onDismissRecommendation?: (programId: string) => void;
  onAcceptProgression?: (progressionId: string) => void;
  onRecordFeedback?: (feedback: {
    workoutId: string;
    programId: string | null;
    perceivedDifficulty: PerceivedDifficulty;
    painReported?: boolean;
  }) => void;
  onRegeneratePlan?: () => void;
  onSubstitutePlanDay?: (day: TrainingDay, programId: string) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile = null,
  history,
  pendingRecovery,
  recommendation = null,
  dailyBrief = null,
  gamification = null,
  feedbackHistory = [],
  onQuickStartTrainer,
  onOpenCoach,
  onStartProgram,
  onResumeRecovery,
  onDiscardRecovery,
  onOpenWorkoutsTab,
  onOpenProgressTab,
  onDismissRecommendation,
  onAcceptProgression,
  onRecordFeedback,
  onRegeneratePlan,
  onSubstitutePlanDay,
}) => {
  const suggestions = useMemo(
    () =>
      buildPersonalizedWorkoutSuggestions(
        INITIAL_WORKOUT_PROGRAMS,
        profile?.preferences ?? null,
      ),
    [profile?.preferences],
  );
  const todayRec = recommendation?.todayRecommendation ?? null;
  const suggested = todayRec?.program ?? suggestions.primarySuggestion;
  const latestUnratedWorkout = useMemo(() => {
    const newest = history[0];
    if (!newest || newest.summary.status !== 'COMPLETED') return null;
    if (feedbackHistory.some((f) => f.workoutId === newest.id)) return null;
    return newest;
  }, [history, feedbackHistory]);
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

      {/* Compact XP, Level, Weekly Challenge & Streak Card (STEP 7.7) */}
      {gamification && gamification.enabled ? (
        <View style={styles.heroCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.badgeLime}>
              LVL {gamification.level.level} · {gamification.level.tierName.toUpperCase()}
            </Text>
            <Text style={styles.metaMuted}>
              {gamification.totalXp} XP · {gamification.weeklyGoalStreakWeeks}w goal streak
            </Text>
          </View>
          <View
            style={{
              height: 6,
              backgroundColor: Colors.bgElevated,
              borderRadius: Radius.pill,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                width: `${gamification.level.progressPercent}%`,
                height: '100%',
                backgroundColor: Colors.accentLime,
              }}
            />
          </View>
          {gamification.primaryChallenge ? (
            <Text style={styles.cardSub}>
              Weekly Challenge: {gamification.primaryChallenge.title} (
              {gamification.primaryChallenge.currentCount}/
              {gamification.primaryChallenge.targetCount})
              {gamification.primaryChallenge.status === 'PAUSED_SAFETY'
                ? ' · Paused for recovery'
                : ''}
            </Text>
          ) : null}
          {gamification.recentAchievement ? (
            <Text style={styles.metaMuted}>
              Recent Badge: {gamification.recentAchievement.definition.icon}{' '}
              {gamification.recentAchievement.definition.name}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Daily Offline Coaching Briefing (STEP 7.6) */}
      {dailyBrief ? (
        <View style={styles.heroCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.badgeLime}>DAILY COACH BRIEF · OFFLINE</Text>
            {onOpenCoach ? (
              <TouchableOpacity onPress={onOpenCoach}>
                <Text style={styles.linkText}>Ask Coach →</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <Text style={styles.cardTitle}>{dailyBrief.title}</Text>
          <Text style={styles.cardSub}>{dailyBrief.summary}</Text>
          <Text style={styles.metaMuted}>{dailyBrief.recoveryNote}</Text>
          {dailyBrief.recentAchievement ? (
            <Text style={styles.linkText}>{dailyBrief.recentAchievement}</Text>
          ) : null}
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

      {/* Today's Recommended Workout & Recovery Guidance (STEP 7.4) */}
      {recommendation?.isRestDayToday && recommendation.restDayMessage ? (
        <View style={styles.recoveryCard}>
          <Text style={styles.recoveryTag}>
            REST DAY · {recommendation.recovery.level.replace(/_/g, ' ')}
          </Text>
          <Text style={styles.cardSub}>{recommendation.restDayMessage}</Text>
          <Text style={styles.metaMuted}>{recommendation.recovery.disclaimer}</Text>
        </View>
      ) : null}

      {suggested ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Today&apos;s Recommended Workout</Text>
          <View style={styles.heroCard}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.badgeLime}>
                {suggested.difficulty}
                {todayRec ? ` · ${todayRec.suggestedIntensity} INTENSITY` : ''}
              </Text>
              <Text style={styles.metaMuted}>
                ~{suggested.estimatedDurationMin} min · {suggested.equipment}
              </Text>
            </View>
            <Text style={styles.heroTitle}>{suggested.name}</Text>
            <Text style={styles.cardSub}>{suggested.description}</Text>
            {todayRec && todayRec.reasons.length > 0 ? (
              <View style={{ gap: 2, marginTop: 4 }}>
                <Text style={styles.metaMuted}>Why recommended:</Text>
                {todayRec.reasons.slice(0, 3).map((r) => (
                  <Text key={r.code} style={styles.cardSub}>
                    • {r.label}: {r.detail}
                  </Text>
                ))}
              </View>
            ) : null}
            <View style={styles.rowGap}>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => launchProgram(suggested)}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Start Workout</Text>
              </TouchableOpacity>
              {onDismissRecommendation ? (
                <TouchableOpacity
                  style={styles.ghostBtn}
                  onPress={() => onDismissRecommendation(suggested.id)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.ghostBtnText}>Alternative</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}

      {/* Optional Post-Workout Feedback (STEP 7.4) */}
      {latestUnratedWorkout && onRecordFeedback ? (
        <View style={styles.heroCard}>
          <Text style={styles.cardTitle}>
            How did &ldquo;{latestUnratedWorkout.summary.programName ?? latestUnratedWorkout.summary.name}&rdquo; feel?
          </Text>
          <Text style={styles.metaMuted}>
            Optional local feedback helps calibrate future suggestions.
          </Text>
          <View style={styles.rowGap}>
            {(
              [
                [PerceivedDifficulty.TOO_EASY, 'Too Easy'],
                [PerceivedDifficulty.ABOUT_RIGHT, 'About Right'],
                [PerceivedDifficulty.TOO_DIFFICULT, 'Too Hard'],
              ] as const
            ).map(([diff, label]) => (
              <TouchableOpacity
                key={diff}
                style={[styles.ghostBtn, { flex: 1, paddingHorizontal: 8 }]}
                onPress={() =>
                  onRecordFeedback({
                    workoutId: latestUnratedWorkout.id,
                    programId: latestUnratedWorkout.summary.programId ?? null,
                    perceivedDifficulty: diff,
                  })
                }
              >
                <Text style={styles.ghostBtnText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}

      {/* Weekly Training Plan Overview (STEP 7.4) */}
      {recommendation ? (
        <WeeklyPlanCard
          plan={recommendation.weeklyPlan}
          alternatives={recommendation.alternatives}
          onRegeneratePlan={onRegeneratePlan}
          onSubstituteDay={onSubstitutePlanDay}
        />
      ) : null}

      {/* Conservative Progression Suggestions (require explicit user acceptance) */}
      {recommendation && recommendation.progressions.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Progression Suggestions</Text>
          {recommendation.progressions.slice(0, 2).map((prog) => (
            <View key={prog.id} style={styles.listCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>
                  {prog.displayName}: {prog.currentValue} → {prog.suggestedValue}{' '}
                  {prog.unit}
                </Text>
                <Text style={styles.metaMuted}>{prog.rationale}</Text>
              </View>
              {prog.accepted ? (
                <Text style={styles.badgeLime}>APPLIED</Text>
              ) : onAcceptProgression ? (
                <TouchableOpacity
                  style={styles.goPill}
                  onPress={() => onAcceptProgression(prog.id)}
                >
                  <Text style={styles.goPillText}>Accept</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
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
