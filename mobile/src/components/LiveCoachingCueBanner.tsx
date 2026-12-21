import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '../theme/designSystem';
import type { LiveCoachingCue } from '../coach/coachTypes';

interface LiveCoachingCueBannerProps {
  cue: LiveCoachingCue | null;
}

/**
 * Lightweight, non-obstructive visual live coaching cue pill (STEP 7.6).
 */
export const LiveCoachingCueBanner: React.FC<LiveCoachingCueBannerProps> = ({
  cue,
}) => {
  if (!cue) return null;

  return (
    <View style={styles.pill} pointerEvents="none">
      <Text style={styles.badge}>COACH</Text>
      <Text style={styles.text} numberOfLines={2}>
        {cue.text}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(18, 22, 27, 0.88)',
    borderWidth: 1,
    borderColor: Colors.accentLime,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    alignSelf: 'center',
    maxWidth: '92%',
  },
  badge: {
    color: Colors.textOnLime,
    backgroundColor: Colors.accentLime,
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  text: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '600',
    flexShrink: 1,
  },
});
