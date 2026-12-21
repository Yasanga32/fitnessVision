import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '../theme/designSystem';
import type { ActivityCalendarMonth } from '../analytics/analyticsTypes';
import { formatDurationMs } from '../workouts/workoutFormatting';

interface ActivityCalendarCardProps {
  month: ActivityCalendarMonth;
  selectedDayKey: string | null;
  onSelectDay: (dayKey: string | null) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

export const ActivityCalendarCard: React.FC<ActivityCalendarCardProps> = ({
  month,
  selectedDayKey,
  onSelectDay,
  onPrevMonth,
  onNextMonth,
}) => {
  const selectedDay =
    selectedDayKey !== null
      ? month.days.find((d) => d.dayKey === selectedDayKey) ?? null
      : null;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={onPrevMonth} style={styles.navBtn}>
          <Text style={styles.navText}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.monthLabel}>{month.label}</Text>
        <TouchableOpacity onPress={onNextMonth} style={styles.navBtn}>
          <Text style={styles.navText}>›</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.weekHeaderRow}>
        {WEEKDAY_HEADERS.map((lbl, i) => (
          <Text key={`${lbl}_${i}`} style={styles.weekHeaderCell}>
            {lbl}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {month.days.map((day) => {
          const hasWorkouts = day.workoutsCount > 0;
          const isSelected = selectedDayKey === day.dayKey;
          return (
            <TouchableOpacity
              key={day.dayKey}
              style={[
                styles.dayCell,
                hasWorkouts && styles.dayCellActive,
                day.isToday && styles.dayCellToday,
                day.isMissedPlannedWorkout && styles.dayCellMissed,
                isSelected && styles.dayCellSelected,
                !day.isCurrentMonth && styles.dayCellOutside,
              ]}
              onPress={() =>
                onSelectDay(isSelected ? null : day.dayKey)
              }
            >
              <Text
                style={[
                  styles.dayNum,
                  hasWorkouts && styles.dayNumActive,
                  !day.isCurrentMonth && styles.dayNumOutside,
                ]}
              >
                {day.dayOfMonth}
              </Text>
              {day.workoutsCount > 1 ? (
                <Text style={styles.multiBadge}>{day.workoutsCount}×</Text>
              ) : day.isPlannedRestDay && !hasWorkouts ? (
                <Text style={styles.restDot}>R</Text>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {selectedDay ? (
        <View style={styles.detailBox}>
          <Text style={styles.detailTitle}>{selectedDay.dayKey}</Text>
          {selectedDay.workouts.length === 0 ? (
            <Text style={styles.detailSub}>
              {selectedDay.isPlannedRestDay
                ? 'Planned rest day.'
                : selectedDay.isMissedPlannedWorkout
                  ? 'Missed planned training day.'
                  : 'No completed workouts recorded on this day.'}
            </Text>
          ) : (
            selectedDay.workouts.map((w) => (
              <Text key={w.id} style={styles.detailSub}>
                • {w.summary.programName ?? w.summary.name} ·{' '}
                {w.summary.totalCompletedSets} sets · {w.summary.totalReps} reps ·{' '}
                {formatDurationMs(w.summary.totalElapsedMs)}
              </Text>
            ))
          )}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.sm,
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navText: {
    color: Colors.accentLime,
    fontSize: 18,
    fontWeight: '800',
  },
  monthLabel: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  weekHeaderRow: {
    flexDirection: 'row',
  },
  weekHeaderCell: {
    width: '14.28%',
    textAlign: 'center',
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayCellActive: {
    backgroundColor: Colors.accentLimeSoft,
    borderColor: Colors.accentLime,
  },
  dayCellToday: {
    borderColor: Colors.textPrimary,
  },
  dayCellMissed: {
    borderColor: Colors.statusWarning,
  },
  dayCellSelected: {
    borderWidth: 2,
    borderColor: Colors.accentLime,
  },
  dayCellOutside: {
    opacity: 0.35,
  },
  dayNum: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    fontWeight: '600',
  },
  dayNumActive: {
    color: Colors.accentLime,
    fontWeight: '800',
  },
  dayNumOutside: {
    color: Colors.textMuted,
  },
  multiBadge: {
    color: Colors.accentLime,
    fontSize: 8,
    fontWeight: '800',
  },
  restDot: {
    color: Colors.textMuted,
    fontSize: 8,
    fontWeight: '700',
  },
  detailBox: {
    marginTop: 4,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    gap: 4,
  },
  detailTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  detailSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
});
