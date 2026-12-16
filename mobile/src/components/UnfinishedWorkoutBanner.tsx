import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { WorkoutSession } from '../types/workout';
import { formatDurationMs } from '../workouts/workoutFormatting';

interface UnfinishedWorkoutBannerProps {
  session: WorkoutSession | null;
  recoveryError: string | null;
  onResume: () => void;
  onDiscard: () => void;
}

/**
 * Compact banner shown on startup when an unfinished workout snapshot is
 * detected in local storage (or when a corrupt snapshot was safely quarantined).
 */
export const UnfinishedWorkoutBanner: React.FC<UnfinishedWorkoutBannerProps> = ({
  session,
  recoveryError,
  onResume,
  onDiscard,
}) => {
  if (!session && !recoveryError) {
    return null;
  }

  if (!session && recoveryError) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>⚠️ Unfinished Workout Unavailable</Text>
        <Text style={styles.subtitle}>{recoveryError}</Text>
        <TouchableOpacity
          style={[styles.button, styles.discardButton]}
          onPress={onDiscard}
          accessibilityRole="button"
          accessibilityLabel="Clear corrupt unfinished workout snapshot"
        >
          <Text style={styles.discardText}>Dismiss</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!session) {
    return null;
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Unfinished Workout Found</Text>
        <Text style={styles.badge}>
          {session.completedSets.length} sets · {session.totalReps} reps
        </Text>
      </View>
      <Text style={styles.subtitle}>
        {session.name} · Active time {formatDurationMs(session.durations.activeSetDurationMs)}
        {session.activeSet ? ' · Interrupted set paused for safe resume' : ''}
      </Text>
      <View style={styles.buttonRow}>
        <TouchableOpacity
          style={[styles.button, styles.resumeButton]}
          onPress={onResume}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Resume unfinished workout"
        >
          <Text style={styles.resumeText}>Resume Workout</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.button, styles.discardButton]}
          onPress={onDiscard}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Discard unfinished workout"
        >
          <Text style={styles.discardText}>Discard</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    marginTop: 6,
    backgroundColor: 'rgba(26, 26, 26, 0.94)',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FFA726',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFA726',
  },
  badge: {
    fontSize: 11,
    fontWeight: '600',
    color: '#E0E0E0',
  },
  subtitle: {
    fontSize: 11,
    color: '#BDBDBD',
    marginTop: 4,
    marginBottom: 8,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    flex: 1,
    minHeight: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  resumeButton: {
    backgroundColor: '#00E5FF',
  },
  resumeText: {
    color: '#0D0D0D',
    fontSize: 12,
    fontWeight: '700',
  },
  discardButton: {
    backgroundColor: 'rgba(255, 82, 82, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.5)',
  },
  discardText: {
    color: '#FF8A80',
    fontSize: 12,
    fontWeight: '700',
  },
});
