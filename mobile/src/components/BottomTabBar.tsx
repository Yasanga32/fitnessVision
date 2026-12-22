import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors, Radius, Spacing, TouchTarget } from '../theme/designSystem';
import { APP_TABS, type AppTab } from '../navigation/appNavigation';
import { getTabIconName } from '../icons/iconRegistry';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';

interface BottomTabBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  hasActiveWorkout?: boolean;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeTab,
  onSelectTab,
  hasActiveWorkout = false,
}) => {
  return (
    <View style={styles.container}>
      {APP_TABS.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tabButton, isActive && styles.tabButtonActive]}
            onPress={() => onSelectTab(tab.id)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
          >
            <FitnessVisionIcon
              name={getTabIconName(tab.id)}
              size="md"
              color={isActive ? Colors.accentLime : Colors.textSecondary}
            />
            <Text style={[styles.label, isActive && styles.labelActive]}>
              {tab.label}
            </Text>
            {tab.id === 'AI_TRAINER' && hasActiveWorkout ? (
              <View style={styles.liveDot} />
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: Colors.bgElevated,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  tabButton: {
    flex: 1,
    minHeight: TouchTarget.minHeight + 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    position: 'relative',
  },
  tabButtonActive: {
    backgroundColor: Colors.accentLimeSoft,
  },
  icon: {
    fontSize: 16,
  },
  label: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginTop: 2,
  },
  labelActive: {
    color: Colors.accentLime,
    fontWeight: '700',
  },
  liveDot: {
    position: 'absolute',
    top: 6,
    right: 16,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.accentLime,
  },
});
