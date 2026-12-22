import React from 'react';
import {
  Modal,
  SafeAreaView,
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
import { ExerciseTrackingMode, type ExerciseTypeId } from '../types/exercise';
import { getExerciseLibraryEntry } from '../exercises/exerciseLibraryCatalog';
import { ExerciseDemonstrationView } from './ExerciseDemonstrationView';
import { FVButton } from './ui/DesignSystemPrimitives';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';

interface ExerciseDetailModalProps {
  exerciseId: ExerciseTypeId | null;
  onClose: () => void;
  onStartAITracking: (exerciseId: ExerciseTypeId) => void;
}

/**
 * Reusable Exercise Detail Screen for all 10 supported exercises
 * (STEP 7.10.2–7.10.3, Section 5).
 */
export const ExerciseDetailModal: React.FC<ExerciseDetailModalProps> = ({
  exerciseId,
  onClose,
  onStartAITracking,
}) => {
  const entry = exerciseId ? getExerciseLibraryEntry(exerciseId) : null;
  if (!entry) return null;

  return (
    <Modal
      visible={true}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{entry.name}</Text>
            <Text style={styles.subtitle}>{entry.supportedVariation}</Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close exercise details"
          >
            <FitnessVisionIcon name="close" size="md" color={Colors.accentLime} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <ExerciseDemonstrationView exerciseId={entry.exerciseId} />

          <View style={styles.chipRow}>
            <Text style={styles.chip}>{entry.equipment}</Text>
            <Text style={styles.chip}>{entry.experienceLevel}</Text>
            <Text style={styles.chip}>
              {entry.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                ? 'TIMED HOLD'
                : 'REPETITIONS'}
            </Text>
            <Text style={styles.chip}>
              AI TRACKING READY · {entry.preferredCameraViews.join(' / ')}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.heading}>Target Muscle Groups</Text>
            <Text style={styles.text}>{entry.targetMuscleGroups.join(' · ')}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.heading}>Provisional Instructions</Text>
            {entry.instructions.map((step, idx) => (
              <Text key={idx} style={styles.text}>
                {idx + 1}. {step}
              </Text>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.heading}>Camera Positioning Guidance</Text>
            <Text style={styles.text}>{entry.cameraPositioningSummary}</Text>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <FVButton
            label="Start AI Tracking"
            variant="primary"
            onPress={() => onStartAITracking(entry.exerciseId)}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.lg,
    borderBottomWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '800',
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  closeBtn: {
    minWidth: TouchTarget.minWidth,
    minHeight: TouchTarget.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  chip: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 6,
  },
  heading: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  text: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 19,
  },
  footer: {
    padding: Spacing.lg,
    borderTopWidth: 1,
    borderColor: Colors.borderSubtle,
    backgroundColor: Colors.bgElevated,
  },
});
