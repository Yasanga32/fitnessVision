import React, { useEffect } from 'react';
import {
  Modal,
  SafeAreaView,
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
import { CoachPortrait } from './CoachPortrait';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';
import {
  COACHING_STYLE_CATALOG,
  FEEDBACK_FREQUENCY_CATALOG,
  defaultCoachCatalog,
} from '../coach/coachCatalog';
import type {
  CoachId,
  CoachingStyle,
  FeedbackFrequency,
  PersonalizedCoachPreferences,
} from '../coach/premiumCoachTypes';

export interface CoachPreferencesModalProps {
  visible: boolean;
  preferences: PersonalizedCoachPreferences;
  hasPersonalizedCoachAccess: boolean;
  activePreviewCoachId: CoachId | null;
  lastPreviewUsedFallback: boolean;
  onClose: () => void;
  onUpdatePreferences: (
    patch: Partial<PersonalizedCoachPreferences>,
  ) => Promise<unknown>;
  onPlayPreview: (coachId: CoachId, style: CoachingStyle) => Promise<void>;
  onStopPreview: () => Promise<void>;
  onOpenUpgrade: () => void;
}

const SPEED_OPTIONS = [0.85, 1.0, 1.15] as const;

/**
 * Settings screen allowing members to switch AI coach (Alex/Maya), customize
 * coaching style, voice speed, feedback frequency, and motivation settings
 * without repeating subscription checkout.
 */
export const CoachPreferencesModal: React.FC<CoachPreferencesModalProps> = ({
  visible,
  preferences,
  hasPersonalizedCoachAccess,
  activePreviewCoachId,
  lastPreviewUsedFallback,
  onClose,
  onUpdatePreferences,
  onPlayPreview,
  onStopPreview,
  onOpenUpgrade,
}) => {
  const coaches = defaultCoachCatalog.listCoaches();

  useEffect(() => {
    if (!visible) {
      void onStopPreview();
    }
  }, [visible, onStopPreview]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.title}>Personal AI Coach</Text>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close AI Coach settings"
          >
            <Text style={styles.closeText}>Done</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {!hasPersonalizedCoachAccess ? (
            <View style={styles.upgradeBanner}>
              <Text style={styles.upgradeTitle}>Unlock Personalized AI Coach</Text>
              <Text style={styles.upgradeDesc}>
                Upgrade to fitnessVision PRO to activate Alex or Maya, custom
                coaching styles, and cloud between-set insights.
              </Text>
              <TouchableOpacity
                style={styles.upgradeBtn}
                onPress={() => {
                  onClose();
                  onOpenUpgrade();
                }}
              >
                <Text style={styles.upgradeBtnText}>Upgrade to PRO</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>AI Coach Voice</Text>
          {coaches.map((coach) => {
            const isSelected = coach.id === preferences.coachId;
            const isPlaying = activePreviewCoachId === coach.id;
            return (
              <View
                key={coach.id}
                style={[styles.card, isSelected && styles.cardSelected]}
              >
                <TouchableOpacity
                  style={styles.coachRow}
                  onPress={() => {
                    void onStopPreview();
                    void onUpdatePreferences({ coachId: coach.id });
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                >
                  <CoachPortrait
                    variant={coach.portraitVariant}
                    size={56}
                    selected={isSelected}
                    accentColor={coach.accentColor}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{coach.name}</Text>
                    <Text style={styles.itemSub}>{coach.voiceDescription}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.iconBtn}
                    onPress={() =>
                      void onPlayPreview(coach.id, preferences.coachingStyle)
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Preview ${coach.name}`}
                  >
                    <FitnessVisionIcon
                      name={isPlaying ? 'pause' : 'play'}
                      size="sm"
                      color={Colors.accentLime}
                    />
                  </TouchableOpacity>
                </TouchableOpacity>
              </View>
            );
          })}

          {lastPreviewUsedFallback ? (
            <Text style={styles.caption}>
              Previews currently use on-device native TTS fallback until studio
              voice assets are bundled.
            </Text>
          ) : null}

          <Text style={styles.sectionTitle}>Coaching Personality</Text>
          <View style={styles.chipRow}>
            {COACHING_STYLE_CATALOG.map((style) => {
              const active = preferences.coachingStyle === style.id;
              return (
                <TouchableOpacity
                  key={style.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() =>
                    void onUpdatePreferences({ coachingStyle: style.id })
                  }
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {style.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.sectionTitle}>Feedback Frequency</Text>
          <View style={styles.chipRow}>
            {FEEDBACK_FREQUENCY_CATALOG.map((freq) => {
              const active = preferences.feedbackFrequency === freq.id;
              return (
                <TouchableOpacity
                  key={freq.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() =>
                    void onUpdatePreferences({
                      feedbackFrequency: freq.id as FeedbackFrequency,
                    })
                  }
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {freq.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.sectionTitle}>Voice Speed</Text>
          <View style={styles.chipRow}>
            {SPEED_OPTIONS.map((spd) => {
              const active = Math.abs(preferences.voiceSpeed - spd) < 0.05;
              return (
                <TouchableOpacity
                  key={spd}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => void onUpdatePreferences({ voiceSpeed: spd })}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {spd === 0.85 ? '0.85× Slow' : spd === 1.0 ? '1.0× Normal' : '1.15× Fast'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>Voice Coaching Enabled</Text>
              <Text style={styles.itemSub}>
                Mute or enable spoken guidance and between-set feedback.
              </Text>
            </View>
            <Switch
              value={preferences.voiceEnabled}
              onValueChange={(val) =>
                void onUpdatePreferences({ voiceEnabled: val })
              }
              trackColor={{ false: '#2B3340', true: Colors.accentLime }}
              thumbColor="#0D0F12"
            />
          </View>

          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>Motivational Cues</Text>
              <Text style={styles.itemSub}>
                Include encouragement milestones during and between sets.
              </Text>
            </View>
            <Switch
              value={preferences.motivationEnabled}
              onValueChange={(val) =>
                void onUpdatePreferences({ motivationEnabled: val })
              }
              trackColor={{ false: '#2B3340', true: Colors.accentLime }}
              thumbColor="#0D0F12"
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
  },
  title: {
    fontSize: Typography.h2Size,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  closeBtn: {
    minHeight: TouchTarget.minHeight,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  closeText: {
    color: Colors.accentLime,
    fontSize: 14,
    fontWeight: '700',
  },
  body: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: 40,
  },
  upgradeBanner: {
    backgroundColor: '#1A2018',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.accentLimeSoft,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  upgradeTitle: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  upgradeDesc: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  upgradeBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upgradeBtnText: {
    color: '#0D0F12',
    fontSize: 14,
    fontWeight: '800',
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginTop: Spacing.xs,
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.borderSubtle,
    padding: Spacing.sm,
  },
  cardSelected: {
    borderColor: Colors.accentLime,
    backgroundColor: '#1A2018',
  },
  coachRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  itemTitle: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  itemSub: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.accentLimeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: {
    color: Colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    backgroundColor: Colors.bgCard,
  },
  chipActive: {
    backgroundColor: Colors.accentLime,
    borderColor: Colors.accentLime,
  },
  chipText: {
    color: Colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#0D0F12',
    fontWeight: '800',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
  },
});
