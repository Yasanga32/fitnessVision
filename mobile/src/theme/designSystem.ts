/**
 * fitnessVision Commercial Design System (STEP 7.1 + STEP 7.10 Polish).
 *
 * Original dark-charcoal visual identity paired with an energetic lime-green
 * accent, consistent spacing/typography/radii tokens, semantic status colors,
 * accessible contrast pairs, and >= 44pt touch targets.
 */

export const Colors = {
  bgPrimary: '#0D0F12',
  bgElevated: '#161A1F',
  bgCard: '#1C2128',
  bgCardMuted: '#13171C',
  bgOverlay: 'rgba(13, 15, 18, 0.88)',
  bgOverlayStrong: 'rgba(13, 15, 18, 0.94)',

  borderSubtle: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',

  accentLime: '#C4FF2E',
  accentLimePressed: '#A9E619',
  accentLimeSoft: 'rgba(196, 255, 46, 0.14)',
  textOnLime: '#0C1204',

  textPrimary: '#F5F7FA',
  textSecondary: '#B3BDCB',
  textMuted: '#7E8A99',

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
  microSize: 11,
} as const;

export const TouchTarget = {
  minHeight: 44,
  minWidth: 44,
} as const;

export const BrandIdentity = {
  appName: 'fitnessVision',
  proName: 'fitnessVision PRO',
  tagline: 'On-Device AI Home Workout Coach',
  scheme: 'fitnessvision',
  splashBackgroundColor: Colors.bgPrimary,
  adaptiveIconBackgroundColor: Colors.bgPrimary,
  notificationAccentColor: Colors.accentLime,
} as const;
