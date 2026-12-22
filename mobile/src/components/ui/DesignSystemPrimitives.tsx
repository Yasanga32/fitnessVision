import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../../theme/designSystem';
import {
  getAchievementIconName,
  isValidIconName,
  type FitnessVisionIconName,
} from '../../icons/iconRegistry';
import { FitnessVisionIcon } from './FitnessVisionIcon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface FVButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Reusable accessible button (>= 44pt touch target, font-scaling safe).
 */
export const FVButton: React.FC<FVButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  accessibilityLabel,
  accessibilityHint,
  style,
}) => {
  const isDisabled = disabled || loading;
  return (
    <TouchableOpacity
      style={[
        styles.btnBase,
        variant === 'primary' && styles.btnPrimary,
        variant === 'secondary' && styles.btnSecondary,
        variant === 'ghost' && styles.btnGhost,
        variant === 'danger' && styles.btnDanger,
        isDisabled && styles.btnDisabled,
        style,
      ]}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? Colors.textOnLime : Colors.accentLime}
        />
      ) : (
        <Text
          style={[
            styles.btnTextBase,
            variant === 'primary' && styles.btnTextPrimary,
            variant === 'secondary' && styles.btnTextSecondary,
            variant === 'ghost' && styles.btnTextGhost,
            variant === 'danger' && styles.btnTextDanger,
          ]}
          allowFontScaling
          maxFontSizeMultiplier={1.35}
        >
          {label}
        </Text>
      )}
    </TouchableOpacity>
  );
};

interface FVSectionHeaderProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  subtitle?: string;
}

export const FVSectionHeader: React.FC<FVSectionHeaderProps> = ({
  title,
  actionLabel,
  onAction,
  subtitle,
}) => (
  <View style={styles.sectionHeaderWrap}>
    <View style={styles.sectionHeaderRow}>
      <Text
        style={styles.sectionTitle}
        accessibilityRole="header"
        allowFontScaling
        maxFontSizeMultiplier={1.4}
      >
        {title}
      </Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          style={styles.sectionActionBtn}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Text style={styles.sectionActionText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
    {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
  </View>
);

interface FVCardProps {
  children: React.ReactNode;
  accent?: 'none' | 'lime' | 'warning' | 'error';
  style?: StyleProp<ViewStyle>;
}

export const FVCard: React.FC<FVCardProps> = ({
  children,
  accent = 'none',
  style,
}) => (
  <View
    style={[
      styles.card,
      accent === 'lime' && { borderColor: Colors.accentLime },
      accent === 'warning' && { borderColor: Colors.statusWarning },
      accent === 'error' && {
        borderColor: Colors.statusError,
        backgroundColor: Colors.statusErrorBg,
      },
      style,
    ]}
  >
    {children}
  </View>
);

interface FVProgressBarProps {
  progressPercent: number;
  accentColor?: string;
  accessibilityLabel?: string;
}

export const FVProgressBar: React.FC<FVProgressBarProps> = ({
  progressPercent,
  accentColor = Colors.accentLime,
  accessibilityLabel,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progressPercent)));
  return (
    <View
      style={styles.progressTrack}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: clamped }}
      accessibilityLabel={accessibilityLabel}
    >
      <View
        style={[
          styles.progressFill,
          { width: `${clamped}%`, backgroundColor: accentColor },
        ]}
      />
    </View>
  );
};

export type StatusTone = 'info' | 'success' | 'warning' | 'error' | 'offline';

