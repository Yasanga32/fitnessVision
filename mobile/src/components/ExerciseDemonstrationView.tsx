import React, { useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '../theme/designSystem';
import type { ExerciseTypeId } from '../types/exercise';
import { resolveDemonstrationPresentation } from '../media/demonstrationAssets';

interface ExerciseDemonstrationViewProps {
  exerciseId: ExerciseTypeId;
  compact?: boolean;
  isOffline?: boolean;
}

/**
 * Reusable Exercise Demonstration Media Presenter (STEP 7.10, Section 5).
 * Supports local/remote images & poster frames with loading state and
 * deterministic offline / placeholder fallbacks for all 10 exercises.
 */
export const ExerciseDemonstrationView: React.FC<ExerciseDemonstrationViewProps> = ({
  exerciseId,
  compact = false,
  isOffline = false,
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  const resolved = resolveDemonstrationPresentation(exerciseId, {
    isOffline,
    remoteFailed: imageFailed,
  });

  if (!resolved) return null;

  const { spec, renderMode, badgeLabel, accessibleLabel, fallbackNotice } = resolved;

  return (
    <View
      style={[styles.container, compact && styles.containerCompact]}
      accessible
      accessibilityLabel={accessibleLabel}
    >
      <View style={styles.topRow}>
        <Text
          style={[
            styles.badge,
            renderMode === 'PLACEHOLDER'
              ? styles.badgePlaceholder
              : renderMode === 'OFFLINE_FALLBACK'
                ? styles.badgeOffline
                : styles.badgeMedia,
          ]}
        >
          {badgeLabel}
        </Text>
        <Text style={styles.viewTag}>{spec.recommendedCameraView} VIEW</Text>
      </View>

      {renderMode === 'MEDIA' && spec.mediaUri ? (
        <View style={styles.mediaBox}>
          {loading ? (
            <ActivityIndicator size="small" color={Colors.accentLime} />
          ) : null}
          <Image
            source={{ uri: spec.posterUri ?? spec.mediaUri }}
            style={styles.mediaImage}
            resizeMode="contain"
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setImageFailed(true);
            }}
          />
        </View>
      ) : (
        <View style={styles.fallbackBody}>
          <Text style={styles.variationTitle}>{spec.supportedVariation}</Text>
          <Text style={styles.summary}>{spec.offlineFallbackSummary}</Text>
          {!compact ? (
            <View style={styles.positionsRow}>
              {spec.keyPositions.map((pos, idx) => (
                <View key={pos} style={styles.positionPill}>
                  <Text style={styles.positionText}>
                    {idx + 1}. {pos}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          <Text style={styles.cameraCue}>Camera: {spec.cameraSetupCue}</Text>
          {fallbackNotice ? (
            <Text style={styles.notice}>{fallbackNotice}</Text>
          ) : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.bgCardMuted,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    gap: Spacing.sm,
  },
  containerCompact: {
    padding: Spacing.sm,
    gap: Spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  badge: {
    fontSize: Typography.microSize,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  badgePlaceholder: {
    backgroundColor: Colors.statusWarningBg,
    color: Colors.statusWarning,
  },
  badgeOffline: {
    backgroundColor: Colors.statusInfoBg,
    color: Colors.statusInfo,
  },
  badgeMedia: {
    backgroundColor: Colors.accentLimeSoft,
    color: Colors.accentLime,
  },
  viewTag: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  mediaBox: {
    height: 150,
    borderRadius: Radius.sm,
    backgroundColor: Colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  fallbackBody: {
    gap: 6,
  },
  variationTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  summary: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  positionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginTop: 2,
  },
  positionPill: {
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  positionText: {
    color: Colors.textPrimary,
    fontSize: Typography.microSize,
    fontWeight: '600',
  },
  cameraCue: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
    lineHeight: 16,
  },
  notice: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 15,
  },
});
