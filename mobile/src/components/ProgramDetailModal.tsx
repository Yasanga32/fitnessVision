import React, { useMemo, useState } from 'react';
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
import { PROGRAM_GOAL_CATEGORIES } from '../programs/goalBasedPrograms';
import {
  addDaysToIso,
  buildProgramJourneyWeeks,
  computeProgramProgress,
} from '../programs/programEngine';
import type {
  MultiWeekTrainingProgram,
  ProgramEnrollment,
} from '../programs/programTypes';
import { FVButton, FVProgressBar } from './ui/DesignSystemPrimitives';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';

interface ProgramDetailModalProps {
  program: MultiWeekTrainingProgram | null;
  activeEnrollment: ProgramEnrollment | null;
  onClose: () => void;
  onEnroll: (programId: string) => void;
  onSelectWorkoutDay: (
    program: MultiWeekTrainingProgram,
    dayNumber: number,
    dateIso: string,
  ) => void;
  onRescheduleDay?: (dayNumber: number, targetDateIso: string) => void;
}

/**
 * Program Details & Multi-Week Training Journey Screen (STEP 7.10.2–7.10.3, Sec 2 & 3).
 * Displays cover artwork placeholder, goal objective, equipment, duration,
 * weekly-grouped 14/28-day journey (completed, current, upcoming, rest, missed,
 * rescheduled), completion progress, and Enroll / Continue / Reschedule actions.
 */
