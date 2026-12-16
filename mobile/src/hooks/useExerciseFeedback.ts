/**
 * React hook connecting FeedbackEngine to live exercise tracking and workout
 * session state (STEP 6.1.6, Task 12).
 *
 * - Maintains a single stable FeedbackEngine instance per mount.
 * - Avoids unnecessary React re-renders on every camera frame by only updating
 *   visible state when primary/milestone messages or availability actually change.
 * - Resets live feedback on exercise switch, side switch, camera switch,
 *   tracker-generation change, and AppState backgrounding.
 * - Supports optional `FeedbackDeliveryChannel` consumers for STEP 6.1.7 voice.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';

import { createDefaultFeedbackRegistry } from '../feedback/defaultFeedbackRegistry.ts';
import { FeedbackEngine } from '../feedback/feedbackEngine.ts';
import type {
  AnatomicalSide,
  ExerciseFrameOutput,
  ExerciseTypeId,
} from '../types/exercise.ts';
import { FeedbackAvailabilityStatus } from '../types/exercise.ts';
import type {
  FeedbackDeliveryChannel,
  FeedbackEvaluationResult,
} from '../types/feedback.ts';
import type {
  WorkoutSession,
  WorkoutSessionEvent,
} from '../types/workout.ts';

export interface UseExerciseFeedbackParams {
  exerciseId: ExerciseTypeId;
  trackerGeneration: number;
  output: ExerciseFrameOutput<any, any> | null;
  isPersonDetected: boolean;
  isStale: boolean;
  selectedSide: AnatomicalSide | null;
  workoutSession: WorkoutSession | null;
  lastWorkoutEvent?: WorkoutSessionEvent | null;
  deliveryChannels?: readonly FeedbackDeliveryChannel[];
}

export interface UseExerciseFeedbackResult {
  result: FeedbackEvaluationResult;
  resetForCameraSwitch: () => void;
  resetAllFeedback: () => void;
}

function createInitialResult(): FeedbackEvaluationResult {
  return {
    timestampMs: 0,
    overallAvailability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
    primaryMessage: null,
    milestoneMessage: null,
    activeMessages: [],
    newEvents: [],
    suppressed: [],
    diagnosticHistory: [],
  };
}

function hasVisibleFeedbackChanged(
  prev: FeedbackEvaluationResult,
  next: FeedbackEvaluationResult,
): boolean {
  if (prev.overallAvailability !== next.overallAvailability) return true;
  if (prev.primaryMessage?.eventId !== next.primaryMessage?.eventId) return true;
  if (prev.primaryMessage?.message !== next.primaryMessage?.message) return true;
  if (prev.milestoneMessage?.eventId !== next.milestoneMessage?.eventId) return true;
  if (prev.milestoneMessage?.message !== next.milestoneMessage?.message) return true;
  if (prev.suppressed.length !== next.suppressed.length) return true;
  return false;
}

export function useExerciseFeedback(
  params: UseExerciseFeedbackParams,
): UseExerciseFeedbackResult {
  const {
    exerciseId,
    trackerGeneration,
    output,
    isPersonDetected,
    isStale,
    selectedSide,
    workoutSession,
    lastWorkoutEvent = null,
    deliveryChannels,
  } = params;

  const engineRef = useRef<FeedbackEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new FeedbackEngine({
      registry: createDefaultFeedbackRegistry(),
      allowApprovedCorrectiveRules: false,
    });
  }

  const lastDeliveredWorkoutEventRef = useRef<WorkoutSessionEvent | null>(null);
  const [result, setResult] = useState<FeedbackEvaluationResult>(createInitialResult);

  const deliverNewEvents = useCallback(
    (evalResult: FeedbackEvaluationResult) => {
      if (!deliveryChannels || deliveryChannels.length === 0) return;
      for (const msg of evalResult.newEvents) {
        for (const channel of deliveryChannels) {
          if (channel.isAvailable() && channel.canDeliver(msg)) {
            void channel.deliver(msg);
          }
        }
      }
    },
    [deliveryChannels],
  );

  // Evaluate feedback on input changes without triggering unneeded React renders
  useEffect(() => {
    const nowMs = Date.now();
    const freshWorkoutEvents: WorkoutSessionEvent[] = [];
    if (
      lastWorkoutEvent &&
      lastWorkoutEvent !== lastDeliveredWorkoutEventRef.current
    ) {
      lastDeliveredWorkoutEventRef.current = lastWorkoutEvent;
      freshWorkoutEvents.push(lastWorkoutEvent);
    }

    const next = engineRef.current!.evaluate({
      timestampMs: nowMs,
      expectedExerciseId: exerciseId,
      expectedTrackerGeneration: trackerGeneration,
      output,
      outputTrackerGeneration: trackerGeneration,
      isPersonDetected,
      isStale,
      selectedSide,
      workoutSession,
      workoutStatus: workoutSession?.status ?? null,
      workoutEvents: freshWorkoutEvents,
    });

    deliverNewEvents(next);
    setResult((prev) => (hasVisibleFeedbackChanged(prev, next) ? next : prev));
  }, [
    exerciseId,
    trackerGeneration,
    output,
    isPersonDetected,
    isStale,
    selectedSide,
    workoutSession,
    lastWorkoutEvent,
    deliverNewEvents,
  ]);

  // Lightweight expiry timer only while a timed milestone banner is visible
  const hasTimedMilestone =
    result.milestoneMessage !== null &&
    result.milestoneMessage.expiresAtMs !== null;

  useEffect(() => {
    if (!hasTimedMilestone) {
      return undefined;
    }
    const timer = setInterval(() => {
      const next = engineRef.current!.evaluate({
        timestampMs: Date.now(),
        expectedExerciseId: exerciseId,
        expectedTrackerGeneration: trackerGeneration,
        output,
        outputTrackerGeneration: trackerGeneration,
        isPersonDetected,
        isStale,
        selectedSide,
        workoutSession,
        workoutStatus: workoutSession?.status ?? null,
      });
      setResult((prev) => (hasVisibleFeedbackChanged(prev, next) ? next : prev));
    }, 500);
    return () => clearInterval(timer);
  }, [
    hasTimedMilestone,
    exerciseId,
    trackerGeneration,
    output,
    isPersonDetected,
    isStale,
    selectedSide,
    workoutSession,
  ]);

  // Invalidate live measurement-dependent feedback on app backgrounding
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        engineRef.current!.resetLiveFeedback('app_backgrounded', Date.now());
      }
    });
    return () => sub.remove();
  }, []);

  const resetForCameraSwitch = useCallback(() => {
    engineRef.current!.resetLiveFeedback('camera_switched', Date.now());
  }, []);

  const resetAllFeedback = useCallback(() => {
    engineRef.current!.reset();
    setResult(createInitialResult());
  }, []);

  return {
    result,
    resetForCameraSwitch,
    resetAllFeedback,
  };
}
