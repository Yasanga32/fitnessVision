import React, { useMemo, useState } from 'react';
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
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import {
  ExerciseTrackingMode,
  type ExerciseTypeId,
} from '../types/exercise';
import { ProgramDifficulty, ProgramEquipment } from '../types/program';
import {
  filterExerciseLibrary,
  type ExerciseLibraryEntry,
  type ExerciseMuscleGroupCategory,
} from '../exercises/exerciseLibraryCatalog';
import { ExerciseDemonstrationView } from './ExerciseDemonstrationView';

interface ExerciseLibraryModalProps {
  visible: boolean;
  onClose: () => void;
  onStartTrackingExercise: (exerciseId: ExerciseTypeId) => void;
}

export const ExerciseLibraryModal: React.FC<ExerciseLibraryModalProps> = ({
  visible,
  onClose,
  onStartTrackingExercise,
}) => {
  const [query, setQuery] = useState('');
  const [equipment, setEquipment] = useState<ProgramEquipment | 'ALL'>('ALL');
  const [muscleGroup, setMuscleGroup] = useState<
    ExerciseMuscleGroupCategory | 'ALL'
  >('ALL');
  const [experience, setExperience] = useState<ProgramDifficulty | 'ALL'>('ALL');
  const [selected, setSelected] = useState<ExerciseLibraryEntry | null>(null);

  const results = useMemo(
    () =>
      filterExerciseLibrary({
        query,
        equipment,
        muscleGroupCategory: muscleGroup,
        experienceLevel: experience,
      }),
    [query, equipment, muscleGroup, experience],
  );

  const handleStart = (entry: ExerciseLibraryEntry) => {
    setSelected(null);
    onClose();
    onStartTrackingExercise(entry.exerciseId);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (selected) {
          setSelected(null);
        } else {
          onClose();
        }
      }}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>
                {selected ? selected.name : 'Exercise Library (10)'}
              </Text>
              <Text style={styles.subtitle}>
                {selected
                  ? selected.supportedVariation
                  : 'All 10 implemented home-workout trackers'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => (selected ? setSelected(null) : onClose())}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={selected ? 'Back to library' : 'Close library'}
            >
              <Text style={styles.closeBtnText}>{selected ? '← Back' : '✕'}</Text>
            </TouchableOpacity>
          </View>

          {selected ? (
            <ScrollView contentContainerStyle={styles.detailContent}>
              {/* Exercise Demonstration Media Presenter (STEP 7.10) */}
              <ExerciseDemonstrationView exerciseId={selected.exerciseId} />

              <View style={styles.metaRow}>
                <Text style={styles.metaChip}>{selected.equipment}</Text>
                <Text style={styles.metaChip}>
                  {selected.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                    ? 'TIMED HOLD'
                    : 'REPETITIONS'}
                </Text>
                <Text style={styles.metaChip}>
                  View: {selected.preferredCameraViews.join(' / ')}
                </Text>
              </View>

              <Text style={styles.sectionHeading}>Target Muscle Groups</Text>
              <Text style={styles.bodyText}>
                {selected.targetMuscleGroups.join(' · ')}
              </Text>

              {selected.supportedSides.length > 0 ? (
                <>
                  <Text style={styles.sectionHeading}>Anatomical Side</Text>
                  <Text style={styles.bodyText}>
                    Explicit Left / Right side selection supported.
                  </Text>
                </>
              ) : null}

              <Text style={styles.sectionHeading}>
                Instructions (Provisional)
              </Text>
              {selected.instructions.map((line, i) => (
                <Text key={i} style={styles.bodyText}>
                  {i + 1}. {line}
                </Text>
              ))}

              <Text style={styles.sectionHeading}>Camera Positioning</Text>
              <Text style={styles.bodyText}>
                {selected.cameraPositioningSummary}
              </Text>

              <TouchableOpacity
                style={styles.startBtn}
                onPress={() => handleStart(selected)}
                activeOpacity={0.85}
              >
                <Text style={styles.startBtnText}>Start AI Tracking</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : (
            <>
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search exercises or muscle groups..."
                placeholderTextColor={Colors.textMuted}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {(['ALL', ProgramEquipment.BODYWEIGHT, ProgramEquipment.DUMBBELLS] as const).map(
                  (eq) => {
                    const active = equipment === eq;
                    return (
                      <TouchableOpacity
                        key={eq}
                        style={[styles.pill, active && styles.pillActive]}
                        onPress={() => setEquipment(eq)}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            active && styles.pillTextActive,
                          ]}
                        >
                          {eq}
                        </Text>
                      </TouchableOpacity>
                    );
                  },
                )}
                {(
                  [
                    ['LEGS_GLUTES', 'Legs & Glutes'],
                    ['UPPER_BODY', 'Upper Body'],
                    ['CORE', 'Core'],
                    ['FULL_BODY', 'Full Body'],
                  ] as const
                ).map(([mg, label]) => {
                  const active = muscleGroup === mg;
                  return (
                    <TouchableOpacity
                      key={mg}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() =>
                        setMuscleGroup((prev) => (prev === mg ? 'ALL' : mg))
                      }
                    >
                      <Text
                        style={[
                          styles.pillText,
                          active && styles.pillTextActive,
                        ]}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {([ProgramDifficulty.BEGINNER, ProgramDifficulty.INTERMEDIATE] as const).map(
                  (lvl) => {
                    const active = experience === lvl;
                    return (
                      <TouchableOpacity
                        key={lvl}
                        style={[styles.pill, active && styles.pillActive]}
                        onPress={() =>
                          setExperience((prev) => (prev === lvl ? 'ALL' : lvl))
                        }
                      >
                        <Text
                          style={[
                            styles.pillText,
                            active && styles.pillTextActive,
                          ]}
                        >
                          {lvl}
                        </Text>
                      </TouchableOpacity>
                    );
                  },
                )}
              </ScrollView>
              <ScrollView contentContainerStyle={styles.listContent}>
                {results.length === 0 ? (
                  <View style={styles.demoPlaceholder}>
                    <Text style={styles.demoTitle}>No matching exercises</Text>
                    <Text style={styles.demoSub}>
                      Try another exercise name, muscle group, or switch equipment
                      filter to ALL.
                    </Text>
                  </View>
                ) : (
                  results.map((entry) => (
                    <TouchableOpacity
                      key={entry.exerciseId}
                      style={styles.entryCard}
                      onPress={() => setSelected(entry)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`${entry.name}, ${entry.supportedVariation}, ${entry.equipment}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entryTitle}>{entry.name}</Text>
                        <Text style={styles.entrySub}>
                          {entry.supportedVariation} · {entry.equipment}
                        </Text>
                      </View>
                      <Text style={styles.chevron}>Details →</Text>
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.bgElevated,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.lg,
    maxHeight: '88%',
    borderTopWidth: 1,
    borderColor: Colors.borderStrong,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.md,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: 19,
    fontWeight: '800',
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  closeBtn: {
    minHeight: TouchTarget.minHeight,
    minWidth: TouchTarget.minWidth,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: Spacing.sm,
  },
  closeBtnText: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  searchInput: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    marginBottom: Spacing.sm,
  },
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  pill: {
    minHeight: TouchTarget.minHeight - 6,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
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
    fontWeight: '700',
  },
  listContent: {
    gap: Spacing.sm,
    paddingBottom: Spacing.lg,
  },
  entryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  entryTitle: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  entrySub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  chevron: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  detailContent: {
    gap: Spacing.sm,
    paddingBottom: Spacing.lg,
  },
  demoPlaceholder: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    gap: 4,
  },
  demoTag: {
    color: Colors.statusWarning,
    fontSize: Typography.microSize,
    fontWeight: '800',
  },
  demoTitle: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  demoSub: {
    color: Colors.textMuted,
    fontSize: Typography.captionSize,
    textAlign: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  metaChip: {
    backgroundColor: Colors.bgCard,
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  sectionHeading: {
    color: Colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    marginTop: Spacing.sm,
  },
  bodyText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 19,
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
});
