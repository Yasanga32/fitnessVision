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
import { BrandWordmark } from '../components/BrandWordmark';
import { WeeklyTrainingCalendarCard } from '../components/WeeklyTrainingCalendarCard';
import type {
  MultiWeekTrainingProgram,
  ProgramProgressSummary,
  WeeklyCalendarDayCell,
} from '../programs/programTypes';
import {
  FVButton,
  FVCard,
  FVEmptyState,
  FVProgressBar,
  FVSectionHeader,
  FVStatusBanner,
} from '../components/ui/DesignSystemPrimitives';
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
  weeklyCalendar?: readonly WeeklyCalendarDayCell[];
  activeTrainingProgram?: MultiWeekTrainingProgram | null;
  activeProgramProgress?: ProgramProgressSummary | null;
  onPreviewCalendarDay?: (cell: WeeklyCalendarDayCell) => void;
  onPreviewNextProgramDay?: () => void;
  onOpenActiveProgramDetails?: () => void;
  onRescheduleProgramDay?: (dayNumber: number, targetDateIso: string) => void;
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

/**
 * Polished Consumer Home Dashboard (STEP 7.10, Section 3).
 * Strict 7-step hierarchy grounded exclusively in local persisted data:
 * 1. Personalized greeting (+ unfinished session recovery if present)
 * 2. Today's recommended workout
 * 3. Quick-start AI Trainer
 * 4. Weekly activity
 * 5. Relevant coaching insight
 * 6. Current achievement or challenge
 * 7. Recent workout history
 */
