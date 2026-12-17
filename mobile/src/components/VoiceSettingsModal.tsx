import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  RepetitionAnnouncementMode,
  VOICE_PITCH_RANGE,
  VOICE_RATE_RANGE,
  VOICE_VOLUME_RANGE,
  type DeviceVoiceInfo,
  type VoiceFeedbackSettings,
} from '../types/voice';
import { listSelectableLanguages } from '../voice/voiceLocalization';

interface VoiceSettingsModalProps {
  visible: boolean;
  settings: VoiceFeedbackSettings;
  availableVoices: readonly DeviceVoiceInfo[];
  isSpeechAvailable: boolean;
  supportsVolumeControl: boolean;
  lastError: string | null;
  onUpdateSettings: (patch: Partial<VoiceFeedbackSettings>) => void;
  onTestVoice: () => void;
  onClose: () => void;
}

const REP_MODE_OPTIONS: Array<{
  value: RepetitionAnnouncementMode;
  label: string;
}> = [
  { value: RepetitionAnnouncementMode.OFF, label: 'Off' },
  { value: RepetitionAnnouncementMode.EVERY_FIVE_REPS, label: 'Every 5' },
  { value: RepetitionAnnouncementMode.EVERY_REP, label: 'Every Rep' },
];

/**
 * Voice coaching configuration modal (STEP 6.1.7, Task 15).
 * Reuses the dark background and cyan accent style. Visual feedback remains
 * active even when voice coaching is disabled.
 */
