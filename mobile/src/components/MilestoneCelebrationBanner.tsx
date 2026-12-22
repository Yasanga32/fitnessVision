import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '../theme/designSystem';
import type { MilestoneEvent } from '../gamification/gamificationTypes';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';

interface MilestoneCelebrationBannerProps {
  milestone: MilestoneEvent | null;
  onDismiss: (milestoneId: string) => void;
}

/**
 * Dismissible, non-blocking milestone banner (STEP 7.7, Section 9).
 * Uses static high-contrast layout (respects reduced-motion preferences) and
 * is never rendered during camera setup, countdowns, or active sets.
 */
export const MilestoneCelebrationBanner: React.FC<
  MilestoneCelebrationBannerProps
> = ({ milestone, onDismiss }) => {
  if (!milestone) return null;

  return (
    <View style={styles.banner}>
      <FitnessVisionIcon
        name={milestone.kind === 'LEVEL_UP' ? 'star' : 'trophy'}
        size="lg"
        color={Colors.accentLime}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.tag}>
          {milestone.kind === 'LEVEL_UP'
            ? 'LEVEL UP'
            : milestone.kind === 'CHALLENGE'
              ? 'CHALLENGE COMPLETE'
              : 'ACHIEVEMENT UNLOCKED'}
        </Text>
        <Text style={styles.title}>{milestone.title}</Text>
        <Text style={styles.detail}>{milestone.detail}</Text>
      </View>
      <TouchableOpacity
        style={styles.dismissBtn}
        onPress={() => onDismiss(milestone.id)}
      >
        <Text style={styles.dismissText}>OK</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.accentLime,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
  },
  tag: {
    color: Colors.accentLime,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '800',
  },
  detail: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
  dismissBtn: {
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dismissText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.captionSize,
  },
});