export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile = null,
  history,
  pendingRecovery,
  recommendation = null,
  dailyBrief = null,
  gamification = null,
  feedbackHistory = [],
  weeklyCalendar = [],
  activeTrainingProgram = null,
  activeProgramProgress = null,
  onPreviewCalendarDay,
  onPreviewNextProgramDay,
  onOpenActiveProgramDetails,
  onRescheduleProgramDay,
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
  const topProgression = recommendation?.progressions.find((p) => !p.accepted) ?? null;

  const launchProgram = (program: WorkoutProgram) => {
    onStartProgram({
      name: program.name,
      programId: program.id,
      programName: program.name,
      exercises: programToExerciseConfigurations(program),
    });
  };

  const greetingSubtitle = profile?.displayName
    ? `Welcome back, ${profile.displayName} · On-Device AI Home Workout Coach`
    : 'On-Device AI Home Workout Coach · 10 Tracked Exercises';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Personalized Greeting */}
      <View style={styles.header}>
        <BrandWordmark size="lg" subtitle={greetingSubtitle} />
      </View>

      {/* Weekly Interactive Training Calendar (STEP 7.10.1) */}
      {weeklyCalendar.length > 0 ? (
        <WeeklyTrainingCalendarCard
          days={weeklyCalendar}
          onPreviewWorkout={onPreviewCalendarDay}
          onRescheduleDay={onRescheduleProgramDay}
        />
      ) : null}

      {/* Active Enrolled Multi-Week Program & Next Scheduled Workout */}
      {activeTrainingProgram && activeProgramProgress ? (
        <FVCard accent="lime">
          <View style={styles.cardHeaderRow}>
            <Text style={styles.badgeLime}>
              ACTIVE {activeTrainingProgram.durationDays}-DAY PROGRAM
            </Text>
            <Text style={styles.metaMuted}>
              {activeProgramProgress.completedWorkoutDays}/
              {activeProgramProgress.totalWorkoutDays} workouts (
              {activeProgramProgress.completionPercent}%)
            </Text>
          </View>
          <TouchableOpacity
            onPress={onOpenActiveProgramDetails}
            disabled={!onOpenActiveProgramDetails}
            activeOpacity={0.8}
          >
            <Text style={styles.cardTitle}>{activeTrainingProgram.name} →</Text>
          </TouchableOpacity>
          <FVProgressBar
            progressPercent={activeProgramProgress.completionPercent}
            accessibilityLabel={`Program progress ${activeProgramProgress.completionPercent} percent`}
          />
          {activeProgramProgress.nextScheduledDay ? (
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={styles.metaMuted}>
                  Next: Day {activeProgramProgress.nextScheduledDay.dayNumber} ·{' '}
                  {activeProgramProgress.nextScheduledDay.title}
                </Text>
                {activeProgramProgress.nextScheduledDateIso ? (
                  <Text style={styles.metaMuted}>
                    Scheduled: {activeProgramProgress.nextScheduledDateIso}
                  </Text>
                ) : null}
              </View>
              {onPreviewNextProgramDay ? (
                <FVButton
                  label="Preview & Start"
                  variant="primary"
                  onPress={onPreviewNextProgramDay}
                />
              ) : null}
            </View>
          ) : (
            <Text style={styles.cardSub}>
              Program complete! Browse Workouts to start a new 14-day or 28-day
              plan.
            </Text>
          )}
        </FVCard>
      ) : null}

      {/* Unfinished Workout Recovery Banner */}
      {pendingRecovery ? (
        <FVCard accent="warning">
          <Text style={styles.warningTag}>UNFINISHED WORKOUT</Text>
          <Text style={styles.cardTitle}>{pendingRecovery.name}</Text>
          <Text style={styles.cardSub}>
            {pendingRecovery.completedSets.length} set(s) recorded · Ready to
            continue
          </Text>
          <View style={styles.rowGap}>
            <FVButton
              label="Continue Workout"
              onPress={onResumeRecovery}
              variant="primary"
              style={{ flex: 1 }}
            />
            <FVButton
              label="Discard"
              onPress={onDiscardRecovery}
              variant="secondary"
            />
          </View>
        </FVCard>
      ) : null}

      {/* 2. Today's Recommended Workout */}
      {recommendation?.isRestDayToday && recommendation.restDayMessage ? (
        <FVStatusBanner
          tone="warning"
          title={`Rest Day · ${recommendation.recovery.level.replace(/_/g, ' ')}`}
          message={`${recommendation.restDayMessage} ${recommendation.recovery.disclaimer}`}
        />
      ) : null}

      {suggested ? (
        <View style={styles.section}>
          <FVSectionHeader
            title="Today's Workout"
            actionLabel="All Programs →"
            onAction={onOpenWorkoutsTab}
          />
          <FVCard>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.badgeLime}>
                {suggested.difficulty}
                {todayRec ? ` · ${todayRec.suggestedIntensity}` : ''}
              </Text>
              <Text style={styles.metaMuted}>
                ~{suggested.estimatedDurationMin} min · {suggested.equipment}
              </Text>
            </View>
            <Text style={styles.heroTitle}>{suggested.name}</Text>
            <Text style={styles.cardSub}>{suggested.description}</Text>
            {todayRec && todayRec.reasons.length > 0 ? (
              <View style={styles.reasonBox}>
                {todayRec.reasons.slice(0, 2).map((r) => (
                  <Text key={r.code} style={styles.reasonText}>
                    • {r.label}: {r.detail}
                  </Text>
                ))}
              </View>
            ) : null}
            <View style={styles.rowGap}>
              <FVButton
                label="Start Workout"
                onPress={() => launchProgram(suggested)}
                variant="primary"
                style={{ flex: 1 }}
              />
              {onDismissRecommendation ? (
                <FVButton
                  label="Alternative"
                  onPress={() => onDismissRecommendation(suggested.id)}
                  variant="secondary"
                />
              ) : null}
            </View>
          </FVCard>
        </View>
      ) : null}

      {/* Optional Post-Workout Rating (only when latest workout is unrated) */}
      {latestUnratedWorkout && onRecordFeedback ? (
        <FVCard>
          <Text style={styles.cardTitle}>
            How did &ldquo;
            {latestUnratedWorkout.summary.programName ??
              latestUnratedWorkout.summary.name}
            &rdquo; feel?
          </Text>
          <Text style={styles.metaMuted}>
            Optional local feedback calibrates future suggestions.
          </Text>
          <View style={styles.rowGap}>
            {(
              [
                [PerceivedDifficulty.TOO_EASY, 'Too Easy'],
                [PerceivedDifficulty.ABOUT_RIGHT, 'About Right'],
                [PerceivedDifficulty.TOO_DIFFICULT, 'Too Hard'],
              ] as const
            ).map(([diff, label]) => (
              <FVButton
                key={diff}
                label={label}
                variant="secondary"
                style={{ flex: 1, paddingHorizontal: Spacing.xs }}
                onPress={() =>
                  onRecordFeedback({
                    workoutId: latestUnratedWorkout.id,
                    programId: latestUnratedWorkout.summary.programId ?? null,
                    perceivedDifficulty: diff,
                  })
                }
              />
            ))}
          </View>
        </FVCard>
      ) : null}

      {/* 3. Quick-Start AI Trainer */}
      <TouchableOpacity
        style={styles.quickStartBanner}
        onPress={onQuickStartTrainer}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Quick start AI Trainer"
        accessibilityHint="Opens live camera tracking for any of the 10 supported exercises"
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.quickStartTitle}>Quick-Start AI Trainer</Text>
          <Text style={styles.quickStartSub}>
            Live on-device pose tracking for all 10 exercises
          </Text>
        </View>
        <View style={styles.goPill}>
          <Text style={styles.goPillText}>START →</Text>
        </View>
      </TouchableOpacity>

      {/* 4. Weekly Activity */}
      <View style={styles.section}>
        <FVSectionHeader
          title="Weekly Activity"
          actionLabel="Progress →"
          onAction={onOpenProgressTab}
        />
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard} accessible>
            <Text style={styles.kpiValue}>{latestWeek?.workoutCount ?? 0}</Text>
            <Text style={styles.kpiLabel}>Workouts</Text>
          </View>
          <View style={styles.kpiCard} accessible>
            <Text style={styles.kpiValue}>{latestWeek?.trackedReps ?? 0}</Text>
            <Text style={styles.kpiLabel}>Tracked Reps</Text>
          </View>
          <View style={styles.kpiCard} accessible>
            <Text style={styles.kpiValue}>
              {overall.streaks.currentStreakDays}d
            </Text>
            <Text style={styles.kpiLabel}>Streak</Text>
          </View>
        </View>
      </View>

      {/* 5. Relevant Coaching Insight */}
      {dailyBrief ? (
        <View style={styles.section}>
          <FVSectionHeader
            title="Coaching Insight"
            actionLabel={onOpenCoach ? 'Ask Coach →' : undefined}
            onAction={onOpenCoach}
          />
          <FVCard>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.badgeLime}>OFFLINE COACH BRIEF</Text>
            </View>
            <Text style={styles.cardTitle}>{dailyBrief.title}</Text>
            <Text style={styles.cardSub}>{dailyBrief.summary}</Text>
            <Text style={styles.metaMuted}>{dailyBrief.recoveryNote}</Text>
          </FVCard>
        </View>
      ) : null}

      {/* Single Actionable Progression Suggestion (when available) */}
      {topProgression && onAcceptProgression ? (
        <FVCard>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.badgeLime}>PROGRESSION SUGGESTION</Text>
          </View>
          <Text style={styles.cardTitle}>
            {topProgression.displayName}: {topProgression.currentValue} →{' '}
            {topProgression.suggestedValue} {topProgression.unit}
          </Text>
          <Text style={styles.metaMuted}>{topProgression.rationale}</Text>
          <FVButton
            label="Apply Suggestion"
            variant="secondary"
            onPress={() => onAcceptProgression(topProgression.id)}
          />
        </FVCard>
      ) : null}

      {/* 6. Current Achievement or Challenge */}
      {gamification && gamification.enabled ? (
        <View style={styles.section}>
          <FVSectionHeader
            title="Milestones & Challenge"
            actionLabel="Badges →"
            onAction={onOpenProgressTab}
          />
          <FVCard>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.badgeLime}>
                LVL {gamification.level.level} ·{' '}
                {gamification.level.tierName.toUpperCase()}
              </Text>
              <Text style={styles.metaMuted}>
                {gamification.totalXp} XP · {gamification.weeklyGoalStreakWeeks}w
                goal streak
              </Text>
            </View>
            <FVProgressBar
              progressPercent={gamification.level.progressPercent}
              accessibilityLabel={`Level ${gamification.level.level} progress ${gamification.level.progressPercent} percent`}
            />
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
                Latest Badge: {gamification.recentAchievement.definition.name}
              </Text>
            ) : null}
          </FVCard>
        </View>
      ) : null}

      {/* 7. Recent Workout History */}
      <View style={styles.section}>
        <FVSectionHeader
          title="Recent Workouts"
          actionLabel={recentHistory.length > 0 ? 'History →' : undefined}
          onAction={recentHistory.length > 0 ? onOpenProgressTab : undefined}
        />
        {recentHistory.length === 0 ? (
          <FVEmptyState
            title="No workouts recorded yet"
            message="Start Today's Workout or launch AI Trainer to log your first local session."
            actionLabel="Open AI Trainer"
            onAction={onQuickStartTrainer}
          />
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
                  {entry.summary.totalReps} reps
                  {(entry.summary.totalHoldDurationSec ?? 0) > 0
                    ? ` · ${(entry.summary.totalHoldDurationSec ?? 0).toFixed(0)}s hold`
                    : ''}{' '}
                  · {formatDurationMs(entry.summary.totalElapsedMs)}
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
  warningTag: {
    color: Colors.statusWarning,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  quickStartBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TouchTarget.minHeight + 24,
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
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  badgeLime: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    overflow: 'hidden',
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
  reasonBox: {
    gap: 2,
    marginTop: 2,
  },
  reasonText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  metaMuted: {
    color: Colors.textMuted,
    fontSize: Typography.captionSize,
    lineHeight: 17,
  },
  rowGap: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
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
});