export const ProgramDetailModal: React.FC<ProgramDetailModalProps> = ({
  program,
  activeEnrollment,
  onClose,
  onEnroll,
  onSelectWorkoutDay,
  onRescheduleDay,
}) => {
  const [selectedWeek, setSelectedWeek] = useState<number>(1);

  const isEnrolled = Boolean(
    program && activeEnrollment?.programId === program.id,
  );
  const progress = useMemo(
    () =>
      program && isEnrolled && activeEnrollment
        ? computeProgramProgress({ program, enrollment: activeEnrollment })
        : null,
    [program, isEnrolled, activeEnrollment],
  );
  const weekGroups = useMemo(
    () =>
      program
        ? buildProgramJourneyWeeks({
            program,
            enrollment: isEnrolled ? activeEnrollment : null,
          })
        : [],
    [program, isEnrolled, activeEnrollment],
  );

  if (!program) return null;

  const categoryMeta = PROGRAM_GOAL_CATEGORIES.find(
    (c) => c.id === program.category,
  );
  const currentWeekGroup =
    weekGroups.find((g) => g.weekNumber === selectedWeek) ?? weekGroups[0];
  const todayIso = new Date().toISOString().slice(0, 10);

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
            <Text style={styles.title}>{program.name}</Text>
            <Text style={styles.subtitle}>
              {categoryMeta?.label ?? program.category} · {program.durationDays}{' '}
              Days
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close program details"
          >
            <FitnessVisionIcon name="close" size="md" color={Colors.accentLime} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {/* Cover Artwork Placeholder (clearly labeled) */}
          <View style={styles.coverCard}>
            <View style={styles.coverTopRow}>
              <FitnessVisionIcon name="target" size="md" color={Colors.accentLime} />
              <Text style={styles.coverTag}>COVER ARTWORK PLACEHOLDER</Text>
            </View>
            <Text style={styles.coverTitle}>{program.mediaPlaceholderLabel}</Text>
            <Text style={styles.coverSub}>{program.description}</Text>
            <View style={styles.metaRow}>
              <Text style={styles.metaChip}>{program.difficulty}</Text>
              <Text style={styles.metaChip}>{program.equipment}</Text>
              <Text style={styles.metaChip}>
                {program.workoutsPerWeek} workouts/wk
              </Text>
              <Text style={styles.metaChip}>
                ~{program.estimatedMinutesPerSession} min/session
              </Text>
            </View>
          </View>

          {/* Actual Completion Progress (when enrolled) */}
          {progress ? (
            <View style={styles.progressCard}>
              <View style={styles.progressTop}>
                <Text style={styles.sectionTitle}>Your Program Progress</Text>
                <Text style={styles.progressPct}>
                  {progress.completedWorkoutDays}/{progress.totalWorkoutDays}{' '}
                  workouts ({progress.completionPercent}%)
                </Text>
              </View>
              <FVProgressBar
                progressPercent={progress.completionPercent}
                accessibilityLabel={`Program completion ${progress.completionPercent} percent`}
              />
            </View>
          ) : null}

          {/* Weekly Grouping Tabs (Week 1..2 or Week 1..4) */}
          <Text style={styles.sectionTitle}>
            {program.durationDays}-Day Training Journey
          </Text>
          <View style={styles.weekRow}>
            {weekGroups.map((wg) => {
              const active = wg.weekNumber === currentWeekGroup?.weekNumber;
              return (
                <TouchableOpacity
                  key={wg.weekNumber}
                  style={[styles.weekPill, active && styles.weekPillActive]}
                  onPress={() => setSelectedWeek(wg.weekNumber)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text
                    style={[
                      styles.weekPillText,
                      active && styles.weekPillTextActive,
                    ]}
                  >
                    {wg.label}
                  </Text>
                  <Text style={styles.weekSub}>
                    {wg.completedCount}/{wg.totalWorkoutCount}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Days in Selected Week */}
          {currentWeekGroup?.days.map((day) => {
            const isWorkout = day.dayType === 'WORKOUT';
            const badgeColor =
              day.status === 'COMPLETED'
                ? Colors.accentLime
                : day.status === 'CURRENT'
                  ? Colors.statusInfo
                  : day.status === 'MISSED'
                    ? Colors.statusWarning
                    : day.status === 'RESCHEDULED'
                      ? Colors.statusInfo
                      : Colors.textMuted;

            return (
              <View key={day.dayNumber} style={styles.dayCard}>
                <View style={styles.dayHeader}>
                  <View style={styles.dayIconWrap}>
                    <FitnessVisionIcon
                      name={
                        day.status === 'COMPLETED'
                          ? 'check'
                          : isWorkout
                            ? 'dumbbell'
                            : 'shield'
                      }
                      size="sm"
                      color={badgeColor}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dayTitle}>
                      Day {day.dayNumber} · {day.title}
                    </Text>
                    <Text style={styles.daySub}>
                      {day.focusNote}
                      {day.scheduledDateIso ? ` · ${day.scheduledDateIso}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.statusBadge, { color: badgeColor }]}>
                    {day.status}
                  </Text>
                </View>

                {isWorkout ? (
                  <View style={styles.dayActions}>
                    <TouchableOpacity
                      style={styles.previewBtn}
                      onPress={() =>
                        onSelectWorkoutDay(
                          program,
                          day.dayNumber,
                          day.scheduledDateIso ?? todayIso,
                        )
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`Preview Day ${day.dayNumber} workout`}
                    >
                      <Text style={styles.previewBtnText}>Preview Workout</Text>
                    </TouchableOpacity>
                    {isEnrolled &&
                    day.status !== 'COMPLETED' &&
                    day.scheduledDateIso &&
                    onRescheduleDay ? (
                      <TouchableOpacity
                        style={styles.rescheduleBtn}
                        onPress={() =>
                          onRescheduleDay(
                            day.dayNumber,
                            addDaysToIso(day.scheduledDateIso!, 1),
                          )
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Reschedule Day ${day.dayNumber} by 1 day`}
                      >
                        <Text style={styles.rescheduleBtnText}>Move +1d</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}

          <Text style={styles.disclaimer}>
            Provisional development prescription pending qualified review. Uses
            supported camera-tracked exercises only. No calorie-burn or
            weight-loss guarantees.
          </Text>
        </ScrollView>

        <View style={styles.footer}>
          {isEnrolled && progress?.nextScheduledDay ? (
            <FVButton
              label={`Continue · Day ${progress.nextScheduledDay.dayNumber}`}
              variant="primary"
              onPress={() =>
                onSelectWorkoutDay(
                  program,
                  progress.nextScheduledDay!.dayNumber,
                  progress.nextScheduledDateIso ?? todayIso,
                )
              }
            />
          ) : (
            <FVButton
              label={
                isEnrolled
                  ? 'Program Completed · Re-Enroll'
                  : `Enroll in ${program.durationDays}-Day Program`
              }
              variant="primary"
              onPress={() => onEnroll(program.id)}
            />
          )}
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
  coverCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    gap: Spacing.sm,
  },
  coverTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  coverTag: {
    color: Colors.statusWarning,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  coverTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  coverSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  metaChip: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  progressCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.accentLime,
    gap: Spacing.sm,
  },
  progressTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressPct: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '800',
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '800',
  },
  weekRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  weekPill: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  weekPillActive: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  weekPillText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  weekPillTextActive: {
    color: Colors.accentLime,
    fontWeight: '800',
  },
  weekSub: {
    color: Colors.textMuted,
    fontSize: 10,
  },
  dayCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  dayIconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: Colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  daySub: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
  },
  statusBadge: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  dayActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  previewBtn: {
    flex: 1,
    minHeight: 38,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBtnText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  rescheduleBtn: {
    minHeight: 38,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rescheduleBtnText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    fontWeight: '600',
  },
  disclaimer: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 16,
  },
  footer: {
    padding: Spacing.lg,
    borderTopWidth: 1,
    borderColor: Colors.borderSubtle,
    backgroundColor: Colors.bgElevated,
  },
});
