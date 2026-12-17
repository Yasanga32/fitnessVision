import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ExerciseTrackingMode } from '../types/exercise';
import {
  ProgramDifficulty,
  ProgramEquipment,
  type WorkoutProgram,
} from '../types/program';
import {
  INITIAL_WORKOUT_PROGRAMS,
  filterWorkoutPrograms,
  programToExerciseConfigurations,
} from '../workouts/workoutPrograms';
import type { CreateWorkoutOptions } from '../workouts/workoutSessionManager';

interface WorkoutProgramModalProps {
  visible: boolean;
  onClose: () => void;
  onStartProgram: (options: CreateWorkoutOptions) => void;
  onOpenCustomWorkout: () => void;
}

const EQUIPMENT_FILTERS: readonly (ProgramEquipment | 'ALL')[] = [
  'ALL',
  ProgramEquipment.BODYWEIGHT,
  ProgramEquipment.DUMBBELLS,
  ProgramEquipment.MIXED,
];

const DIFFICULTY_FILTERS: readonly (ProgramDifficulty | 'ALL')[] = [
  'ALL',
  ProgramDifficulty.BEGINNER,
  ProgramDifficulty.INTERMEDIATE,
];

/**
 * Modular Guided Workout Program Selector modal (STEP 6.3.5, Section 3).
 * Displays the 6 editable development workout templates with equipment and
 * difficulty filters, expandable exercise previews, estimated duration, and
 * direct handoff to custom workout setup.
 */
export const WorkoutProgramModal: React.FC<WorkoutProgramModalProps> = ({
  visible,
  onClose,
  onStartProgram,
  onOpenCustomWorkout,
}) => {
  const [equipmentFilter, setEquipmentFilter] = useState<
    ProgramEquipment | 'ALL'
  >('ALL');
  const [difficultyFilter, setDifficultyFilter] = useState<
    ProgramDifficulty | 'ALL'
  >('ALL');
  const [selectedProgramId, setSelectedProgramId] = useState<string>(
    INITIAL_WORKOUT_PROGRAMS[0].id,
  );

  const filteredPrograms = useMemo(
    () =>
      filterWorkoutPrograms(INITIAL_WORKOUT_PROGRAMS, {
        equipment: equipmentFilter,
        difficulty: difficultyFilter,
      }),
    [equipmentFilter, difficultyFilter],
  );

  const handleStart = (program: WorkoutProgram) => {
    onStartProgram({
      name: program.name,
      programId: program.id,
      programName: program.name,
      exercises: programToExerciseConfigurations(program),
    });
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Guided Workout Programs</Text>
              <Text style={styles.subtitle}>
                6 provisional home-workout templates · 10 supported exercises
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close workout programs"
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Equipment filter row */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterScroll}
            contentContainerStyle={styles.filterRow}
          >
            {EQUIPMENT_FILTERS.map((eq) => {
              const active = equipmentFilter === eq;
              return (
                <TouchableOpacity
                  key={eq}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                  onPress={() => setEquipmentFilter(eq)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      active && styles.filterPillTextActive,
                    ]}
                  >
                    {eq}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {DIFFICULTY_FILTERS.filter((d) => d !== 'ALL').map((diff) => {
              const active = difficultyFilter === diff;
              return (
                <TouchableOpacity
                  key={diff}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                  onPress={() =>
                    setDifficultyFilter((prev) => (prev === diff ? 'ALL' : diff))
                  }
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      active && styles.filterPillTextActive,
                    ]}
                  >
                    {diff}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Program list */}
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
          >
            {filteredPrograms.length === 0 ? (
              <Text style={styles.emptyText}>
                No workout programs match the selected filters.
              </Text>
            ) : (
              filteredPrograms.map((program) => {
                const isExpanded = selectedProgramId === program.id;
                return (
                  <View key={program.id} style={styles.card}>
                    <TouchableOpacity
                      onPress={() => setSelectedProgramId(program.id)}
                      activeOpacity={0.85}
                    >
                      <View style={styles.cardHeader}>
                        <Text style={styles.cardTitle}>{program.name}</Text>
                        <Text style={styles.durationBadge}>
                          ~{program.estimatedDurationMin} min
                        </Text>
                      </View>
                      <Text style={styles.cardMeta}>
                        {program.difficulty} · {program.equipment} ·{' '}
                        {program.exercises.length} blocks
                      </Text>
                      <Text style={styles.cardDesc}>{program.description}</Text>
                    </TouchableOpacity>

                    {isExpanded ? (
                      <View style={styles.previewBox}>
                        {program.exercises.map((ex, idx) => (
                          <Text key={ex.id} style={styles.previewRow}>
                            {idx + 1}. {ex.displayName} — {ex.targetSets}×
                            {ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                              ? `${ex.targetHoldDurationSec}s hold`
                              : `${ex.targetRepsPerSet} reps`}{' '}
                            · Rest {ex.restDurationSec}s
                          </Text>
                        ))}
                        <TouchableOpacity
                          style={styles.startBtn}
                          onPress={() => handleStart(program)}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel={`Start ${program.name}`}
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

          {/* Custom workout fallback */}
          <TouchableOpacity
            style={styles.customBtn}
            onPress={() => {
              onClose();
              onOpenCustomWorkout();
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Create a custom workout"
          >
            <Text style={styles.customBtnText}>+ Create Custom Workout</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    maxHeight: '88%',
    borderTopWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    color: '#90A4AE',
    fontSize: 11,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
  },
  closeBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  filterScroll: {
    maxHeight: 36,
    marginBottom: 10,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  filterPillActive: {
    borderColor: '#00E5FF',
    backgroundColor: 'rgba(0, 229, 255, 0.16)',
  },
  filterPillText: {
    color: '#CFD8DC',
    fontSize: 11,
    fontWeight: '600',
  },
  filterPillTextActive: {
    color: '#00E5FF',
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: 10,
    paddingBottom: 12,
  },
  emptyText: {
    color: '#B0BEC5',
    textAlign: 'center',
    paddingVertical: 20,
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  durationBadge: {
    color: '#00E676',
    fontSize: 11,
    fontWeight: '700',
  },
  cardMeta: {
    color: '#00E5FF',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  cardDesc: {
    color: '#CFD8DC',
    fontSize: 12,
    marginTop: 4,
  },
  previewBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    gap: 4,
  },
  previewRow: {
    color: '#ECEFF1',
    fontSize: 12,
  },
  startBtn: {
    marginTop: 10,
    backgroundColor: '#00E676',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  startBtnText: {
    color: '#091A10',
    fontWeight: '800',
    fontSize: 13,
  },
  customBtn: {
    marginTop: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  customBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
