import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Circle } from 'react-native-svg';
import { POSE_CONNECTIONS } from '../constants/poseConnections';
import type { Landmark, Dims } from '../types/pose';

export type { Landmark, Dims };

interface PoseSkeletonOverlayProps {
  landmarks: Landmark[] | null;
  viewDimensions: Dims;
  frameDimensions: Dims | null;
  isMirrored: boolean;
  minVisibility?: number;
  minPresence?: number;
}

interface ViewPoint {
  x: number;
  y: number;
  isValid: boolean;
}

const MAJOR_JOINT_INDICES = new Set<number>([
  11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28,
]);

export const PoseSkeletonOverlay: React.FC<PoseSkeletonOverlayProps> = React.memo(({
  landmarks,
  viewDimensions,
  frameDimensions,
  isMirrored,
  minVisibility = 0.5,
  minPresence = 0.5,
}) => {
  // Pre-calculate transformed 2D screen coordinates for all 33 landmarks
  // (Always called unconditionally to obey React Rules of Hooks.)
  const viewPoints = useMemo<ViewPoint[]>(() => {
    if (
      !landmarks ||
      landmarks.length < 33 ||
      viewDimensions.width <= 0 ||
      viewDimensions.height <= 0
    ) {
      return [];
    }
    const { width: viewW, height: viewH } = viewDimensions;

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

      // Handle 'cover' resize mode matching VisionCamera preview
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

    return landmarks.map((lm) => {
      const vis = lm.visibility ?? 1.0;
      const pres = lm.presence ?? 1.0;
      const isValid = vis >= minVisibility && pres >= minPresence;

      // Flip X horizontally for front-facing selfie camera
      const normalizedX = isMirrored ? 1.0 - lm.x : lm.x;
      const normalizedY = lm.y;

      const px = normalizedX * scaleX - offsetX;
      const py = normalizedY * scaleY - offsetY;

      return { x: px, y: py, isValid };
    });
  }, [landmarks, viewDimensions, frameDimensions, isMirrored, minVisibility, minPresence]);

  if (viewPoints.length === 0) {
    return null;
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg style={StyleSheet.absoluteFill} width={viewDimensions.width} height={viewDimensions.height}>
        {/* Draw Skeleton Connections (Bones) */}
        {POSE_CONNECTIONS.map(([startIdx, endIdx], idx) => {
          const ptA = viewPoints[startIdx];
          const ptB = viewPoints[endIdx];

          if (!ptA?.isValid || !ptB?.isValid) {
            return null;
          }

          return (
            <Line
              key={`bone-${idx}`}
              x1={ptA.x}
              y1={ptA.y}
              x2={ptB.x}
              y2={ptB.y}
              stroke="#00E5FF"
              strokeWidth={2.5}
              strokeLinecap="round"
              opacity={0.85}
            />
          );
        })}

        {/* Draw Landmarks (Joints) */}
        {viewPoints.map((pt, idx) => {
          if (!pt.isValid) {
            return null;
          }

          // Major joints (shoulders, elbows, wrists, hips, knees, ankles) are drawn larger
          const radius = MAJOR_JOINT_INDICES.has(idx) ? 5 : 3.5;

          return (
            <Circle
              key={`joint-${idx}`}
              cx={pt.x}
              cy={pt.y}
              r={radius}
              fill="#C4FF2E"
              stroke="#0D0F12"
              strokeWidth={1}
            />
          );
        })}
      </Svg>
    </View>
  );
});
