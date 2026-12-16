/**
 * Workout-event feedback rules (STEP 6.1.6, Task 10).
 *
 * Emits deterministic one-time workout milestone messages scoped to workout ID
 * and set ID. Never modifies workout state, never auto-completes sets, and
 * guarantees target-reached fires at most once per set.
 */

import { FeedbackAvailabilityStatus } from '../types/exercise.ts';
import { CameraView } from '../utils/torsoInclination.ts';
import {
  FeedbackCategory,
  FeedbackPriority,
  FeedbackValidationStatus,
  ReferenceEvaluationStatus,
  TrainerReviewStatus,
  type FeedbackRule,
  type FeedbackRuleCandidate,
  type FeedbackValidationMetadata,
} from '../types/feedback.ts';
import { WorkoutSessionStatus } from '../types/workout.ts';

const WORKOUT_OPERATIONAL_VALIDATION: FeedbackValidationMetadata = {
  ruleVersion: '1.0.0',
  supportedExerciseVariant: 'all',
  supportedCameraConditions: [
    CameraView.SIDE,
    CameraView.THREE_QUARTER,
    CameraView.FRONT,
    CameraView.UNKNOWN,
  ],
  requiredMeasurements: [],
  trainerReviewStatus: TrainerReviewStatus.NOT_REQUIRED,
  referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_REQUIRED,
  approvalStatus: FeedbackValidationStatus.OPERATIONAL,
  knownLimitations: ['Reports workout session lifecycle events only.'],
};

export function createWorkoutFeedbackRules(): FeedbackRule[] {
  const targetReachedRule: FeedbackRule = {
    id: 'workout.target_reps_reached',
    displayName: 'Target Repetitions Reached',
    category: FeedbackCategory.WORKOUT_EVENT,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: WORKOUT_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.WORKOUT_MILESTONE,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 1200,
        maxDisplayDurationMs: 3500,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx): FeedbackRuleCandidate | null {
      const session = ctx.workoutSession;
      if (
        !session ||
        session.status !== WorkoutSessionStatus.ACTIVE_SET ||
        !session.activeSet
      ) {
        return null;
      }
      const set = session.activeSet;
      if (set.targetReps > 0 && set.actualReps >= set.targetReps) {
        return {
          semanticId: 'workout.target_reached',
          title: 'Target Reached',
          message: `Reached ${set.targetReps} tracked reps. Complete set when ready or continue.`,
          availability: FeedbackAvailabilityStatus.AVAILABLE,
          isPersistentStatus: false,
          dependsOnLiveMeasurement: false,
          // Strictly once per (workoutId, setId)
          eventKey: `workout:target_reached:${session.id}:${set.id}`,
          supportingDiagnostics: {
            actualReps: set.actualReps,
            targetReps: set.targetReps,
          },
        };
      }
      return null;
    },
  };

  const workoutEventsRule: FeedbackRule = {
    id: 'workout.lifecycle_events',
    displayName: 'Workout Lifecycle Events',
    category: FeedbackCategory.WORKOUT_EVENT,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: WORKOUT_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.WORKOUT_MILESTONE,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: 3000,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx): FeedbackRuleCandidate | null {
      const events = ctx.workoutEvents;
      if (!events || events.length === 0) {
        return null;
      }
      // Process the latest meaningful lifecycle event
      const latest = events[events.length - 1];
      switch (latest.type) {
        case 'WORKOUT_STARTED':
          return {
            semanticId: 'workout.started',
            title: 'Workout Started',
            message: 'Session active. Start your first set when ready.',
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:started:${latest.workoutId}`,
          };
        case 'SET_STARTED':
          return {
            semanticId: 'workout.set_started',
            title: `Set ${latest.setNumber} Started`,
            message: 'Tracking active for this set.',
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:set_started:${latest.workoutId}:${latest.setId}`,
          };
        case 'REP_RECORDED':
          if (latest.actualReps > 0 && latest.actualReps % 5 === 0) {
            return {
              semanticId: 'workout.rep_milestone',
              title: `${latest.actualReps} Reps Tracked`,
              message: `${latest.actualReps} of ${latest.targetReps} target reps completed.`,
              availability: FeedbackAvailabilityStatus.AVAILABLE,
              isPersistentStatus: false,
              dependsOnLiveMeasurement: false,
              eventKey: `workout:rep_milestone:${latest.workoutId}:${latest.setId}:${latest.actualReps}`,
            };
          }
          return null;
        case 'SET_COMPLETED':
          return {
            semanticId: 'workout.set_completed',
            title: 'Set Completed',
            message: `Saved ${latest.actualReps} tracked reps for this set.`,
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:set_completed:${latest.workoutId}:${latest.setId}`,
          };
        case 'REST_STARTED':
          return {
            semanticId: 'workout.rest_started',
            title: 'Rest Started',
            message: `Rest timer running (${latest.durationSec}s).`,
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:rest_started:${latest.workoutId}:${latest.timestampMs}`,
          };
        case 'REST_COMPLETED':
          return {
            semanticId: 'workout.rest_completed',
            title: 'Rest Complete',
            message: 'Ready for your next set whenever you are.',
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:rest_completed:${latest.workoutId}:${latest.timestampMs}`,
          };
        case 'WORKOUT_PAUSED':
          return {
            semanticId: 'workout.paused',
            title: 'Workout Paused',
            message:
              latest.reason === 'background'
                ? 'Paused while app was backgrounded. Resume when ready.'
                : 'Workout paused. Tap Resume to continue.',
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:paused:${latest.workoutId}:${latest.timestampMs}`,
          };
        case 'WORKOUT_RESUMED':
          return {
            semanticId: 'workout.resumed',
            title: 'Workout Resumed',
            message: 'Fresh movement baseline active.',
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:resumed:${latest.workoutId}:${latest.timestampMs}`,
          };
        case 'WORKOUT_FINISHED':
          return {
            semanticId: 'workout.completed',
            title: 'Workout Completed',
            message: `Finished ${latest.totalCompletedSets} sets (${latest.totalReps} tracked reps).`,
            availability: FeedbackAvailabilityStatus.AVAILABLE,
            isPersistentStatus: false,
            dependsOnLiveMeasurement: false,
            eventKey: `workout:finished:${latest.workoutId}`,
          };
        default:
          return null;
      }
    },
  };

  return [targetReachedRule, workoutEventsRule];
}
