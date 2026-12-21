import React, { useMemo } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import type { Dims } from '../types/pose';
import { JointAngleMeasurement } from '../utils/angles';

interface PoseAngleLabelsOverlayProps {
  measurements: JointAngleMeasurement[];
  viewDimensions: Dims;
  frameDimensions: Dims | null;
  isMirrored: boolean;
}

interface ProjectedLabel {
  key: string;
  text: string;
  x: number;
  y: number;
  isReliable: boolean;
}

/**
 * Overlay component rendering 2D joint angle labels beside corresponding body joints.
 * Calculates exact screen positions matching VisionCamera's 'cover' resize mode
 * and front-camera horizontal mirroring, while preventing labels from clipping off-screen.
 */
export const PoseAngleLabelsOverlay: React.FC<PoseAngleLabelsOverlayProps> = React.memo(({
  measurements,
  viewDimensions,
  frameDimensions,
  isMirrored,
}) => {
  const { width: viewW, height: viewH } = viewDimensions;

  // Pre-calculate projected positions for all valid angle measurements
  const labels = useMemo<ProjectedLabel[]>(() => {
    if (!measurements || measurements.length === 0 || viewW <= 0 || viewH <= 0) {
      return [];
    }

    // Default scaling if camera frame dimensions are not available yet
    let scaleX = viewW;
    let scaleY = viewH;
    let offsetX = 0;
    let offsetY = 0;

    if (frameDimensions && frameDimensions.width > 0 && frameDimensions.height > 0) {
      const frameW = frameDimensions.width;
      const frameH = frameDimensions.height;
      const frameRatio = frameW / frameH;
      const viewRatio = viewW / viewH;

      // Handle 'cover' resize mode matching VisionCamera preview & PoseSkeletonOverlay
      if (viewRatio < frameRatio) {
        // View is taller/narrower than frame -> frame is scaled by height and cropped horizontally
        const scale = viewH / frameH;
        const scaledFrameW = frameW * scale;
        scaleX = scaledFrameW;
        scaleY = viewH;
        offsetX = (scaledFrameW - viewW) / 2;
        offsetY = 0;
      } else {
        // View is wider than frame -> frame is scaled by width and cropped vertically
        const scale = viewW / frameW;
        const scaledFrameH = frameH * scale;
        scaleX = viewW;
        scaleY = scaledFrameH;
        offsetX = 0;
        offsetY = (scaledFrameH - viewH) / 2;
      }
    }

    const estimatedBadgeW = 86;
    const estimatedBadgeH = 26;
    const margin = 12;

    return measurements
      .filter((m) => m.reliability.isReliable && m.smoothedAngle !== null)
      .map((m) => {
        const normX = isMirrored ? 1.0 - m.vertexNormalized[0] : m.vertexNormalized[0];
        const normY = m.vertexNormalized[1];

        const screenJointX = normX * scaleX - offsetX;
        const screenJointY = normY * scaleY - offsetY;

        // In mirrored mode, left and right directions flip on screen
        const effectiveAlignRight = isMirrored ? !m.alignRight : m.alignRight;

        let posX = effectiveAlignRight ? screenJointX + 14 : screenJointX - estimatedBadgeW - 14;
        let posY = screenJointY - estimatedBadgeH / 2;

        // Clamp inside screen bounds
        posX = Math.max(margin, Math.min(viewW - estimatedBadgeW - margin, posX));
        posY = Math.max(margin, Math.min(viewH - estimatedBadgeH - margin, posY));

        const angleInt = Math.round(m.smoothedAngle as number);
        const text = `${m.label}: ${angleInt}°`;

        return {
          key: `label-${m.key}`,
          text,
          x: posX,
          y: posY,
          isReliable: m.reliability.isReliable,
        };
      });
  }, [measurements, viewW, viewH, frameDimensions, isMirrored]);

  if (labels.length === 0) {
    return null;
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {labels.map((item) => (
        <View
          key={item.key}
          style={[
            styles.badge,
            {
              transform: [{ translateX: item.x }, { translateY: item.y }],
            },
          ]}
        >
          <Text style={styles.badgeText}>{item.text}</Text>
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: 0,
    left: 0,
    backgroundColor: 'rgba(18, 18, 18, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1.2,
    borderColor: '#00E5FF',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.6,
    shadowRadius: 3,
    elevation: 3,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.3,
  },
});
