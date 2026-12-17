import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ExerciseTrackingMode } from '../types/exercise';
import {
  WORKOUT_REP_DISCLAIMER,
  WorkoutSessionStatus,
  type WorkoutDurationBreakdown,
  type WorkoutSession,
} from '../types/workout';
import {
  formatDurationMs,
  formatSecondsClock,
} from '../workouts/workoutFormatting';

interface WorkoutActiveBannerProps {
  session: WorkoutSession;
  liveDurations: WorkoutDurationBreakdown;
  onStartSet: () => void;
  onCompleteSet: () => void;
  onCompleteSetManually?: () => void;
  onCancelSet: () => void;
  onSkipRest: () => void;
  onAddRestTime: (deltaSec: number) => void;
  onPause: () => void;
  onResume: () => void;
  onNextExercise: () => void;
  onSkipExercise?: () => void;
  onFinishWorkout: () => void;
  onDiscardWorkout: () => void;
}

/**
 * Compact active-workout control panel displayed above the live exercise
 * dashboard. Shows active exercise, set progress, target vs AI-tracked reps,
 * deadline-based rest countdown, and explicit lifecycle actions.
 */
export const WorkoutActiveBanner: React.FC<WorkoutActiveBannerProps> = ({
  session,
  liveDurations,
  onStartSet,
  onCompleteSet,
  onCompleteSetManually,
  onCancelSet,
  onSkipRest,
  onAddRestTime,
  onPause,
  onResume,
  onNextExercise,
  onSkipExercise,
  onFinishWorkout,
  onDiscardWorkout,
}) => {
  const activeExercise = session.exercises[session.activeExerciseIndex];
  const hasNextExercise = session.activeExerciseIndex + 1 < session.exercises.length;
  const activeSet = session.activeSet;
  const completedSetsForExercise = activeExercise?.completedSets.length ?? 0;
  const targetSets = activeExercise?.targetSets ?? 1;
  const displaySetNumber = activeSet
    ? activeSet.setNumber
    : Math.min(completedSetsForExercise + 1, targetSets);
  const isHoldMode =
    activeSet?.trackingMode === ExerciseTrackingMode.HOLD_DURATION ||
    activeExercise?.trackingMode === ExerciseTrackingMode.HOLD_DURATION;
  const targetHoldSec =
    activeSet?.targetHoldDurationSec ?? activeExercise?.targetHoldDurationSec ?? 30;
  const actualHoldSec = activeSet?.actualHoldDurationSec ?? 0;
  const targetReached =
    activeSet !== null &&
    (isHoldMode
      ? targetHoldSec > 0 && actualHoldSec >= targetHoldSec
      : activeSet.actualReps >= activeSet.targetReps);

  return (
    <View style={styles.card}>
      {/* Row 1: Workout name + status + elapsed duration */}
      <View style={styles.topRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.workoutName} numberOfLines={1}>
            {session.name}
          </Text>
          <Text style={styles.metaText}>
            Ex {session.activeExerciseIndex + 1}/{session.exercises.length} ·{' '}
            {activeExercise?.displayName ?? 'Exercise'}
            {activeExercise?.selectedSide ? ` (${activeExercise.selectedSide})` : ''}
          </Text>
        </View>
        <View style={styles.timerBlock}>
          <Text style={styles.statusPill}>{session.status.replace('_', ' ')}</Text>
          <Text style={styles.elapsedText}>
            {formatDurationMs(liveDurations.totalElapsedMs)}
          </Text>
        </View>
      </View>

      {/* Row 2: Set progress & target vs tracked reps or hold duration */}
      <View style={styles.statsRow}>
        <Text style={styles.statText}>
          Set {displaySetNumber}/{targetSets}
        </Text>
        <Text style={styles.statDivider}>·</Text>
        <Text style={styles.statText}>
          {isHoldMode
            ? activeSet
              ? `Hold: ${actualHoldSec.toFixed(1)}s / ${targetHoldSec}s`
              : `Target: ${targetHoldSec}s hold`
            : activeSet
              ? `Tracked: ${activeSet.actualReps} / ${activeSet.targetReps} reps`
              : `Target: ${activeExercise?.targetRepsPerSet ?? 0} reps`}
        </Text>
        <Text style={styles.statDivider}>·</Text>
        <Text style={styles.statText}>
          {isHoldMode
            ? `Total Hold: ${(session.totalHoldDurationSec ?? 0).toFixed(0)}s`
            : `Total: ${session.totalReps}`}
        </Text>
      </View>

      {targetReached ? (
        <View style={styles.targetReachedBanner}>
          <Text style={styles.targetReachedText}>
            {isHoldMode
              ? `Target hold reached (${actualHoldSec.toFixed(1)}s/${targetHoldSec}s) — keep holding or tap Complete Set`
              : `Target reached (${activeSet?.actualReps}/${activeSet?.targetReps}) — keep going or tap Complete Set`}
          </Text>
        </View>
      ) : null}

      {/* Rest Timer View */}
      {session.status === WorkoutSessionStatus.RESTING ? (
        <View style={styles.restBox}>
          <Text style={styles.restLabel}>REST TIMER</Text>
          <Text style={styles.restCountdown}>
            {formatSecondsClock(session.restTimer.remainingSec)}
          </Text>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => onAddRestTime(15)}
              accessibilityRole="button"
              accessibilityLabel="Add 15 seconds rest"
            >
              <Text style={styles.secondaryBtnText}>+15s</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={onSkipRest}
              accessibilityRole="button"
              accessibilityLabel="Skip rest timer"
            >
              <Text style={styles.primaryBtnText}>Skip Rest</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={onPause}
              accessibilityRole="button"
              accessibilityLabel="Pause workout"
            >
              <Text style={styles.secondaryBtnText}>Pause</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* READY Actions */}
      {session.status === WorkoutSessionStatus.READY ? (
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={onStartSet}
            accessibilityRole="button"
            accessibilityLabel="Start next set"
          >
            <Text style={styles.primaryBtnText}>
              Start Set {completedSetsForExercise + 1}
            </Text>
          </TouchableOpacity>
          {hasNextExercise ? (
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={onSkipExercise ?? onNextExercise}
              accessibilityRole="button"
              accessibilityLabel="Skip current exercise"
            >
              <Text style={styles.secondaryBtnText}>Skip Ex</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.finishBtn}
            onPress={onFinishWorkout}
            accessibilityRole="button"
            accessibilityLabel="Finish workout"
          >
            <Text style={styles.finishBtnText}>Finish</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* ACTIVE_SET Actions */}
      {session.status === WorkoutSessionStatus.ACTIVE_SET ? (
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={onCompleteSet}
            accessibilityRole="button"
            accessibilityLabel="Complete active set"
          >
            <Text style={styles.primaryBtnText}>Complete Set</Text>
          </TouchableOpacity>
          {onCompleteSetManually ? (
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={onCompleteSetManually}
              accessibilityRole="button"
              accessibilityLabel="Record set manually"
            >
              <Text style={styles.secondaryBtnText}>Manual</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={onPause}
            accessibilityRole="button"
            accessibilityLabel="Pause active set"
          >
            <Text style={styles.secondaryBtnText}>Pause</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.dangerBtn}
            onPress={onCancelSet}
            accessibilityRole="button"
            accessibilityLabel="Cancel active set"
          >
            <Text style={styles.dangerBtnText}>Cancel Set</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* PAUSED Actions */}
      {session.status === WorkoutSessionStatus.PAUSED ? (
        <View>
          <Text style={styles.pauseHint}>
            Workout paused. Resuming initializes a fresh movement baseline without
            losing completed reps.
          </Text>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={onResume}
              accessibilityRole="button"
              accessibilityLabel="Resume workout"
            >
              <Text style={styles.primaryBtnText}>Resume</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.finishBtn}
              onPress={onFinishWorkout}
              accessibilityRole="button"
              accessibilityLabel="Finish paused workout"
            >
              <Text style={styles.finishBtnText}>Finish</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.dangerBtn}
              onPress={onDiscardWorkout}
              accessibilityRole="button"
              accessibilityLabel="Discard workout"
            >
              <Text style={styles.dangerBtnText}>Discard</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <Text style={styles.disclaimer}>{WORKOUT_REP_DISCLAIMER}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    marginTop: 6,
    backgroundColor: 'rgba(18, 18, 18, 0.92)',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.45)',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  titleBlock: {
    flex: 1,
  },
  workoutName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  metaText: {
    fontSize: 11,
    color: '#B0BEC5',
    marginTop: 1,
  },
  timerBlock: {
    alignItems: 'flex-end',
  },
  statusPill: {
    fontSize: 10,
    fontWeight: '700',
    color: '#00E5FF',
    letterSpacing: 0.4,
  },
  elapsedText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    marginBottom: 8,
  },
  statText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#E0E0E0',
  },
  statDivider: {
    color: '#757575',
  },
  targetReachedBanner: {
    backgroundColor: 'rgba(0, 230, 118, 0.14)',
    borderWidth: 1,
    borderColor: '#00E676',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  targetReachedText: {
    color: '#00E676',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  restBox: {
    backgroundColor: 'rgba(0, 229, 255, 0.08)',
    borderRadius: 10,
    padding: 8,
    marginBottom: 4,
    alignItems: 'center',
  },
  restLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#00E5FF',
    letterSpacing: 0.6,
  },
  restCountdown: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    marginVertical: 2,
    fontVariant: ['tabular-nums'],
  },
  pauseHint: {
    fontSize: 10.5,
    color: '#FFB74D',
    marginBottom: 6,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 6,
    width: '100%',
  },
  primaryBtn: {
    flex: 1.3,
    minHeight: 36,
    backgroundColor: '#00E5FF',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  primaryBtnText: {
    color: '#0D0D0D',
    fontSize: 12,
    fontWeight: '700',
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  secondaryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  finishBtn: {
    flex: 1,
    minHeight: 36,
    backgroundColor: 'rgba(0, 230, 118, 0.18)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#00E676',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  finishBtnText: {
    color: '#00E676',
    fontSize: 12,
    fontWeight: '700',
  },
  dangerBtn: {
    flex: 1,
    minHeight: 36,
    backgroundColor: 'rgba(255, 82, 82, 0.16)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  dangerBtnText: {
    color: '#FF8A80',
    fontSize: 12,
    fontWeight: '700',
  },
  disclaimer: {
    fontSize: 9.5,
    color: 'rgba(189, 189, 189, 0.72)',
    marginTop: 6,
    textAlign: 'center',
  },
});
