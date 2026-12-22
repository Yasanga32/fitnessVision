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
import type { DailyWorkoutPreview } from '../programs/programTypes';
import { FVButton } from './ui/DesignSystemPrimitives';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';
import { ExerciseDemonstrationView } from './ExerciseDemonstrationView';

interface DailyWorkoutPreviewModalProps {
  preview: DailyWorkoutPreview | null;
  onClose: () => void;
  onStartWorkout: (preview: DailyWorkoutPreview) => void;
  onInspectExercise?: (exerciseId: ExerciseTypeId) => void;
}

/**
 * Daily Workout Preview Modal (STEP 7.10.1, Req 8).
 * Displays exercise order, sets, repetitions or hold duration, equipment,
 * camera view requirements, provisional prescription notice, and placeholder tag.
 */
export const DailyWorkoutPreviewModal: React.FC<
  DailyWorkoutPreviewModalProps
> = ({ preview, onClose, onStartWorkout, onInspectExercise }) => {
  if (!preview) return null;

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
            <Text style={styles.title}>{preview.title}</Text>
            <Text style={styles.subtitle}>
              {preview.programName}
              {preview.dayNumber ? ` · Day ${preview.dayNumber}` : ''} ·{' '}
              {preview.dateIso}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close workout preview"
          >
            <FitnessVisionIcon name="close" size="md" color={Colors.accentLime} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {/* Media Placeholder Card */}
          <View style={styles.placeholderBox}>
            <Text style={styles.placeholderTag}>MEDIA PLACEHOLDER</Text>
            <Text style={styles.placeholderTitle}>
              {preview.mediaPlaceholderNote}
            </Text>
            <Text style={styles.placeholderSub}>
              Provisional workout prescription · Uses supported camera-tracked
              exercises only.
            </Text>
          </View>

          {/* Key Metadata Chips */}
          <View style={styles.metaRow}>
            <Text style={styles.chip}>
              {preview.exercises.length} exercises
            </Text>
            <Text style={styles.chip}>~{preview.estimatedDurationMin} min</Text>
            <Text style={styles.chip}>{preview.equipment}</Text>
            <Text style={styles.chip}>
              AI Tracking: {preview.cameraViewsSummary.join(' / ') || 'SIDE / FRONT'}
            </Text>
          </View>

          {/* Ordered Exercises */}
          <Text style={styles.sectionTitle}>
            Exercise Order ({preview.exercises.length} blocks)
          </Text>
          {preview.exercises.map((ex, idx) => (
            <View key={ex.id} style={styles.exCard}>
              <View style={styles.exHeader}>
                <Text style={styles.exTitle}>
                  {idx + 1}. {ex.displayName}
                  {ex.selectedSide ? ` (${ex.selectedSide})` : ''}
                </Text>
                <Text style={styles.exTarget}>
                  {ex.targetSets}×
                  {ex.trackingMode === ExerciseTrackingMode.HOLD_DURATION
                    ? `${ex.targetHoldDurationSec}s hold`
                    : `${ex.targetRepsPerSet} reps`}
                </Text>
              </View>
              <ExerciseDemonstrationView exerciseId={ex.exerciseId} compact />
              <Text style={styles.exMeta}>
                Equipment: {ex.requiredEquipment} · Rest: {ex.restDurationSec}s ·
                Camera: {ex.preferredCameraViews.join(' / ')}
              </Text>
              {onInspectExercise ? (
                <TouchableOpacity
                  onPress={() => onInspectExercise(ex.exerciseId)}
                  style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
                  accessibilityRole="button"
                  accessibilityLabel={`View details for ${ex.displayName}`}
                >
                  <Text style={styles.exTarget}>Exercise Details →</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
        </ScrollView>

        <View style={styles.footer}>
          <FVButton
            label="Start Camera-Tracked Workout"
            variant="primary"
            onPress={() => onStartWorkout(preview)}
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
    minHeight: TouchTarget.minHeight,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
  },
  closeText: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  body: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  placeholderBox: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.borderStrong,
    gap: 4,
  },
  placeholderTag: {
    color: Colors.statusWarning,
    fontSize: Typography.microSize,
    fontWeight: '800',
  },
  placeholderTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  placeholderSub: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 16,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  chip: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '800',
    marginTop: Spacing.xs,
  },
  exCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 4,
  },
  exHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  exTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
    flex: 1,
  },
  exTarget: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '800',
  },
  exMeta: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
  },
  exInst: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 17,
  },
  footer: {
    padding: Spacing.lg,
    borderTopWidth: 1,
    borderColor: Colors.borderSubtle,
    backgroundColor: Colors.bgElevated,
  },
});
