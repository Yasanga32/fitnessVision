import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FeedbackAvailabilityStatus } from '../types/exercise';
import {
  FeedbackCategory,
  type FeedbackEvaluationResult,
  type FeedbackMessage,
} from '../types/feedback';

interface ExerciseFeedbackBannerProps {
  evaluation: FeedbackEvaluationResult;
}

function getToneForMessage(message: FeedbackMessage): {
  icon: string;
  accent: string;
  bg: string;
  border: string;
} {
  if (message.category === FeedbackCategory.TRACKING_STATUS) {
    if (message.availability === FeedbackAvailabilityStatus.AVAILABLE) {
      // Neutral cyan — deliberately NOT green so tracking availability is never mistaken for "correct form"
      return {
        icon: '◎',
        accent: '#00E5FF',
        bg: 'rgba(18, 18, 18, 0.88)',
        border: 'rgba(0, 229, 255, 0.35)',
      };
    }
    return {
      icon: '⚠️',
      accent: '#FFB74D',
      bg: 'rgba(34, 24, 14, 0.92)',
      border: 'rgba(255, 183, 77, 0.55)',
    };
  }

  if (
    message.category === FeedbackCategory.MEASUREMENT_AVAILABILITY ||
    message.category === FeedbackCategory.CAMERA_GUIDANCE
  ) {
    return {
      icon: '📷',
      accent: '#FFD54F',
      bg: 'rgba(28, 25, 16, 0.92)',
      border: 'rgba(255, 213, 79, 0.45)',
    };
  }

  return {
    icon: '•',
    accent: '#00E5FF',
    bg: 'rgba(18, 18, 18, 0.9)',
    border: 'rgba(0, 229, 255, 0.4)',
  };
}

/**
 * Compact, high-contrast real-time feedback banner for tracking guidance and
 * one-time workout milestones. Never displays form scores, injury-risk claims,
 * or unvalidated corrective technique advice.
 */
export const ExerciseFeedbackBanner: React.FC<ExerciseFeedbackBannerProps> = ({
  evaluation,
}) => {
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const primary = evaluation.primaryMessage;
  const milestone = evaluation.milestoneMessage;

  if (!primary && !milestone) {
    return null;
  }

  const tone = primary ? getToneForMessage(primary) : null;

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      {/* One-time non-contradictory workout / movement milestone pill */}
      {milestone ? (
        <View
          style={styles.milestonePill}
          accessible
          accessibilityRole="alert"
          accessibilityLabel={`${milestone.title}. ${milestone.message}`}
        >
          <Text style={styles.milestoneTitle}>★ {milestone.title}</Text>
          <Text style={styles.milestoneText} numberOfLines={1}>
            {milestone.message}
          </Text>
        </View>
      ) : null}

      {/* Primary persistent tracking / camera guidance banner */}
      {primary && tone ? (
        <View
          style={[
            styles.card,
            { backgroundColor: tone.bg, borderColor: tone.border },
          ]}
          accessible
          accessibilityLabel={`${primary.title}. ${primary.message}`}
        >
          <View style={styles.row}>
            <Text style={[styles.icon, { color: tone.accent }]}>{tone.icon}</Text>
            <View style={styles.textBlock}>
              <Text style={[styles.title, { color: tone.accent }]} numberOfLines={1}>
                {primary.title}
              </Text>
              <Text style={styles.message} numberOfLines={2}>
                {primary.message}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.diagToggle}
              onPress={() => setShowDiagnostics((prev) => !prev)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Toggle feedback diagnostics"
            >
              <Text style={styles.diagToggleText}>
                {showDiagnostics ? 'HIDE' : 'INFO'}
              </Text>
            </TouchableOpacity>
          </View>

          {showDiagnostics ? (
            <View style={styles.diagBox}>
              <Text style={styles.diagLine}>
                Rule: {primary.ruleId} · Availability: {evaluation.overallAvailability}
              </Text>
              <Text style={styles.diagLine}>
                Suppressed rules: {evaluation.suppressed.length} · History:{' '}
                {evaluation.diagnosticHistory.length}
              </Text>
              <Text style={styles.diagDisclaimer}>
                Operational tracking guidance only — not corrective form or safety advice.
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    marginTop: 6,
    gap: 5,
  },
  milestonePill: {
    backgroundColor: 'rgba(0, 229, 255, 0.16)',
    borderWidth: 1,
    borderColor: '#00E5FF',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  milestoneTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#00E5FF',
  },
  milestoneText: {
    fontSize: 11,
    color: '#E0F7FA',
    marginTop: 1,
  },
  card: {
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  icon: {
    fontSize: 16,
    fontWeight: '700',
  },
  textBlock: {
    flex: 1,
  },
  title: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  message: {
    fontSize: 11.5,
    color: '#EEEEEE',
    marginTop: 1,
  },
  diagToggle: {
    paddingVertical: 4,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  diagToggleText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#BDBDBD',
  },
  diagBox: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    gap: 2,
  },
  diagLine: {
    fontSize: 10,
    color: '#B0BEC5',
  },
  diagDisclaimer: {
    fontSize: 9.5,
    color: '#9E9E9E',
    marginTop: 2,
  },
});
