import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { Colors } from '../../theme/designSystem';
import {
  DEFAULT_ICON_STROKE_WIDTH,
  ICON_REGISTRY,
  IconSize,
  type FitnessVisionIconName,
  type IconSizeKey,
} from '../../icons/iconRegistry';

export interface FitnessVisionIconProps {
  name: FitnessVisionIconName;
  size?: IconSizeKey | number;
  color?: string;
  strokeWidth?: number;
  accessibilityLabel?: string;
}

/**
 * Centralized Vector Icon Component for fitnessVision (STEP 7.10.2).
 * Renders consistent stroke-based SVG icons via `react-native-svg` with
 * standardized sizes, colors, and accessibility labels (zero UI emojis).
 */
export const FitnessVisionIcon: React.FC<FitnessVisionIconProps> = React.memo(
  ({
    name,
    size = 'md',
    color = Colors.textPrimary,
    strokeWidth = DEFAULT_ICON_STROKE_WIDTH,
    accessibilityLabel,
  }) => {
    const def = ICON_REGISTRY[name] ?? ICON_REGISTRY.activity;
    const pixelSize = typeof size === 'number' ? size : IconSize[size];

    return (
      <Svg
        width={pixelSize}
        height={pixelSize}
        viewBox={def.viewBox}
        fill="none"
        accessible={Boolean(accessibilityLabel)}
        accessibilityRole={accessibilityLabel ? 'image' : undefined}
        accessibilityLabel={accessibilityLabel ?? def.defaultLabel}
      >
        {def.paths.map((d, idx) => (
          <Path
            key={`p-${idx}`}
            d={d}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {'circles' in def && def.circles
          ? def.circles.map((c, idx) => (
              <Circle
                key={`c-${idx}`}
                cx={c.cx}
                cy={c.cy}
                r={c.r}
                stroke={color}
                strokeWidth={strokeWidth}
              />
            ))
          : null}
      </Svg>
    );
  },
);
