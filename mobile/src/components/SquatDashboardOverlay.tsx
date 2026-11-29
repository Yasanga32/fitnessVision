import React from 'react';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import { SquatStage, SquatStageResult } from '../utils/squatStage';
import { SquatCounterResult } from '../utils/squatCounter';

interface SquatDashboardOverlayProps {
  stageResult: SquatStageResult;
  counterResult: SquatCounterResult;
  onResetReps: () => void;
}

const STAGE_COLORS: Record<SquatStage, string> = {
  [SquatStage.STANDING]: '#00E676', // Green
  [SquatStage.DESCENDING]: '#00E5FF', // Cyan / Light Blue
  [SquatStage.BOTTOM]: '#FFD600', // Yellow / Amber
  [SquatStage.ASCENDING]: '#76FF03', // Lime Green
  [SquatStage.UNKNOWN]: '#9E9E9E', // Gray
};

export const SquatDashboardOverlay: React.FC<SquatDashboardOverlayProps> = ({
  stageResult,
  counterResult,
  onResetReps,
}) => {
  const stage = stageResult.stage;
  const stageColor = STAGE_COLORS[stage] || '#FFFFFF';

  return (
    <View style={styles.container} pointerEvents="box-none">
      <View style={styles.card}>
        {/* Top Row: Squat Stage and Rep Count */}
        <View style={styles.mainRow}>
          {/* Stage Column */}
          <View style={styles.stageColumn}>
            <Text style={styles.label}>SQUAT STAGE</Text>
            <View style={styles.stageValueRow}>
              <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
              <Text style={[styles.stageText, { color: stageColor }]}>
                {stage}
              </Text>
            </View>
          </View>

          {/* Divider */}
          <View style={styles.divider} />

          {/* Reps Column */}
          <View style={styles.repsColumn}>
            <Text style={styles.label}>REPETITIONS</Text>
            <Text style={styles.repsNumber}>{counterResult.reps}</Text>
          </View>

          {/* Reset Button */}
          <TouchableOpacity
            style={styles.resetButton}
            onPress={onResetReps}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.resetButtonText}>RESET</Text>
          </TouchableOpacity>
        </View>

        {/* Bottom Sub-info: Active counting pill & source */}
        <View style={styles.subInfoRow}>
          <View
            style={[
              styles.cyclePill,
              counterResult.isCounting
                ? styles.cyclePillActive
                : styles.cyclePillIdle,
            ]}
          >
            <Text
              style={[
                styles.cyclePillText,
                counterResult.isCounting
                  ? styles.cyclePillTextActive
                  : styles.cyclePillTextIdle,
              ]}
            >
              {counterResult.isCounting ? 'REP IN PROGRESS' : 'READY TO SQUAT'}
            </Text>
          </View>

          {stageResult.kneeAngle !== null && stageResult.hipAngle !== null ? (
            <Text style={styles.angleMetricsText}>
              Knee: {Math.round(stageResult.kneeAngle)}° | Hip: {Math.round(stageResult.hipAngle)}° ({stageResult.source})
            </Text>
          ) : (
            <Text style={styles.angleMetricsText}>Waiting for reliable tracking...</Text>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    marginVertical: 6,
  },
  card: {
    backgroundColor: 'rgba(18, 18, 18, 0.90)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    width: '100%',
    maxWidth: 380,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 5,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stageColumn: {
    flex: 1.4,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9E9E9E',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  stageValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stageDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  stageText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  divider: {
    width: 1,
    height: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    marginHorizontal: 12,
  },
  repsColumn: {
    flex: 1,
    alignItems: 'center',
  },
  repsNumber: {
    fontSize: 24,
    fontWeight: '900',
    color: '#00E5FF',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
  },
  resetButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    marginLeft: 10,
  },
  resetButtonText: {
    color: '#E0E0E0',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  subInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  cyclePill: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  cyclePillActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.15)',
    borderWidth: 1,
    borderColor: '#00E5FF',
  },
  cyclePillIdle: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  cyclePillText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  cyclePillTextActive: {
    color: '#00E5FF',
  },
  cyclePillTextIdle: {
    color: '#8E8E8E',
  },
  angleMetricsText: {
    fontSize: 10,
    color: '#A0A0A0',
    fontWeight: '500',
    letterSpacing: 0.2,
  },
});