interface FVStatusBannerProps {
  tone: StatusTone;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const FVStatusBanner: React.FC<FVStatusBannerProps> = ({
  tone,
  title,
  message,
  actionLabel,
  onAction,
}) => {
  const borderColor =
    tone === 'error'
      ? Colors.statusError
      : tone === 'warning'
        ? Colors.statusWarning
        : tone === 'success'
          ? Colors.statusSuccess
          : tone === 'offline'
            ? Colors.borderStrong
            : Colors.statusInfo;
  const bgColor =
    tone === 'error'
      ? Colors.statusErrorBg
      : tone === 'warning'
        ? Colors.statusWarningBg
        : tone === 'success'
          ? Colors.statusSuccessBg
          : tone === 'offline'
            ? Colors.bgCardMuted
            : Colors.statusInfoBg;
  const titleColor =
    tone === 'offline' ? Colors.textPrimary : borderColor;

  return (
    <View
      style={[styles.statusBanner, { borderColor, backgroundColor: bgColor }]}
      accessibilityRole="alert"
    >
      {title ? (
        <Text style={[styles.statusTitle, { color: titleColor }]}>{title}</Text>
      ) : null}
      <Text style={styles.statusMessage}>{message}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={styles.statusAction}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Text style={[styles.statusActionText, { color: titleColor }]}>
            {actionLabel}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

interface FVEmptyStateProps {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const FVEmptyState: React.FC<FVEmptyStateProps> = ({
  title,
  message,
  actionLabel,
  onAction,
}) => (
  <View style={styles.emptyCard} accessible>
    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.emptyMessage}>{message}</Text>
    {actionLabel && onAction ? (
      <FVButton
        label={actionLabel}
        onPress={onAction}
        variant="secondary"
        style={{ marginTop: Spacing.sm }}
      />
    ) : null}
  </View>
);

interface FVLoadingStateProps {
  message?: string;
}

export const FVLoadingState: React.FC<FVLoadingStateProps> = ({
  message = 'Loading...',
}) => (
  <View style={styles.loadingCard} accessibilityRole="progressbar">
    <ActivityIndicator size="small" color={Colors.accentLime} />
    <Text style={styles.loadingText}>{message}</Text>
  </View>
);

interface FVAchievementBadgeProps {
  icon: string;
  achievementId?: string;
  name: string;
  description: string;
  unlocked: boolean;
  progressLabel: string;
}

export const FVAchievementBadge: React.FC<FVAchievementBadgeProps> = ({
  icon,
  achievementId,
  name,
  description,
  unlocked,
  progressLabel,
}) => {
  const vectorIconName: FitnessVisionIconName = isValidIconName(icon)
    ? icon
    : getAchievementIconName(achievementId ?? name.toLowerCase());

  return (
    <View
      style={[styles.badgeCard, unlocked && styles.badgeCardUnlocked]}
      accessible
      accessibilityLabel={`${name}. ${unlocked ? 'Unlocked' : `Progress ${progressLabel}`}. ${description}`}
    >
      <View style={[styles.badgeIconBox, unlocked && styles.badgeIconUnlocked]}>
        <FitnessVisionIcon
          name={vectorIconName}
          size="md"
          color={unlocked ? Colors.accentLime : Colors.textMuted}
        />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.badgeHeaderRow}>
          <Text style={styles.badgeTitle} numberOfLines={1}>
            {name}
          </Text>
          <Text style={unlocked ? styles.badgeStateUnlocked : styles.badgeStateLocked}>
            {progressLabel}
          </Text>
        </View>
        <Text style={styles.badgeDesc}>{description}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  btnBase: {
    minHeight: TouchTarget.minHeight,
    minWidth: TouchTarget.minWidth,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  btnPrimary: {
    backgroundColor: Colors.accentLime,
  },
  btnSecondary: {
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  btnGhost: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  btnDanger: {
    backgroundColor: Colors.statusErrorBg,
    borderWidth: 1,
    borderColor: Colors.statusError,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  btnTextBase: {
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  btnTextPrimary: {
    color: Colors.textOnLime,
    fontWeight: '800',
  },
  btnTextSecondary: {
    color: Colors.textPrimary,
  },
  btnTextGhost: {
    color: Colors.textSecondary,
  },
  btnTextDanger: {
    color: Colors.statusError,
  },
  sectionHeaderWrap: {
    gap: 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '700',
    flex: 1,
  },
  sectionSubtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
  sectionActionBtn: {
    minHeight: TouchTarget.minHeight,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
  },
  sectionActionText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  progressTrack: {
    height: 6,
    borderRadius: Radius.pill,
    backgroundColor: Colors.bgElevated,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
  statusBanner: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    gap: 4,
  },
  statusTitle: {
    fontSize: Typography.captionSize,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  statusMessage: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  statusAction: {
    minHeight: TouchTarget.minHeight - 8,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  statusActionText: {
    fontSize: Typography.captionSize,
    fontWeight: '800',
  },
  emptyCard: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.xs,
  },
  emptyTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  emptyMessage: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.lg,
  },
  loadingText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
  badgeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  badgeCardUnlocked: {
    borderColor: 'rgba(196, 255, 46, 0.35)',
  },
  badgeIconBox: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeIconUnlocked: {
    backgroundColor: Colors.accentLimeSoft,
  },
  badgeIcon: {
    fontSize: 18,
  },
  badgeHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  badgeTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
    flex: 1,
  },
  badgeStateUnlocked: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
  },
  badgeStateLocked: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    fontWeight: '700',
  },
  badgeDesc: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 17,
  },
});
