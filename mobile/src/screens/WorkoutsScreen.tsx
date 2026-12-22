import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { ExerciseTrackingMode } from '../types/exercise';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type WorkoutProgram,
} from '../types/program';
import type { TrainingDay, UserProfile } from '../types/profile';
import type { RecommendationResult } from '../recommendations/recommendationTypes';
import { WeeklyPlanCard } from '../components/WeeklyPlanCard';
import { FVButton, FVEmptyState } from '../components/ui/DesignSystemPrimitives';
import { searchExerciseLibrary } from '../exercises/exerciseLibraryCatalog';
import { WORKOUT_PROGRAM_ASSET_MANIFEST } from '../media/demonstrationAssets';
import {
  PROGRAM_GOAL_CATEGORIES,
  filterGoalBasedPrograms,
} from '../programs/goalBasedPrograms';
import type {
  MultiWeekTrainingProgram,
  ProgramDurationDays,
  ProgramEnrollment,
  ProgramGoalCategory,
} from '../programs/programTypes';
import { getDefaultEquipmentFilterForProfile } from '../profile/profilePersonalization';
import {
  INITIAL_WORKOUT_PROGRAMS,
  filterWorkoutPrograms,
  programToExerciseConfigurations,
} from '../workouts/workoutPrograms';
import type { CreateWorkoutOptions } from '../workouts/workoutSessionManager';

interface WorkoutsScreenProps {
  profile?: UserProfile | null;
  recommendation?: RecommendationResult | null;
  activeEnrollment?: ProgramEnrollment | null;
  onEnrollProgram?: (programId: string) => void;
  onPreviewMultiWeekProgram?: (program: MultiWeekTrainingProgram) => void;
  onStartProgram: (options: CreateWorkoutOptions) => void;
  onOpenCustomWorkout: () => void;
  onOpenExerciseLibrary: () => void;
  onRegeneratePlan?: () => void;
  onSubstitutePlanDay?: (day: TrainingDay, programId: string) => void;
}

const EQUIPMENT_OPTIONS: readonly (ProgramEquipment | 'ALL')[] = [
  'ALL',
  ProgramEquipment.BODYWEIGHT,
  ProgramEquipment.DUMBBELLS,
  ProgramEquipment.MIXED,
];

