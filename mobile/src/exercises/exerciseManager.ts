/**
 * Framework-agnostic Exercise Tracker Lifecycle Manager.
 *
 * Manages active exercise selection, tracker instantiation, state isolation
 * across exercise switches, tracking-loss handling, and safe handling of
 * unregistered or unimplemented exercise placeholders.
 */

import {
  AnatomicalSide,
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
import { BicepCurlExerciseTracker } from './bicepCurlTracker.ts';
import { PushUpExerciseTracker } from './pushUpTracker.ts';
import { PlankExerciseTracker } from './plankTracker.ts';
import { GluteBridgeExerciseTracker } from './gluteBridgeTracker.ts';
import { LungeExerciseTracker } from './lungeTracker.ts';
import { CalfRaiseExerciseTracker } from './calfRaiseTracker.ts';
import { ShoulderPressExerciseTracker } from './shoulderPressTracker.ts';
import { LateralRaiseExerciseTracker } from './lateralRaiseTracker.ts';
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
  private trackerGeneration: number = 0;
  private lastAcceptedTimestampSec: number = -1;
  private duplicateFramesRejected: number = 0;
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
    // Same implemented exercise already active: apply any explicit side/arm option
    // without wiping completed reps; otherwise keep active session intact (idempotent).
    if (
      exerciseId === this.activeExerciseId &&
      this.activeTracker !== null &&
      !options.forceReinitialize
    ) {
      const requestedSide = this.extractRequestedSide(options.trackerOptions);
      if (requestedSide !== null) {
        this.setActiveSide(requestedSide);
      }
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
      this.trackerGeneration += 1;
      this.lastAcceptedTimestampSec = -1;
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
      this.trackerGeneration += 1;
      this.lastAcceptedTimestampSec = -1;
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
      // Reject strictly backward or duplicate positive timestamps within the same
      // tracker generation to protect all 10 trackers against duplicate frame delivery.
      // Preserves timestampSec === 0 for static unit fixtures.
      const ts = input.timestampSec;
      if (
        typeof ts === 'number' &&
        Number.isFinite(ts) &&
        ts > 0 &&
        this.lastAcceptedTimestampSec > 0 &&
        ts <= this.lastAcceptedTimestampSec
      ) {
        this.duplicateFramesRejected += 1;
        return this.lastOutput;
      }
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
        this.lastAcceptedTimestampSec = ts;
      }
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
    this.lastAcceptedTimestampSec = -1;
    if (this.activeTracker) {
      this.activeTracker.resetInProgressRep();
      this.lastOutput = this.activeTracker.getSnapshot();
    }
  }

  getDuplicateFramesRejected(): number {
    return this.duplicateFramesRejected;
  }

  resetReps(): void {
    this.lastAcceptedTimestampSec = -1;
    if (this.activeTracker) {
      this.activeTracker.resetReps();
      this.trackerGeneration += 1;
      this.lastOutput = this.activeTracker.getSnapshot();
    }
  }

  resetSession(): void {
    this.lastAcceptedTimestampSec = -1;
    if (this.activeTracker) {
      this.activeTracker.resetSession();
      this.trackerGeneration += 1;
      this.lastOutput = this.activeTracker.getSnapshot();
    }
  }

  private extractRequestedSide(trackerOptions: unknown): AnatomicalSide | null {
    if (typeof trackerOptions !== 'object' || trackerOptions === null) {
      return null;
    }
    const opts = trackerOptions as Record<string, unknown>;
    const candidate = opts.selectedArm ?? opts.selectedSide;
    if (
      candidate === AnatomicalSide.LEFT ||
      candidate === AnatomicalSide.RIGHT
    ) {
      return candidate;
    }
    return null;
  }

  /**
   * Explicitly configure the tracked anatomical arm/side (`LEFT` | `RIGHT`) on
   * the active tracker when supported (Bicep Curl or Push-Up). Aborts any
   * incomplete repetition while preserving completed repetitions.
   * Returns `true` if the active side changed, `false` otherwise.
   */
  setActiveSide(side: AnatomicalSide): boolean {
    if (this.activeTracker instanceof BicepCurlExerciseTracker) {
      const changed = this.activeTracker.setSelectedArm(side);
      if (changed) {
        this.lastAcceptedTimestampSec = -1;
        this.trackerGeneration += 1;
        this.lastOutput = this.activeTracker.getSnapshot();
      }
      return changed;
    }
    if (
      this.activeTracker instanceof PushUpExerciseTracker ||
      this.activeTracker instanceof PlankExerciseTracker ||
      this.activeTracker instanceof GluteBridgeExerciseTracker ||
      this.activeTracker instanceof LungeExerciseTracker ||
      this.activeTracker instanceof CalfRaiseExerciseTracker ||
      this.activeTracker instanceof ShoulderPressExerciseTracker ||
      this.activeTracker instanceof LateralRaiseExerciseTracker
    ) {
      const changed = this.activeTracker.setSelectedSide(side);
      if (changed) {
        this.lastAcceptedTimestampSec = -1;
        this.trackerGeneration += 1;
        this.lastOutput = this.activeTracker.getSnapshot();
      }
      return changed;
    }
    return false;
  }

  getTrackerGeneration(): number {
    return this.trackerGeneration;
  }

  /**
   * Return the active tracked anatomical arm/side (`LEFT` | `RIGHT`) for
   * single-arm/single-side exercises, or `null` for bilateral/other exercises.
   */
  getActiveSide(): AnatomicalSide | null {
    if (this.activeTracker instanceof BicepCurlExerciseTracker) {
      return this.activeTracker.getSelectedArm();
    }
    if (
      this.activeTracker instanceof PushUpExerciseTracker ||
      this.activeTracker instanceof PlankExerciseTracker ||
      this.activeTracker instanceof GluteBridgeExerciseTracker ||
      this.activeTracker instanceof LungeExerciseTracker ||
      this.activeTracker instanceof CalfRaiseExerciseTracker ||
      this.activeTracker instanceof ShoulderPressExerciseTracker ||
      this.activeTracker instanceof LateralRaiseExerciseTracker
    ) {
      return this.activeTracker.getSelectedSide();
    }
    return null;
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
