import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import type { TrainingDay } from '../types/profile';
import {
  PlanDayStatus,
  type RecommendedWorkout,
  type WeeklyTrainingPlan,
} from '../recommendations/recommendationTypes';

interface WeeklyPlanCardProps {
  plan: WeeklyTrainingPlan;
  alternatives?: readonly RecommendedWorkout[];
  onRegeneratePlan?: () => void;
  onSubstituteDay?: (day: TrainingDay, programId: string) => void;
}

export const WeeklyPlanCard: React.FC<WeeklyPlanCardProps> = ({
  plan,
  alternatives = [],
  onRegeneratePlan,
  onSubstituteDay,
}) => {
  const nextAlt = alternatives[0] ?? null;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.heading}>Weekly Training Plan</Text>
          <Text style={styles.sub}>
            {plan.completedCount}/{plan.scheduledCount} completed · Week of{' '}
            {plan.weekStartIso}
            {plan.missedCount > 0 ? ` · ${plan.missedCount} missed` : ''}
          </Text>
        </View>
        {onRegeneratePlan ? (
          <TouchableOpacity onPress={onRegeneratePlan} style={styles.regenBtn}>
            <Text style={styles.regenText}>Regenerate</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.daysList}>
        {plan.days.map((slot) => {
          const isCompleted = slot.status === PlanDayStatus.COMPLETED;
          const isMissed = slot.status === PlanDayStatus.MISSED;
          const isRest = slot.isRestDay;

          return (
            <View key={slot.day} style={styles.dayRow}>
              <View
                style={[
                  styles.dayBadge,
                  isCompleted && styles.dayBadgeDone,
                  isMissed && styles.dayBadgeMissed,
                ]}
              >
                <Text
                  style={[
                    styles.dayCode,
                    isCompleted && styles.dayCodeDone,
                  ]}
                >
                  {slot.day}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.dayTitle}>
                  {isRest
                    ? 'Rest Day'
                    : (slot.programName ?? 'Compatible Workout')}
                </Text>
                <Text style={styles.dayMeta}>
                  {isCompleted
                    ? 'Completed'
                    : isMissed
                      ? 'Missed (no volume added to future days)'
                      : isRest
                        ? 'Recovery & mobility'
                        : `~${slot.estimatedDurationMin} min${slot.isManualSubstitution ? ' · Substituted' : ''}`}
                </Text>
              </View>
              {!isRest &&
              !isCompleted &&
              nextAlt &&
              onSubstituteDay &&
              nextAlt.program.id !== slot.programId ? (
                <TouchableOpacity
                  style={styles.swapBtn}
                  onPress={() => onSubstituteDay(slot.day, nextAlt.program.id)}
                >
                  <Text style={styles.swapText}>Swap</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
      </View>

      <Text style={styles.coverageNote}>{plan.coverageNote}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  heading: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '700',
  },
  sub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 2,
  },
  regenBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.bgElevated,
  },
  regenText: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '700',
  },
  daysList: {
    gap: 8,
    marginTop: 4,
  },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 4,
  },
  dayBadge: {
    width: 42,
    height: 28,
    borderRadius: Radius.sm,
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBadgeDone: {
    backgroundColor: Colors.accentLimeSoft,
    borderColor: Colors.accentLime,
  },
  dayBadgeMissed: {
    borderColor: Colors.statusWarning,
  },
  dayCode: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
    fontWeight: '800',
  },
  dayCodeDone: {
    color: Colors.accentLime,
  },
  dayTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  dayMeta: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
  },
  swapBtn: {
    minHeight: TouchTarget.minHeight - 12,
    paddingHorizontal: 10,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapText: {
    color: Colors.textPrimary,
    fontSize: Typography.microSize,
    fontWeight: '700',
  },
  coverageNote: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 15,
    marginTop: 4,
  },
});