export const WorkoutsScreen: React.FC<WorkoutsScreenProps> = ({
  profile = null,
  recommendation = null,
  activeEnrollment = null,
  onEnrollProgram,
  onPreviewMultiWeekProgram,
  onStartProgram,
  onOpenCustomWorkout,
  onOpenExerciseLibrary,
  onRegeneratePlan,
  onSubstitutePlanDay,
}) => {
  const [equipment, setEquipment] = useState<ProgramEquipment | 'ALL'>(() =>
    getDefaultEquipmentFilterForProfile(profile),
  );
  const [difficulty, setDifficulty] = useState<ProgramDifficulty | 'ALL'>('ALL');
  const [goalCategory, setGoalCategory] = useState<ProgramGoalCategory | 'ALL'>(
    'ALL',
  );
  const [durationFilter, setDurationFilter] = useState<
    ProgramDurationDays | 'ALL'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const multiWeekPrograms = useMemo(
    () =>
      filterGoalBasedPrograms({
        category: goalCategory,
        durationDays: durationFilter,
      }),
    [goalCategory, durationFilter],
  );
  const [expandedId, setExpandedId] = useState<string>(
    INITIAL_WORKOUT_PROGRAMS[0].id,
  );

  const programs = useMemo(() => {
    const filtered = filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
      equipment,
      difficulty,
    });
    const q = searchQuery.trim().toLowerCase();
    if (!q) return filtered;
    return filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.exercises.some((ex) => ex.displayName.toLowerCase().includes(q)),
    );
  }, [equipment, difficulty, searchQuery]);

  const matchingExercises = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const eqFilter =
      equipment === ProgramEquipment.BODYWEIGHT ||
      equipment === ProgramEquipment.DUMBBELLS
        ? equipment
        : 'ALL';
    return searchExerciseLibrary(searchQuery, eqFilter);
  }, [searchQuery, equipment]);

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
      <Text style={styles.title}>Workouts</Text>
      <Text style={styles.subtitle}>
        6 guided home workout programs · Provisional development prescriptions
      </Text>

      {/* Quick actions: Exercise Library & Custom Builder */}
      <View style={styles.actionRow}>
        <FVButton
          label="Exercise Library (10)"
          onPress={onOpenExerciseLibrary}
          variant="secondary"
          style={{ flex: 1, paddingHorizontal: Spacing.sm }}
        />
        <FVButton
          label="+ Custom Workout"
          onPress={onOpenCustomWorkout}
          variant="secondary"
          style={{ flex: 1, paddingHorizontal: Spacing.sm }}
        />
      </View>

      {/* Search Programs & Supported Exercises */}
      <TextInput
        style={styles.searchInput}
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder="Search workouts, exercises, or muscle groups..."
        placeholderTextColor={Colors.textMuted}
        accessibilityLabel="Search workouts and exercises"
      />

      {matchingExercises.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.metaText}>
            MATCHING TRACKED EXERCISES ({matchingExercises.length})
          </Text>
          {matchingExercises.slice(0, 4).map((ex) => (
            <TouchableOpacity
              key={ex.exerciseId}
              style={styles.exMatchRow}
              onPress={onOpenExerciseLibrary}
              accessibilityRole="button"
              accessibilityLabel={`${ex.name}, ${ex.supportedVariation}`}
            >
              <Text style={styles.exRow}>
                {ex.name} · {ex.supportedVariation} ({ex.equipment})
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {/* Personalized Weekly Plan & Compatible Alternatives (STEP 7.4) */}
      {recommendation ? (
        <View style={{ gap: Spacing.sm }}>
          <WeeklyPlanCard
            plan={recommendation.weeklyPlan}
            alternatives={recommendation.alternatives}
            onRegeneratePlan={onRegeneratePlan}
            onSubstituteDay={onSubstitutePlanDay}
          />
          {recommendation.alternatives.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Compatible Alternatives</Text>
              {recommendation.alternatives.slice(0, 2).map((alt) => (
                <TouchableOpacity
                  key={alt.program.id}
                  style={{ paddingVertical: 6 }}
                  onPress={() => launchProgram(alt.program)}
                >
                  <Text style={styles.exRow}>
                    • {alt.program.name} (~{alt.program.estimatedDurationMin} min ·{' '}
                    {alt.program.difficulty}) — {alt.reasons[0]?.label ?? 'Compatible'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Goal-Based 14-Day & 28-Day Training Programs (STEP 7.10.1) */}
      <View style={{ gap: Spacing.sm }}>
        <Text style={styles.cardTitle}>
          Goal-Based Training Programs (14 &amp; 28 Days)
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          <TouchableOpacity
            style={[styles.pill, goalCategory === 'ALL' && styles.pillActive]}
            onPress={() => setGoalCategory('ALL')}
          >
            <Text
              style={[
                styles.pillText,
                goalCategory === 'ALL' && styles.pillTextActive,
              ]}
            >
              All 8 Goals
            </Text>
          </TouchableOpacity>
          {PROGRAM_GOAL_CATEGORIES.map((cat) => {
            const active = goalCategory === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setGoalCategory(cat.id)}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {cat.shortLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
          {([14, 28] as const).map((days) => {
            const active = durationFilter === days;
            return (
              <TouchableOpacity
                key={days}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() =>
                  setDurationFilter((prev) => (prev === days ? 'ALL' : days))
                }
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {days} Days
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {multiWeekPrograms.map((mp) => {
          const isEnrolled = activeEnrollment?.programId === mp.id;
          return (
            <View key={mp.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>{mp.name}</Text>
                <Text style={styles.durationText}>{mp.durationDays}d</Text>
              </View>
              <Text style={styles.metaText}>
                {mp.difficulty} · {mp.equipment} · {mp.workoutsPerWeek}x/wk · ~
                {mp.estimatedMinutesPerSession} min · Provisional
              </Text>
              <Text style={styles.cardSub}>{mp.description}</Text>
              <View style={styles.actionRow}>
                {onEnrollProgram ? (
                  <FVButton
                    label={isEnrolled ? '✓ Enrolled' : 'Enroll Program'}
                    variant={isEnrolled ? 'secondary' : 'primary'}
                    style={{ flex: 1 }}
                    onPress={() => onEnrollProgram(mp.id)}
                  />
                ) : null}
                {onPreviewMultiWeekProgram ? (
                  <FVButton
                    label="Preview Day 1"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() => onPreviewMultiWeekProgram(mp)}
                  />
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      {/* Filter pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {EQUIPMENT_OPTIONS.map((opt) => {
          const active = equipment === opt;
          return (
            <TouchableOpacity
              key={opt}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => setEquipment(opt)}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {opt}
              </Text>
            </TouchableOpacity>
          );
        })}
        {([ProgramDifficulty.BEGINNER, ProgramDifficulty.INTERMEDIATE] as const).map(
          (diff) => {
            const active = difficulty === diff;
            return (
              <TouchableOpacity
                key={diff}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setDifficulty((prev) => (prev === diff ? 'ALL' : diff))}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {diff}
                </Text>
              </TouchableOpacity>
            );
          },
        )}
      </ScrollView>

      {/* Program cards */}
      {programs.length === 0 ? (
        <FVEmptyState
          title="No matching workout programs"
          message="Try clearing your search or switching equipment and difficulty filters."
          actionLabel="Reset Filters"
          onAction={() => {
            setEquipment('ALL');
            setDifficulty('ALL');
            setSearchQuery('');
          }}
        />
      ) : (
        programs.map((program) => {
          const isOpen = expandedId === program.id;
          const artwork = WORKOUT_PROGRAM_ASSET_MANIFEST.find(
            (a) => a.programId === program.id,
          );
          return (
            <View key={program.id} style={styles.card}>
              <TouchableOpacity
                onPress={() => setExpandedId(program.id)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                accessibilityLabel={`${program.name}, ${program.difficulty}, ${program.equipment}, approximately ${program.estimatedDurationMin} minutes`}
              >
                <View style={styles.cardHeader}>
                  <Text style={styles.cardTitle}>{program.name}</Text>
                  <Text style={styles.durationText}>
                    ~{program.estimatedDurationMin} min
                    {profile &&
                    Math.abs(
                      program.estimatedDurationMin -
                        profile.preferences.preferredDurationMin,
                    ) <= 5
                      ? ' · Preferred'
                      : ''}
                  </Text>
                </View>
                <Text style={styles.metaText}>
                  {artwork?.accentTag ? `${artwork.accentTag} · ` : ''}
                  {program.difficulty} · {program.equipment} ·{' '}
                  {program.exercises.length} exercise blocks
                </Text>
                <Text style={styles.cardSub}>{program.description}</Text>
              </TouchableOpacity>

              {isOpen ? (
                <View style={styles.detailBox}>
                  {program.exercises.map((ex, idx) => (
                    <Text key={ex.id} style={styles.exRow}>
                      {idx + 1}. {ex.displayName} — {ex.targetSets}×
                      {ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                        ? `${ex.targetHoldDurationSec}s hold`
                        : `${ex.targetRepsPerSet} reps`}{' '}
                      · Rest {ex.restDurationSec}s
                    </Text>
                  ))}
                  <Text style={styles.metaText}>
                    Provisional program prescription · Uses supported exercise
                    variations only.
                  </Text>
                  <FVButton
                    label="Start Workout"
                    onPress={() => launchProgram(program)}
                    variant="primary"
                    style={{ marginTop: Spacing.sm }}
                  />
                </View>
              ) : null}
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
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  searchInput: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    fontSize: Typography.bodySize,
  },
  exMatchRow: {
    minHeight: TouchTarget.minHeight - 6,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  secondaryAction: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  secondaryActionText: {
    color: Colors.textPrimary,
    fontWeight: '700',
    fontSize: Typography.captionSize,
  },
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingVertical: 2,
  },
  pill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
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
    fontWeight: '700',
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.xs,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '700',
  },
  durationText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  metaText: {
    color: Colors.textMuted,
    fontSize: Typography.captionSize,
    fontWeight: '600',
  },
  cardSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
    marginTop: 2,
  },
  detailBox: {
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    gap: 4,
  },
  exRow: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
  },
  startBtn: {
    marginTop: Spacing.md,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startBtnText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.bodySize,
  },
  emptyCard: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.lg,
  },
});
