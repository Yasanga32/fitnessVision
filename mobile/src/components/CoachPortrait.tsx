import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

export interface CoachPortraitProps {
  variant: 'alex' | 'maya' | 'custom';
  size?: number;
  selected?: boolean;
  accentColor?: string;
}

/**
 * Original vector coach portraits tailored to the fitnessVision dark-charcoal
 * and lime visual identity. Crisp at any screen DPI with zero external network
 * dependencies or unlicensed stock imagery.
 */
export const CoachPortrait: React.FC<CoachPortraitProps> = React.memo(
  ({ variant, size = 76, selected = false, accentColor = '#C4FF2E' }) => {
    const isAlex = variant === 'alex';
    const gradStart = isAlex ? '#1E293B' : '#1E2A28';
    const gradEnd = isAlex ? '#0F172A' : '#13201E';
    const ringColor = selected ? accentColor : '#2B3340';
    const shirtColor = isAlex ? '#263142' : '#243532';
    const shirtAccent = isAlex ? '#C4FF2E' : '#56E39F';

    return (
      <View
        style={[
          styles.frame,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor: ringColor,
            borderWidth: selected ? 2.5 : 1.5,
          },
        ]}
        accessibilityRole="image"
        accessibilityLabel={isAlex ? 'Coach Alex portrait' : 'Coach Maya portrait'}
      >
        <Svg width={size - 4} height={size - 4} viewBox="0 0 100 100">
          <Defs>
            <LinearGradient id={`bg_${variant}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor={gradStart} />
              <Stop offset="100%" stopColor={gradEnd} />
            </LinearGradient>
          </Defs>

          {/* Background disc */}
          <Circle cx="50" cy="50" r="50" fill={`url(#bg_${variant})`} />

          {/* Subtle athletic radial glow */}
          <Circle
            cx="50"
            cy="38"
            r="32"
            fill={shirtAccent}
            opacity={selected ? 0.14 : 0.08}
          />

          {/* Shoulders / athletic top */}
          <Path
            d="M16 96 C20 73 34 66 50 66 C66 66 80 73 84 96 Z"
            fill={shirtColor}
          />
          {/* Collar accent stripe */}
          <Path
            d="M39 67 L50 76 L61 67"
            fill="none"
            stroke={shirtAccent}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Neck */}
          <Rect x="43" y="54" width="14" height="15" rx="6" fill={isAlex ? '#C99674' : '#D5A282'} />

          {/* Hair back (Maya) */}
          {!isAlex ? (
            <Path
              d="M27 42 C25 56 28 67 34 70 L66 70 C72 67 75 56 73 42 C73 25 63 17 50 17 C37 17 27 25 27 42 Z"
              fill="#231F20"
            />
          ) : null}

          {/* Face */}
          <Circle cx="50" cy="40" r="18" fill={isAlex ? '#D6A482' : '#E0AE8E'} />

          {/* Hair front */}
          {isAlex ? (
            <Path
              d="M32 37 C32 23 40 18 50 18 C61 18 68 24 68 36 C64 29 58 26 50 26 C42 26 36 29 32 37 Z"
              fill="#1E232A"
            />
          ) : (
            <Path
              d="M31 38 C32 24 41 18 52 18 C62 18 69 25 69 38 C64 30 57 26 48 27 C40 28 35 32 31 38 Z"
              fill="#231F20"
            />
          )}

          {/* Eyes */}
          <Circle cx="43.5" cy="39.5" r="1.9" fill="#14181F" />
          <Circle cx="56.5" cy="39.5" r="1.9" fill="#14181F" />

          {/* Confident / warm smile */}
          <Path
            d="M44 47.5 Q50 52 56 47.5"
            fill="none"
            stroke="#5A3928"
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Subtle coach headset mic */}
          <Path
            d="M67 42 Q69 49 60 51"
            fill="none"
            stroke={shirtAccent}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <Circle cx="59" cy="51" r="1.7" fill={shirtAccent} />
        </Svg>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#161A1F',
  },
});
