/**
 * fitnessVision Commercial Design System (STEP 7.1, Section 1).
 *
 * Original dark-charcoal visual identity paired with an energetic lime-green
 * accent, consistent spacing/typography tokens, semantic status colors, and
 * accessible touch targets (>= 44pt).
 */

export const Colors = {
  bgPrimary: '#0D0F12',
  bgElevated: '#161A1F',
  bgCard: '#1C2128',
  bgCardMuted: '#13171C',
  borderSubtle: 'rgba(255, 255, 255, 0.09)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',

  accentLime: '#C4FF2E',
  accentLimePressed: '#A9E619',
  accentLimeSoft: 'rgba(196, 255, 46, 0.14)',
  textOnLime: '#0C1204',

  textPrimary: '#F5F7FA',
  textSecondary: '#A8B3C2',
  textMuted: '#6F7B8A',

  statusSuccess: '#34D399',
  statusSuccessBg: 'rgba(52, 211, 153, 0.14)',
  statusWarning: '#FBBF24',
  statusWarningBg: 'rgba(251, 191, 36, 0.15)',
  statusError: '#F87171',
  statusErrorBg: 'rgba(248, 113, 113, 0.15)',
  statusInfo: '#38BDF8',
  statusInfoBg: 'rgba(56, 189, 248, 0.14)',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const Typography = {
  heroSize: 26,
  h1Size: 22,
  h2Size: 17,
  bodySize: 14,
  captionSize: 12,
  microSize: 10,
} as const;

export const TouchTarget = {
  minHeight: 44,
  minWidth: 44,
} as const;
