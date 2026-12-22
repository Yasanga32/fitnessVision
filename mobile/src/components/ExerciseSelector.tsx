import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../theme/designSystem';
import type { ExerciseTypeId } from '../types/exercise';
import type { ExerciseSelectorOption } from '../utils/exerciseDashboardPresentation';
import { getExerciseIconName } from '../icons/iconRegistry';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';

interface ExerciseSelectorProps {
  options: readonly ExerciseSelectorOption[];
  onSelectExercise: (exerciseId: ExerciseTypeId) => void;
  disabled?: boolean;
  disabledHint?: string;
}

/**
 * Compact horizontal exercise selector driven directly by `ExerciseRegistry`
 * definitions. Preserves the active camera preview without remounting.
 */
export const ExerciseSelector: React.FC<ExerciseSelectorProps> = ({
  options,
  onSelectExercise,
  disabled = false,
  disabledHint,
}) => {
  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillRow}
        accessibilityRole="tablist"
      >
        {options.map((opt) => {
          const isDisabled = disabled || opt.disabled;
          return (
            <TouchableOpacity
              key={opt.id}
              style={[
                styles.optionButton,
                opt.isActive && styles.optionButtonActive,
                isDisabled && styles.optionButtonDisabled,
              ]}
              onPress={() => {
                if (!isDisabled) {
                  onSelectExercise(opt.id);
                }
              }}
              disabled={isDisabled}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={opt.accessibilityLabel}
              accessibilityState={{
                selected: opt.isActive,
                disabled: isDisabled,
              }}
            >
              <FitnessVisionIcon
                name={getExerciseIconName(opt.id)}
                size="sm"
                color={
                  opt.isActive
                    ? Colors.accentLime
                    : isDisabled
                      ? Colors.textMuted
                      : Colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.optionLabel,
                  opt.isActive && styles.optionLabelActive,
                  isDisabled && styles.optionLabelDisabled,
                ]}
                numberOfLines={1}
              >
                {opt.displayName}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <Text style={styles.sessionHint}>
        {disabled && disabledHint
          ? disabledHint
          : 'Switching exercises starts a new session'}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    marginTop: 6,
  },
  pillRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(18, 18, 18, 0.85)',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    gap: 6,
  },
  optionButton: {
    minWidth: 96,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionButtonActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.16)',
    borderColor: '#00E5FF',
  },
  optionButtonDisabled: {
    opacity: 0.4,
  },
  optionIcon: {
    fontSize: 13,
    marginRight: 5,
  },
  optionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#BDBDBD',
    letterSpacing: 0.2,
  },
  optionLabelActive: {
    color: '#FFFFFF',
  },
  optionLabelDisabled: {
    color: '#757575',
  },
  sessionHint: {
    fontSize: 9.5,
    color: 'rgba(224, 224, 224, 0.72)',
    textAlign: 'center',
    marginTop: 3,
    letterSpacing: 0.2,
  },
});
