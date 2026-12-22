import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import type { WeeklyCalendarDayCell } from '../programs/programTypes';
import { addDaysToIso } from '../programs/programEngine';
import { FVButton } from './ui/DesignSystemPrimitives';

interface WeeklyTrainingCalendarCardProps {
  days: readonly WeeklyCalendarDayCell[];
  onPreviewWorkout?: (cell: WeeklyCalendarDayCell) => void;
  onRescheduleDay?: (dayNumber: number, targetDateIso: string) => void;
}

/**
 * Interactive 7-Day Weekly Training Calendar for Home (STEP 7.10.1, Req 1 & 7).
 * Allows inspecting any day in the current week, viewing planned rest days or
 * recovery restrictions, opening the daily workout preview, or rescheduling an
 * upcoming workout by +1 day.
 */
export const WeeklyTrainingCalendarCard: React.FC<
  WeeklyTrainingCalendarCardProps
> = ({ days, onPreviewWorkout, onRescheduleDay }) => {
  const defaultSelected = useMemo(
    () => days.find((d) => d.isToday)?.dateIso ?? days[0]?.dateIso ?? null,
    [days],
  );
  const [selectedIso, setSelectedIso] = useState<string | null>(defaultSelected);

  const selectedCell =
    days.find((d) => d.dateIso === selectedIso) ??
    days.find((d) => d.isToday) ??
    days[0] ??
    null;

  if (days.length === 0) return null;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Weekly Training Calendar</Text>
        <Text style={styles.meta}>Tap any day to inspect</Text>
      </View>

      <View style={styles.stripRow}>
        {days.map((cell) => {
          const isSelected = cell.dateIso === selectedCell?.dateIso;
          const dotColor = cell.isCompleted
            ? Colors.accentLime
            : cell.isRecoveryRestricted
              ? Colors.statusWarning
              : cell.dayType === 'WORKOUT'
                ? Colors.statusInfo
                : Colors.borderStrong;

          return (
            <TouchableOpacity
              key={cell.dateIso}
              style={[
                styles.dayPill,
                cell.isToday && styles.dayPillToday,
                isSelected && styles.dayPillSelected,
              ]}
              onPress={() => setSelectedIso(cell.dateIso)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${cell.dayShortLabel} ${cell.dayOfMonth}, ${cell.title}`}
            >
              <Text
                style={[
                  styles.dayLabel,
                  isSelected && styles.dayLabelSelected,
                ]}
              >
                {cell.dayShortLabel}
              </Text>
              <Text
                style={[
                  styles.dayNum,
                  isSelected && styles.dayNumSelected,
                ]}
              >
                {cell.dayOfMonth}
              </Text>
              <View style={[styles.dot, { backgroundColor: dotColor }]} />
            </TouchableOpacity>
          );
        })}
      </View>

      {selectedCell ? (
        <View style={styles.detailBox}>
          <View style={styles.detailTop}>
            <Text style={styles.detailTitle}>{selectedCell.title}</Text>
            <Text
              style={[
                styles.statusTag,
                selectedCell.isCompleted
                  ? styles.tagDone
                  : selectedCell.isRecoveryRestricted
                    ? styles.tagWarn
                    : styles.tagInfo,
              ]}
            >
              {selectedCell.isCompleted
                ? 'COMPLETED'
                : selectedCell.isRecoveryRestricted
                  ? 'RECOVERY REST'
                  : selectedCell.dayType}
            </Text>
          </View>
          <Text style={styles.detailSub}>{selectedCell.focusNote}</Text>
          {selectedCell.restReason ? (
            <Text style={styles.restNote}>{selectedCell.restReason}</Text>
          ) : null}

          {selectedCell.workoutProgram && !selectedCell.isRecoveryRestricted ? (
            <View style={styles.actionRow}>
              {onPreviewWorkout ? (
                <FVButton
                  label="Preview Workout"
                  variant="primary"
                  style={{ flex: 1 }}
                  onPress={() => onPreviewWorkout(selectedCell)}
                />
              ) : null}
              {!selectedCell.isCompleted &&
              selectedCell.programDayNumber !== null &&
              onRescheduleDay ? (
                <FVButton
                  label="Move +1d"
                  variant="secondary"
                  onPress={() =>
                    onRescheduleDay(
                      selectedCell.programDayNumber!,
                      addDaysToIso(selectedCell.dateIso, 1),
                    )
                  }
                />
              ) : null}
            </View>
          ) : null}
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
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heading: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '800',
  },
  meta: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
  },
  stripRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  dayPill: {
    flex: 1,
    minHeight: TouchTarget.minHeight + 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    paddingVertical: 6,
    gap: 2,
  },
  dayPillToday: {
    borderColor: Colors.borderStrong,
  },
  dayPillSelected: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  dayLabel: {
    color: Colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  dayLabelSelected: {
    color: Colors.accentLime,
  },
  dayNum: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  dayNumSelected: {
    color: Colors.accentLime,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 2,
  },
  detailBox: {
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 6,
  },
  detailTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  detailTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
    flex: 1,
  },
  statusTag: {
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  tagDone: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
  },
  tagWarn: {
    backgroundColor: Colors.statusWarningBg,
    color: Colors.statusWarning,
  },
  tagInfo: {
    backgroundColor: Colors.statusInfoBg,
    color: Colors.statusInfo,
  },
  detailSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 17,
  },
  restNote: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 16,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: 4,
  },
});