export const VoiceSettingsModal: React.FC<VoiceSettingsModalProps> = ({
  visible,
  settings,
  availableVoices,
  isSpeechAvailable,
  supportsVolumeControl,
  lastError,
  onUpdateSettings,
  onTestVoice,
  onClose,
}) => {
  const languages = listSelectableLanguages(availableVoices);
  const langPrefix = settings.language.toLowerCase().split('-')[0];
  const matchingVoices = availableVoices
    .filter((v) => v.language.toLowerCase().startsWith(langPrefix))
    .slice(0, 6);

  const adjustNumeric = (
    field: 'speechRate' | 'pitch' | 'volume',
    delta: number,
    min: number,
    max: number,
  ) => {
    const next = Math.min(max, Math.max(min, Math.round((settings[field] + delta) * 10) / 10));
    onUpdateSettings({ [field]: next });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Voice Coaching Settings</Text>
              <Text style={styles.subtitle}>
                {isSpeechAvailable
                  ? 'On-device speech synthesis ready (output only)'
                  : 'Native speech module unavailable in this build'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close voice settings"
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {lastError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>⚠️ {lastError}</Text>
            </View>
          ) : null}

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {/* Master Toggle */}
            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <Text style={styles.rowTitle}>Enable Voice Coaching</Text>
                <Text style={styles.rowSub}>
                  Visual feedback stays active when voice is off.
                </Text>
              </View>
              <Switch
                value={settings.enabled}
                onValueChange={(enabled) => onUpdateSettings({ enabled })}
                trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                thumbColor={settings.enabled ? '#00E5FF' : '#9E9E9E'}
              />
            </View>

            {/* Repetition Announcement Mode */}
            <Text style={styles.sectionLabel}>Repetition Announcements</Text>
            <View style={styles.chipRow}>
              {REP_MODE_OPTIONS.map((opt) => {
                const active = settings.repetitionAnnouncementMode === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() =>
                      onUpdateSettings({ repetitionAnnouncementMode: opt.value })
                    }
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Category Toggles */}
            <View style={styles.toggleRow}>
              <Text style={styles.rowTitle}>Tracking & Camera Guidance</Text>
              <Switch
                value={settings.trackingGuidanceEnabled}
                onValueChange={(trackingGuidanceEnabled) =>
                  onUpdateSettings({ trackingGuidanceEnabled })
                }
                trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                thumbColor={settings.trackingGuidanceEnabled ? '#00E5FF' : '#9E9E9E'}
              />
            </View>

            <View style={styles.toggleRow}>
              <Text style={styles.rowTitle}>Workout Milestones</Text>
              <Switch
                value={settings.workoutAnnouncementsEnabled}
                onValueChange={(workoutAnnouncementsEnabled) =>
                  onUpdateSettings({ workoutAnnouncementsEnabled })
                }
                trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                thumbColor={settings.workoutAnnouncementsEnabled ? '#00E5FF' : '#9E9E9E'}
              />
            </View>

            <View style={styles.toggleRow}>
              <Text style={styles.rowTitle}>Rest Timer Announcements</Text>
              <Switch
                value={settings.restAnnouncementsEnabled}
                onValueChange={(restAnnouncementsEnabled) =>
                  onUpdateSettings({ restAnnouncementsEnabled })
                }
                trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                thumbColor={settings.restAnnouncementsEnabled ? '#00E5FF' : '#9E9E9E'}
              />
            </View>

            <View style={styles.toggleRow}>
              <Text style={styles.rowTitle}>Final 3-2-1 Rest Countdown</Text>
              <Switch
                value={settings.countdownEnabled}
                onValueChange={(countdownEnabled) =>
                  onUpdateSettings({ countdownEnabled })
                }
                trackColor={{ false: '#3E3E3E', true: 'rgba(0, 229, 255, 0.45)' }}
                thumbColor={settings.countdownEnabled ? '#00E5FF' : '#9E9E9E'}
              />
            </View>

            {/* Language Selection */}
            <Text style={styles.sectionLabel}>Language</Text>
            <View style={styles.chipRow}>
              {languages.map((lang) => {
                const active = settings.language === lang.code;
                return (
                  <TouchableOpacity
                    key={lang.code}
                    style={[
                      styles.chip,
                      active && styles.chipActive,
                      !lang.enabled && styles.chipDisabled,
                    ]}
                    disabled={!lang.enabled}
                    onPress={() =>
                      onUpdateSettings({ language: lang.code, voiceIdentifier: null })
                    }
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {lang.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Voice Selection */}
            {matchingVoices.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>Device Voice</Text>
                <View style={styles.chipRow}>
                  <TouchableOpacity
                    style={[
                      styles.chip,
                      settings.voiceIdentifier === null && styles.chipActive,
                    ]}
                    onPress={() => onUpdateSettings({ voiceIdentifier: null })}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        settings.voiceIdentifier === null && styles.chipTextActive,
                      ]}
                    >
                      System Default
                    </Text>
                  </TouchableOpacity>
                  {matchingVoices.map((v) => {
                    const active = settings.voiceIdentifier === v.identifier;
                    return (
                      <TouchableOpacity
                        key={v.identifier}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => onUpdateSettings({ voiceIdentifier: v.identifier })}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                          numberOfLines={1}
                        >
                          {v.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}

            {/* Speech Rate, Pitch & Volume */}
            <View style={styles.stepperRow}>
              <View style={styles.stepperBox}>
                <Text style={styles.stepperLabel}>Rate ({settings.speechRate.toFixed(1)}x)</Text>
                <View style={styles.stepperControls}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() =>
                      adjustNumeric(
                        'speechRate',
                        -0.1,
                        VOICE_RATE_RANGE.min,
                        VOICE_RATE_RANGE.max,
                      )
                    }
                  >
                    <Text style={styles.stepBtnText}>-</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() =>
                      adjustNumeric(
                        'speechRate',
                        0.1,
                        VOICE_RATE_RANGE.min,
                        VOICE_RATE_RANGE.max,
                      )
                    }
                  >
                    <Text style={styles.stepBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.stepperBox}>
                <Text style={styles.stepperLabel}>Pitch ({settings.pitch.toFixed(1)})</Text>
                <View style={styles.stepperControls}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() =>
                      adjustNumeric(
                        'pitch',
                        -0.1,
                        VOICE_PITCH_RANGE.min,
                        VOICE_PITCH_RANGE.max,
                      )
                    }
                  >
                    <Text style={styles.stepBtnText}>-</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() =>
                      adjustNumeric(
                        'pitch',
                        0.1,
                        VOICE_PITCH_RANGE.min,
                        VOICE_PITCH_RANGE.max,
                      )
                    }
                  >
                    <Text style={styles.stepBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {supportsVolumeControl ? (
                <View style={styles.stepperBox}>
                  <Text style={styles.stepperLabel}>
                    Vol ({Math.round(settings.volume * 100)}%)
                  </Text>
                  <View style={styles.stepperControls}>
                    <TouchableOpacity
                      style={styles.stepBtn}
                      onPress={() =>
                        adjustNumeric(
                          'volume',
                          -0.1,
                          VOICE_VOLUME_RANGE.min,
                          VOICE_VOLUME_RANGE.max,
                        )
                      }
                    >
                      <Text style={styles.stepBtnText}>-</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.stepBtn}
                      onPress={() =>
                        adjustNumeric(
                          'volume',
                          0.1,
                          VOICE_VOLUME_RANGE.min,
                          VOICE_VOLUME_RANGE.max,
                        )
                      }
                    >
                      <Text style={styles.stepBtnText}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>

            {!supportsVolumeControl ? (
              <Text style={styles.platformNote}>
                Voice volume on Android/iOS follows your device media volume.
              </Text>
            ) : null}
          </ScrollView>

          <TouchableOpacity
            style={[
              styles.testButton,
              !isSpeechAvailable && styles.testButtonDisabled,
            ]}
            disabled={!isSpeechAvailable}
            onPress={onTestVoice}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Test voice output"
          >
            <Text style={styles.testButtonText}>🔊 Test Voice</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    maxHeight: '88%',
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 11,
    color: '#9E9E9E',
    marginTop: 2,
  },
  closeBtn: {
    padding: 8,
  },
  closeBtnText: {
    fontSize: 16,
    color: '#BDBDBD',
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: 'rgba(255, 82, 82, 0.16)',
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  errorText: {
    color: '#FF8A80',
    fontSize: 11.5,
  },
  scroll: {
    maxHeight: 400,
    marginBottom: 12,
  },
  scrollContent: {
    gap: 10,
    paddingBottom: 6,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#202020',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  toggleText: {
    flex: 1,
    paddingRight: 8,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  rowSub: {
    fontSize: 10.5,
    color: '#9E9E9E',
    marginTop: 1,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B0BEC5',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: '#242424',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  chipActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.18)',
    borderColor: '#00E5FF',
  },
  chipDisabled: {
    opacity: 0.4,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#BDBDBD',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  stepperRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  stepperBox: {
    flex: 1,
    backgroundColor: '#202020',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
  },
  stepperLabel: {
    fontSize: 11,
    color: '#E0E0E0',
    fontWeight: '600',
    marginBottom: 6,
  },
  stepperControls: {
    flexDirection: 'row',
    gap: 10,
  },
  stepBtn: {
    width: 30,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#2F2F2F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  platformNote: {
    fontSize: 10.5,
    color: '#9E9E9E',
    textAlign: 'center',
  },
  testButton: {
    backgroundColor: '#00E5FF',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  testButtonDisabled: {
    opacity: 0.4,
  },
  testButtonText: {
    color: '#0D0D0D',
    fontSize: 14,
    fontWeight: '700',
  },
});
