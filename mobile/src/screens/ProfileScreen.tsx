import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../theme/designSystem';

interface ProfileScreenProps {
  voiceEnabled: boolean;
  showSkeletonOverlay: boolean;
  showAngleLabels: boolean;
  storageBackendName: string;
  isPersistentStorage: boolean;
  historyCount: number;
  onToggleVoice: () => void;
  onOpenVoiceSettings: () => void;
  onToggleSkeletonOverlay: (value: boolean) => void;
  onToggleAngleLabels: (value: boolean) => void;
  onOpenWorkoutHistory: () => void;
}

/**
 * Local Profile & Settings screen (STEP 7.1, Section 9).
 * Provides real local voice, camera-overlay, and workout-history controls plus
 * transparent on-device privacy information. Zero fake sign-in or subscriptions.
 */
export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  voiceEnabled,
  showSkeletonOverlay,
  showAngleLabels,
  storageBackendName,
  isPersistentStorage,
  historyCount,
  onToggleVoice,
  onOpenVoiceSettings,
  onToggleSkeletonOverlay,
  onToggleAngleLabels,
  onOpenWorkoutHistory,
}) => {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Profile & Settings</Text>
      <Text style={styles.subtitle}>
        Local device preferences · Accounts & cloud sync scheduled for later STEP 7
      </Text>

      {/* Voice Coaching */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Voice Coaching</Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Enable Voice Coaching</Text>
            <Text style={styles.rowSub}>
              Spoken repetition counts, rest timers, and camera guidance
            </Text>
          </View>
          <Switch
            value={voiceEnabled}
            onValueChange={onToggleVoice}
            trackColor={{ false: '#333A42', true: Colors.accentLime }}
            thumbColor="#FFFFFF"
          />
        </View>
        <TouchableOpacity
          style={styles.actionRowBtn}
          onPress={onOpenVoiceSettings}
          activeOpacity={0.8}
        >
          <Text style={styles.actionRowText}>Configure Voice, Rate & Pitch →</Text>
        </TouchableOpacity>
      </View>

      {/* Camera & Overlay Preferences */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>AI Trainer Overlays</Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Pose Skeleton Overlay</Text>
            <Text style={styles.rowSub}>
              Render 2D body skeleton over the live camera preview
            </Text>
          </View>
          <Switch
            value={showSkeletonOverlay}
            onValueChange={onToggleSkeletonOverlay}
            trackColor={{ false: '#333A42', true: Colors.accentLime }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Joint Angle Labels</Text>
            <Text style={styles.rowSub}>
              Display live smoothed joint angles on the camera preview
            </Text>
          </View>
          <Switch
            value={showAngleLabels}
            onValueChange={onToggleAngleLabels}
            trackColor={{ false: '#333A42', true: Colors.accentLime }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>

      {/* Local Data & History */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Local Workout Data</Text>
        <Text style={styles.rowSub}>
          Storage: {storageBackendName} (
          {isPersistentStorage ? 'persistent' : 'session memory'}) · {historyCount}{' '}
          saved workout(s)
        </Text>
        <TouchableOpacity
          style={styles.actionRowBtn}
          onPress={onOpenWorkoutHistory}
          activeOpacity={0.8}
        >
          <Text style={styles.actionRowText}>Open Workout History →</Text>
        </TouchableOpacity>
      </View>

      {/* Privacy & App Information */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Privacy & Application Info</Text>
        <Text style={styles.rowSub}>
          • All MediaPipe pose tracking runs 100% on-device. Raw camera video is
          never recorded or uploaded.
        </Text>
        <Text style={styles.rowSub}>
          • Camera activates only when the AI Trainer tab is active.
        </Text>
        <Text style={styles.rowSub}>
          • Research dataset collection is disabled by default in production.
        </Text>
        <Text style={styles.rowSub}>
          • fitnessVision v1.0.0 · 10 implemented home-workout trackers ·
          Provisional movement tracking (not medical or safety advice).
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  title: {
    fontSize: Typography.h1Size,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  subtitle: {
    fontSize: Typography.captionSize,
    color: Colors.textSecondary,
    marginTop: -6,
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.md,
  },
  cardHeading: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  rowTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  rowSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  actionRowBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  actionRowText: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
});
