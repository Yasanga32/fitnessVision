/**
 * Framework-agnostic Exercise Tracker Lifecycle Manager.
 *
 * Manages active exercise selection, tracker instantiation, state isolation
 * across exercise switches, tracking-loss handling, and safe handling of
 * unregistered or unimplemented exercise placeholders.
 */

import {
  CommonMovementStage,
  ExerciseId,
  ExerciseSelectionReason,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
} from '../types/exercise.ts';
import type {
  ExerciseDefinition,
  ExerciseFrameInput,
  ExerciseFrameOutput,
  ExerciseSelectionReason as ExerciseSelectionReasonType,
  ExerciseSelectionStatus,
  ExerciseTracker,
  ExerciseTypeId,
} from '../types/exercise.ts';
import { CameraView } from '../utils/torsoInclination.ts';
import { defaultExerciseRegistry, type ExerciseRegistry } from './registry.ts';

export interface ExerciseTrackerManagerOptions {
  registry?: ExerciseRegistry;
  initialExerciseId?: ExerciseTypeId;
  trackerOptions?: unknown;
}

export interface SelectExerciseOptions {
  trackerOptions?: unknown;
  forceReinitialize?: boolean;
}

export function createUnsupportedExerciseOutput(
  exerciseId: ExerciseTypeId,
  _reason: ExerciseSelectionReasonType,
  message: string,
  timestampSec: number = 0
): ExerciseFrameOutput<string, Record<string, unknown>> {
  return {
    exerciseId,
    lifecycleStatus: TrackerLifecycleStatus.UNSUPPORTED,
    stage: {
      stage: CommonMovementStage.UNSUPPORTED,
      previousStage: null,
      stageChanged: false,
      source: 'none',
    },
    repetition: {
      reps: 0,
      isInProgress: false,
      isReady: false,
      repJustCompleted: false,
    },
    reliability: {
      level: TrackingReliabilityLevel.UNRELIABLE,
      isReliableForStaging: false,
      isTrackingLost: false,
      cameraView: CameraView.UNKNOWN,
      isSupportedView: false,
      activeSide: 'none',
      reasons: [message],
    },
    measurements: {},
    measurementAvailability: {},
    feedback: [],
    diagnostics: {
      exerciseId,
      timestampSec,
      hasPoseLandmarks: false,
      hasValidFrameDimensions: false,
      reliableJointKeys: [],
      unreliableJointKeys: [],
      activeSource: 'none',
      cameraView: CameraView.UNKNOWN,
      notes: [message],
    },
  };
}

export class ExerciseTrackerManager {
  private readonly registry: ExerciseRegistry;
  private activeExerciseId: ExerciseTypeId = ExerciseId.UNKNOWN;
  private activeDefinition: ExerciseDefinition<any, any, any> | null = null;
  private activeTracker: ExerciseTracker<any, any> | null = null;
  private selectionStatus: ExerciseSelectionStatus = {
    selectedExerciseId: ExerciseId.UNKNOWN,
    isSupported: false,
    isImplemented: false,
    reason: ExerciseSelectionReason.NOT_REGISTERED,
    message: 'No exercise selected.',
  };
  private lastOutput: ExerciseFrameOutput<any, any>;

  constructor(options: ExerciseTrackerManagerOptions = {}) {
    this.registry = options.registry ?? defaultExerciseRegistry;
    this.lastOutput = createUnsupportedExerciseOutput(
      ExerciseId.UNKNOWN,
      ExerciseSelectionReason.NOT_REGISTERED,
      'No exercise selected.'
    );

    const initialId = options.initialExerciseId ?? ExerciseId.SQUAT;
    this.selectExercise(initialId, {
      trackerOptions: options.trackerOptions,
    });
  }

  selectExercise(
    exerciseId: ExerciseTypeId,
    options: SelectExerciseOptions = {}
  ): ExerciseSelectionStatus {
    // Idempotent selection when the same implemented exercise is already active
    if (
      exerciseId === this.activeExerciseId &&
      this.activeTracker !== null &&
      !options.forceReinitialize
    ) {
      return { ...this.selectionStatus };
    }

    // Clear and dispose previous tracker session to guarantee zero state leakage
    if (this.activeTracker !== null) {
      this.activeTracker.resetSession();
      this.activeTracker = null;
    }

    const result = this.registry.tryCreateTracker(
      exerciseId,
      options.trackerOptions
    );

    if (result.ok) {
      this.activeExerciseId = exerciseId;
      this.activeDefinition = result.definition;
      this.activeTracker = result.tracker;
      this.selectionStatus = {
        selectedExerciseId: exerciseId,
        isSupported: true,
        isImplemented: true,
        reason: null,
        message: null,
      };
      this.lastOutput = result.tracker.getSnapshot();
    } else {
      this.activeExerciseId = exerciseId;
      this.activeDefinition = result.definition ?? null;
      this.activeTracker = null;
      this.selectionStatus = {
        selectedExerciseId: exerciseId,
        isSupported: result.reason === ExerciseSelectionReason.NOT_IMPLEMENTED,
        isImplemented: false,
        reason: result.reason,
        message: result.message,
      };
      this.lastOutput = createUnsupportedExerciseOutput(
        exerciseId,
        result.reason,
        result.message
      );
    }

    return { ...this.selectionStatus };
  }

  update(input: ExerciseFrameInput): ExerciseFrameOutput<any, any> {
    if (this.activeTracker) {
      this.lastOutput = this.activeTracker.update(input);
      return this.lastOutput;
    }

    this.lastOutput = {
      ...this.lastOutput,
      diagnostics: {
        ...this.lastOutput.diagnostics,
        timestampSec: input.timestampSec,
        hasPoseLandmarks: (input.landmarks?.length ?? 0) >= 33,
        hasValidFrameDimensions:
          (input.frameDimensions?.width ?? 0) > 0 &&
          (input.frameDimensions?.height ?? 0) > 0,
      },
    };
    return this.lastOutput;
  }

  handleTrackingLoss(timestampSec: number = 0): ExerciseFrameOutput<any, any> {
    if (this.activeTracker) {
      this.lastOutput = this.activeTracker.handleTrackingLoss(timestampSec);
      return this.lastOutput;
    }
    return this.lastOutput;
  }

  resetInProgressRep(): void {
    if (this.activeTracker) {
      this.activeTracker.resetInProgressRep();
      this.lastOutput = this.activeTracker.getSnapshot();
    }
  }

  resetReps(): void {
    if (this.activeTracker) {
      this.activeTracker.resetReps();
      this.lastOutput = this.activeTracker.getSnapshot();
    }
  }

  resetSession(): void {
    if (this.activeTracker) {
      this.activeTracker.resetSession();
      this.lastOutput = this.activeTracker.getSnapshot();
    }
  }

  getActiveExerciseId(): ExerciseTypeId {
    return this.activeExerciseId;
  }

  getActiveDefinition(): ExerciseDefinition<any, any, any> | null {
    return this.activeDefinition;
  }

  getActiveTracker(): ExerciseTracker<any, any> | null {
    return this.activeTracker;
  }

  getSelectionStatus(): ExerciseSelectionStatus {
    return { ...this.selectionStatus };
  }

  getSnapshot(): ExerciseFrameOutput<any, any> {
    return this.lastOutput;
  }

  listAvailableExercises(): ExerciseDefinition<any, any, any>[] {
    return this.registry.listAvailable();
  }

  listAllExercises(): ExerciseDefinition<any, any, any>[] {
    return this.registry.listAll();
  }
}
