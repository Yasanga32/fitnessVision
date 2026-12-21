import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import {
  CoachSafetyStatus,
  type CoachAction,
  type CoachMessage,
  type DailyCoachingBrief,
  type WeeklyCoachingReport,
} from '../coach/coachTypes';
import { SUGGESTED_COACH_QUESTIONS } from '../coach/coachIntentResolver';

interface CoachModalProps {
  visible: boolean;
  messages: readonly CoachMessage[];
  dailyBrief?: DailyCoachingBrief | null;
  weeklyReport?: WeeklyCoachingReport | null;
  isBusy: boolean;
  onClose: () => void;
  onAsk: (query: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onExecuteAction: (action: CoachAction) => void;
}

/**
 * Offline Rule-Based fitnessVision Coach Modal (STEP 7.6, Section 13).
 * Preserves dark-charcoal/lime design system; clearly discloses offline
 * rule-based nature (not a generative LLM or medical professional).
 */
export const CoachModal: React.FC<CoachModalProps> = ({
  visible,
  messages,
  dailyBrief = null,
  weeklyReport = null,
  isBusy,
  onClose,
  onAsk,
  onClearHistory,
  onExecuteAction,
}) => {
  const [draft, setDraft] = useState('');
  const [showReports, setShowReports] = useState(false);

  const handleSend = async (textOverride?: string) => {
    const query = (textOverride ?? draft).trim();
    if (!query || isBusy) return;
    if (!textOverride) setDraft('');
    await onAsk(query);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>fitnessVision Coach</Text>
              <Text style={styles.subtitle}>
                Offline Rule-Based Coach · Grounded in Local Data · Not Medical Advice
              </Text>
            </View>
            <View style={styles.headerBtns}>
              {dailyBrief || weeklyReport ? (
                <TouchableOpacity
                  onPress={() => setShowReports((prev) => !prev)}
                  style={styles.headerAction}
                  accessibilityRole="button"
                  accessibilityLabel={showReports ? 'Hide coaching reports' : 'Show daily and weekly reports'}
                >
                  <Text style={styles.clearText}>
                    {showReports ? 'Hide Brief' : 'Reports'}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {messages.length > 0 ? (
                <TouchableOpacity
                  onPress={() => void onClearHistory()}
                  style={styles.headerAction}
                  accessibilityRole="button"
                  accessibilityLabel="Clear coach conversation"
                >
                  <Text style={styles.clearText}>Clear</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={onClose}
                style={styles.headerAction}
                accessibilityRole="button"
                accessibilityLabel="Close fitnessVision Coach"
              >
                <Text style={styles.closeText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>

          {showReports && (dailyBrief || weeklyReport) ? (
            <View style={styles.reportDrawer}>
              {dailyBrief ? (
                <View style={styles.reportCard}>
                  <Text style={styles.headline}>Daily Brief · {dailyBrief.title}</Text>
                  <Text style={styles.coachText}>{dailyBrief.summary}</Text>
                  <Text style={styles.limitText}>{dailyBrief.recoveryNote}</Text>
                </View>
              ) : null}
              {weeklyReport ? (
                <View style={styles.reportCard}>
                  <Text style={styles.headline}>
                    Weekly Report ({weeklyReport.isPartialWeek ? 'In Progress' : 'Completed'})
                  </Text>
                  <Text style={styles.coachText}>
                    {weeklyReport.completedWorkouts} workout(s) · {weeklyReport.totalReps} reps ·{' '}
                    {weeklyReport.totalHoldSec}s hold
                  </Text>
                  <Text style={styles.limitText}>{weeklyReport.nextWeekFocus}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Conversation Scroll */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {messages.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Ask your offline coach</Text>
                <Text style={styles.emptySub}>
                  Ask about today&apos;s recommended workout, weekly plan, personal
                  records, recovery estimate, progression, or 2D camera tracking.
                </Text>
              </View>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'USER';
                const resp = msg.response;
                const isSafetyAlert =
                  resp && resp.safetyStatus !== CoachSafetyStatus.SAFE;

                return (
                  <View
                    key={msg.id}
                    style={[
                      styles.bubble,
                      isUser ? styles.userBubble : styles.coachBubble,
                      isSafetyAlert && styles.safetyBubble,
                    ]}
                  >
                    {!isUser && resp ? (
                      <Text
                        style={[
                          styles.headline,
                          isSafetyAlert && styles.safetyHeadline,
                        ]}
                      >
                        {resp.headline}
                      </Text>
                    ) : null}
                    <Text
                      style={isUser ? styles.userText : styles.coachText}
                    >
                      {msg.text}
                    </Text>

                    {!isUser && resp && resp.observations.length > 0 ? (
                      <View style={styles.obsList}>
                        {resp.observations.map((obs, idx) => (
                          <Text key={idx} style={styles.obsText}>
                            • {obs}
                          </Text>
                        ))}
                      </View>
                    ) : null}

                    {!isUser && resp && resp.evidence.length > 0 ? (
                      <View style={styles.evidenceRow}>
                        {resp.evidence.slice(0, 3).map((ev, idx) => (
                          <Text key={idx} style={styles.evidenceChip}>
                            {ev.label}: {ev.value}
                            {ev.unit ? ` ${ev.unit}` : ''}
                          </Text>
                        ))}
                      </View>
                    ) : null}

                    {!isUser && resp && resp.actions.length > 0 ? (
                      <View style={styles.actionRow}>
                        {resp.actions.map((act) => (
                          <TouchableOpacity
                            key={act.id}
                            style={styles.actionBtn}
                            onPress={() => onExecuteAction(act)}
                          >
                            <Text style={styles.actionBtnText}>{act.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ) : null}

                    {!isUser && resp && resp.limitations.length > 0 ? (
                      <Text style={styles.limitText}>
                        {resp.limitations[0]}
                      </Text>
                    ) : null}
                  </View>
                );
              })
            )}

            {/* Suggested Questions */}
            <View style={styles.suggestSection}>
              <Text style={styles.suggestLabel}>Suggested Questions</Text>
              <View style={styles.chipWrap}>
                {SUGGESTED_COACH_QUESTIONS.map((q) => (
                  <TouchableOpacity
                    key={q}
                    style={styles.chip}
                    onPress={() => void handleSend(q)}
                  >
                    <Text style={styles.chipText}>{q}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </ScrollView>

          {/* Input Bar */}
          <View style={styles.inputBar}>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder="Ask about workouts, progress, or camera setup..."
              placeholderTextColor={Colors.textMuted}
              returnKeyType="send"
              onSubmitEditing={() => void handleSend()}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!draft.trim() || isBusy) && styles.disabled]}
              disabled={!draft.trim() || isBusy}
              onPress={() => void handleSend()}
            >
              <Text style={styles.sendText}>{isBusy ? '...' : 'Ask'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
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
    padding: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '800',
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
  },
  headerBtns: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  headerAction: {
    minHeight: TouchTarget.minHeight,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  reportDrawer: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
    backgroundColor: Colors.bgElevated,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
  },
  reportCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 3,
  },
  clearText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  closeText: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  emptyBox: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 6,
  },
  emptyTitle: {
    color: Colors.accentLime,
    fontSize: Typography.h2Size,
    fontWeight: '800',
  },
  emptySub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  bubble: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 6,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    backgroundColor: Colors.accentLime,
  },
  coachBubble: {
    alignSelf: 'flex-start',
    width: '100%',
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  safetyBubble: {
    borderColor: '#C62828',
    backgroundColor: '#241416',
  },
  headline: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '800',
  },
  safetyHeadline: {
    color: '#FF8A80',
  },
  userText: {
    color: Colors.textOnLime,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  coachText: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    lineHeight: 19,
  },
  obsList: {
    gap: 3,
    marginTop: 2,
  },
  obsText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
  },
  evidenceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  evidenceChip: {
    color: Colors.textPrimary,
    backgroundColor: Colors.bgElevated,
    fontSize: Typography.microSize,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  actionBtn: {
    minHeight: TouchTarget.minHeight - 8,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  actionBtnText: {
    color: Colors.textOnLime,
    fontSize: Typography.captionSize,
    fontWeight: '800',
  },
  limitText: {
    color: Colors.textMuted,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 2,
  },
  suggestSection: {
    marginTop: Spacing.md,
    gap: 8,
  },
  suggestLabel: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.bgCard,
  },
  chipText: {
    color: Colors.textPrimary,
    fontSize: Typography.microSize,
    fontWeight: '600',
  },
  inputBar: {
    flexDirection: 'row',
    padding: Spacing.md,
    gap: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    backgroundColor: Colors.bgPrimary,
  },
  input: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
  },
  sendBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.lg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.bodySize,
  },
  disabled: {
    opacity: 0.45,
  },
});
