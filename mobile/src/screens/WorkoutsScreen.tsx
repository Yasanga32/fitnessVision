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
import { ExerciseTrackingMode } from '../types/exercise';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type WorkoutProgram,
} from '../types/program';
import type { TrainingDay, UserProfile } from '../types/profile';
import type { RecommendationResult } from '../recommendations/recommendationTypes';
import { WeeklyPlanCard } from '../components/WeeklyPlanCard';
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
  const [expandedId, setExpandedId] = useState<string>(
    INITIAL_WORKOUT_PROGRAMS[0].id,
  );

  const programs = useMemo(
    () => filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, { equipment, difficulty }),
    [equipment, difficulty],
  );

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
        <TouchableOpacity
          style={styles.secondaryAction}
          onPress={onOpenExerciseLibrary}
          activeOpacity={0.85}
        >
          <Text style={styles.secondaryActionText}>📚 Exercise Library (10)</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.secondaryAction}
          onPress={onOpenCustomWorkout}
          activeOpacity={0.85}
        >
          <Text style={styles.secondaryActionText}>+ Custom Workout</Text>
        </TouchableOpacity>
      </View>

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
        <View style={styles.emptyCard}>
          <Text style={styles.cardSub}>
            No programs match the selected equipment and difficulty filters.
          </Text>
        </View>
      ) : (
        programs.map((program) => {
          const isOpen = expandedId === program.id;
          return (
            <View key={program.id} style={styles.card}>
              <TouchableOpacity
                onPress={() => setExpandedId(program.id)}
                activeOpacity={0.85}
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
                  <TouchableOpacity
                    style={styles.startBtn}
                    onPress={() => launchProgram(program)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.startBtnText}>Start Workout</Text>
                  </TouchableOpacity>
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
