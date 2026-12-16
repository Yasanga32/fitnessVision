import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AnatomicalSide } from '../types/exercise';

interface SideSelectorControlProps {
  selectedSide: AnatomicalSide;
  leftLabel: string;
  rightLabel: string;
  modeBadge?: string;
  onSelectSide: (side: AnatomicalSide) => void;
}

/**
 * Reusable anatomical side / arm selector (`Left Arm` / `Right Arm` for Bicep
 * Curl; `Left Side` / `Right Side` for Push-Up). Explicit user selection only.
 */
export const SideSelectorControl: React.FC<SideSelectorControlProps> = ({
  selectedSide,
  leftLabel,
  rightLabel,
  modeBadge,
  onSelectSide,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.segmentGroup}>
        <TouchableOpacity
          style={[
            styles.segmentButton,
            selectedSide === AnatomicalSide.LEFT && styles.segmentButtonActive,
          ]}
          onPress={() => onSelectSide(AnatomicalSide.LEFT)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={leftLabel}
          accessibilityState={{ selected: selectedSide === AnatomicalSide.LEFT }}
        >
          <Text
            style={[
              styles.segmentText,
              selectedSide === AnatomicalSide.LEFT && styles.segmentTextActive,
            ]}
          >
            {leftLabel}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.segmentButton,
            selectedSide === AnatomicalSide.RIGHT && styles.segmentButtonActive,
          ]}
          onPress={() => onSelectSide(AnatomicalSide.RIGHT)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={rightLabel}
          accessibilityState={{
            selected: selectedSide === AnatomicalSide.RIGHT,
          }}
        >
          <Text
            style={[
              styles.segmentText,
              selectedSide === AnatomicalSide.RIGHT && styles.segmentTextActive,
            ]}
          >
            {rightLabel}
          </Text>
        </TouchableOpacity>
      </View>

      {modeBadge ? (
        <View style={styles.modeBadge}>
          <Text style={styles.modeBadgeText}>{modeBadge}</Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    gap: 8,
  },
  segmentGroup: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 8,
    padding: 2,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  segmentButtonActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.2)',
    borderWidth: 1,
    borderColor: '#00E5FF',
  },
  segmentText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9E9E9E',
    letterSpacing: 0.3,
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  modeBadge: {
    paddingVertical: 4,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  modeBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#B0BEC5',
    letterSpacing: 0.4,
  },
});
