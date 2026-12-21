import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '../theme/designSystem';

interface BrandWordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  showProBadge?: boolean;
  subtitle?: string;
}

/**
 * Original fitnessVision typographic wordmark (STEP 7.10, Section 12).
 * Maintains consistent dark-charcoal/lime identity across Home, Onboarding,
 * SubscriptionModal, and header surfaces without external font dependencies.
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  size = 'md',
  showProBadge = false,
  subtitle,
}) => {
  const fontSize =
    size === 'lg'
      ? Typography.heroSize
      : size === 'sm'
        ? Typography.h2Size
        : Typography.h1Size;

  return (
    <View accessible accessibilityRole="header">
      <View style={styles.row}>
        <View style={styles.markDot} />
        <Text
          style={[styles.wordmark, { fontSize }]}
          allowFontScaling
          maxFontSizeMultiplier={1.4}
        >
          fitness<Text style={styles.accent}>Vision</Text>
        </Text>
        {showProBadge ? (
          <View style={styles.proPill}>
            <Text style={styles.proPillText}>PRO</Text>
          </View>
        ) : null}
      </View>
      {subtitle ? (
        <Text style={styles.subtitle} allowFontScaling maxFontSizeMultiplier={1.4}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  markDot: {
    width: 10,
    height: 10,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accentLime,
  },
  wordmark: {
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.5,
  },
  accent: {
    color: Colors.accentLime,
  },
  proPill: {
    backgroundColor: Colors.accentLimeSoft,
    borderRadius: Radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: Colors.accentLime,
  },
  proPillText: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    marginTop: 3,
    lineHeight: 17,
  },
});
