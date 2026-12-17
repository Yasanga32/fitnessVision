import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AnatomicalSide,
  ExerciseTrackingMode,
  type ExerciseDefinition,
  type ExerciseTypeId,
} from '../types/exercise';
import {
  DEFAULT_WORKOUT_EXERCISE_TARGETS,
  type WorkoutExerciseConfiguration,
} from '../types/workout';
import type { CreateWorkoutOptions } from '../workouts/workoutSessionManager';

interface WorkoutSetupModalProps {
  visible: boolean;
  availableExercises: readonly ExerciseDefinition<any, any, any>[];
  onClose: () => void;
  onStartWorkout: (options: CreateWorkoutOptions) => void;
}

interface DraftExerciseItem {
  key: string;
  exerciseId: ExerciseTypeId;
  displayName: string;
  trackingMode: ExerciseTrackingMode;
  supportedSides: readonly AnatomicalSide[];
  selectedSide: AnatomicalSide | null;
  targetSets: number;
  targetRepsPerSet: number;
  targetHoldDurationSec: number;
  restDurationSec: number;
}

/**
 * Modal for configuring a multi-exercise workout session (name, exercise list,
 * editable target sets/reps/rest, and optional anatomical side) before starting.
 */
export const WorkoutSetupModal: React.FC<WorkoutSetupModalProps> = ({
  visible,
  availableExercises,
  onClose,
  onStartWorkout,
}) => {
  const [workoutName, setWorkoutName] = useState<string>('Quick Workout');
  const [draftItems, setDraftItems] = useState<DraftExerciseItem[]>(() => {
    const first = availableExercises[0];
    if (!first) return [];
    const sides = first.armConfiguration?.supportedArms ?? [];
    return [
      {
        key: `draft_1`,
        exerciseId: first.id,
        displayName: first.displayName,
        trackingMode: first.trackingMode ?? ExerciseTrackingMode.REPETITIONS,
        supportedSides: sides,
        selectedSide:
          sides.length > 0
            ? (first.armConfiguration?.defaultArm ?? sides[0])
            : null,
        targetSets: DEFAULT_WORKOUT_EXERCISE_TARGETS.targetSets,
        targetRepsPerSet: DEFAULT_WORKOUT_EXERCISE_TARGETS.targetRepsPerSet,
        targetHoldDurationSec: DEFAULT_WORKOUT_EXERCISE_TARGETS.targetHoldDurationSec,
        restDurationSec: DEFAULT_WORKOUT_EXERCISE_TARGETS.restDurationSec,
      },
    ];
  });

  const addDraftExercise = (def: ExerciseDefinition<any, any, any>) => {
    const sides = def.armConfiguration?.supportedArms ?? [];
    setDraftItems((prev) => [
      ...prev,
      {
        key: `draft_${Date.now()}_${prev.length + 1}`,
        exerciseId: def.id,
        displayName: def.displayName,
        trackingMode: def.trackingMode ?? ExerciseTrackingMode.REPETITIONS,
        supportedSides: sides,
        selectedSide:
          sides.length > 0
            ? (def.armConfiguration?.defaultArm ?? sides[0])
            : null,
        targetSets: DEFAULT_WORKOUT_EXERCISE_TARGETS.targetSets,
        targetRepsPerSet: DEFAULT_WORKOUT_EXERCISE_TARGETS.targetRepsPerSet,
        targetHoldDurationSec: DEFAULT_WORKOUT_EXERCISE_TARGETS.targetHoldDurationSec,
        restDurationSec: DEFAULT_WORKOUT_EXERCISE_TARGETS.restDurationSec,
      },
    ]);
  };

  const removeDraftExercise = (key: string) => {
    setDraftItems((prev) => prev.filter((item) => item.key !== key));
  };

  const adjustItem = (
    key: string,
    field: 'targetSets' | 'targetRepsPerSet' | 'targetHoldDurationSec' | 'restDurationSec',
    delta: number,
    min: number,
  ) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? { ...item, [field]: Math.max(min, item[field] + delta) }
          : item,
      ),
    );
  };

  const setItemSide = (key: string, side: AnatomicalSide) => {
    setDraftItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, selectedSide: side } : item)),
    );
  };

  const handleConfirmStart = () => {
    if (draftItems.length === 0) return;
    const exercises: WorkoutExerciseConfiguration[] = draftItems.map((item) => ({
      exerciseId: item.exerciseId,
      displayName: item.displayName,
      trackingMode: item.trackingMode,
      targetSets: item.targetSets,
      targetRepsPerSet: item.targetRepsPerSet,
      targetHoldDurationSec: item.targetHoldDurationSec,
      restDurationSec: item.restDurationSec,
      selectedSide: item.selectedSide,
    }));
    onStartWorkout({
      name: workoutName.trim() || 'Workout Session',
      exercises,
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
            <Text style={styles.title}>New Workout Session</Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close workout setup"
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.helperNote}>
            Editable default targets — adjust sets, reps, and rest to your preference.
          </Text>

          <Text style={styles.label}>Workout Name</Text>
          <TextInput
            style={styles.input}
            value={workoutName}
            onChangeText={setWorkoutName}
            placeholder="Workout Session"
            placeholderTextColor="#757575"
          />

          <Text style={styles.label}>Add Exercise</Text>
          <View style={styles.addRow}>
            {availableExercises.map((def) => (
              <TouchableOpacity
                key={def.id}
                style={styles.addChip}
                onPress={() => addDraftExercise(def)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`Add ${def.displayName}`}
              >
                <Text style={styles.addChipText}>+ {def.displayName}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {draftItems.length === 0 ? (
              <Text style={styles.emptyText}>
                Tap an exercise above to add it to this workout.
              </Text>
            ) : (
              draftItems.map((item, idx) => (
                <View key={item.key} style={styles.exerciseCard}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle}>
                      {idx + 1}. {item.displayName}
                    </Text>
                    <TouchableOpacity
                      onPress={() => removeDraftExercise(item.key)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${item.displayName}`}
                    >
                      <Text style={styles.removeText}>Remove</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.stepperRow}>
                    <View style={styles.stepperBlock}>
                      <Text style={styles.stepperLabel}>Sets</Text>
                      <View style={styles.stepperControls}>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() => adjustItem(item.key, 'targetSets', -1, 1)}
                        >
                          <Text style={styles.stepBtnText}>-</Text>
                        </TouchableOpacity>
                        <Text style={styles.stepValue}>{item.targetSets}</Text>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() => adjustItem(item.key, 'targetSets', 1, 1)}
                        >
                          <Text style={styles.stepBtnText}>+</Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    {item.trackingMode === ExerciseTrackingMode.HOLD_DURATION ? (
                      <View style={styles.stepperBlock}>
                        <Text style={styles.stepperLabel}>Hold (s)</Text>
                        <View style={styles.stepperControls}>
                          <TouchableOpacity
                            style={styles.stepBtn}
                            onPress={() =>
                              adjustItem(item.key, 'targetHoldDurationSec', -5, 5)
                            }
                          >
                            <Text style={styles.stepBtnText}>-</Text>
                          </TouchableOpacity>
                          <Text style={styles.stepValue}>
                            {item.targetHoldDurationSec}
                          </Text>
                          <TouchableOpacity
                            style={styles.stepBtn}
                            onPress={() =>
                              adjustItem(item.key, 'targetHoldDurationSec', 5, 5)
                            }
                          >
                            <Text style={styles.stepBtnText}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.stepperBlock}>
                        <Text style={styles.stepperLabel}>Target Reps</Text>
                        <View style={styles.stepperControls}>
                          <TouchableOpacity
                            style={styles.stepBtn}
                            onPress={() =>
                              adjustItem(item.key, 'targetRepsPerSet', -1, 1)
                            }
                          >
                            <Text style={styles.stepBtnText}>-</Text>
                          </TouchableOpacity>
                          <Text style={styles.stepValue}>{item.targetRepsPerSet}</Text>
                          <TouchableOpacity
                            style={styles.stepBtn}
                            onPress={() =>
                              adjustItem(item.key, 'targetRepsPerSet', 1, 1)
                            }
                          >
                            <Text style={styles.stepBtnText}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}

                    <View style={styles.stepperBlock}>
                      <Text style={styles.stepperLabel}>Rest (s)</Text>
                      <View style={styles.stepperControls}>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() => adjustItem(item.key, 'restDurationSec', -15, 0)}
                        >
                          <Text style={styles.stepBtnText}>-</Text>
                        </TouchableOpacity>
                        <Text style={styles.stepValue}>{item.restDurationSec}</Text>
                        <TouchableOpacity
                          style={styles.stepBtn}
                          onPress={() => adjustItem(item.key, 'restDurationSec', 15, 0)}
                        >
                          <Text style={styles.stepBtnText}>+</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>

                  {item.supportedSides.length > 0 ? (
                    <View style={styles.sideRow}>
                      <Text style={styles.sideLabel}>Tracking Side:</Text>
                      {item.supportedSides.map((side) => (
                        <TouchableOpacity
                          key={side}
                          style={[
                            styles.sideChip,
                            item.selectedSide === side && styles.sideChipActive,
                          ]}
                          onPress={() => setItemSide(item.key, side)}
                        >
                          <Text
                            style={[
                              styles.sideChipText,
                              item.selectedSide === side && styles.sideChipTextActive,
                            ]}
                          >
                            {side}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </ScrollView>

          <TouchableOpacity
            style={[
              styles.startButton,
              draftItems.length === 0 && styles.startButtonDisabled,
            ]}
            disabled={draftItems.length === 0}
            onPress={handleConfirmStart}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Start configured workout"
          >
            <Text style={styles.startButtonText}>
              Start Workout ({draftItems.length}{' '}
              {draftItems.length === 1 ? 'Exercise' : 'Exercises'})
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    maxHeight: '88%',
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  closeBtn: {
    padding: 8,
  },
  closeBtnText: {
    fontSize: 16,
    color: '#BDBDBD',
    fontWeight: '700',
  },
  helperNote: {
    fontSize: 11,
    color: '#9E9E9E',
    marginTop: 4,
    marginBottom: 10,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B0BEC5',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  input: {
    backgroundColor: '#222222',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#FFFFFF',
    fontSize: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    marginBottom: 12,
  },
  addRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  addChip: {
    backgroundColor: 'rgba(0, 229, 255, 0.14)',
    borderWidth: 1,
    borderColor: '#00E5FF',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  addChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#00E5FF',
  },
  list: {
    maxHeight: 300,
    marginBottom: 12,
  },
  listContent: {
    gap: 10,
    paddingBottom: 6,
  },
  emptyText: {
    color: '#8E8E8E',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  exerciseCard: {
    backgroundColor: '#202020',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  removeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FF8A80',
  },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepperBlock: {
    flex: 1,
    alignItems: 'center',
  },
  stepperLabel: {
    fontSize: 10,
    color: '#9E9E9E',
    marginBottom: 4,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#2C2C2C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  stepValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    minWidth: 24,
    textAlign: 'center',
  },
  sideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  sideLabel: {
    fontSize: 11,
    color: '#BDBDBD',
  },
  sideChip: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#2C2C2C',
  },
  sideChipActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.2)',
    borderWidth: 1,
    borderColor: '#00E5FF',
  },
  sideChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9E9E9E',
  },
  sideChipTextActive: {
    color: '#FFFFFF',
  },
  startButton: {
    backgroundColor: '#00E5FF',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  startButtonDisabled: {
    opacity: 0.4,
  },
  startButtonText: {
    color: '#0D0D0D',
    fontSize: 15,
    fontWeight: '700',
  },
});
