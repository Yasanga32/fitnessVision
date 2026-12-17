/**
 * Centralized Exercise Registry.
 *
 * Registers independent exercise definitions, required landmarks/measurements,
 * supported camera viewpoints, reset policies, and tracker factories.
 */

import {
  AnatomicalSide,
  ArmTrackingMode,
  ExerciseId,
  ExerciseMeasurementKey,
  ExerciseResetPolicy,
  ExerciseSelectionReason,
  ExerciseTrackingMode,
} from '../types/exercise.ts';
import type {
  ExerciseDefinition,
  ExerciseSelectionReason as ExerciseSelectionReasonType,
  ExerciseTracker,
  ExerciseTypeId,
} from '../types/exercise.ts';
import {
  LEFT_ANKLE,
  LEFT_ELBOW,
  LEFT_HIP,
  LEFT_KNEE,
  LEFT_SHOULDER,
  LEFT_WRIST,
  RIGHT_ANKLE,
  RIGHT_ELBOW,
  RIGHT_HIP,
  RIGHT_KNEE,
  RIGHT_SHOULDER,
  RIGHT_WRIST,
} from '../utils/angles.ts';
import { SquatStage } from '../utils/squatStage.ts';
import {
  BicepCurlStage,
  DEFAULT_BICEP_CURL_ARM,
} from '../utils/bicepCurlStage.ts';
import {
  DEFAULT_PUSH_UP_SIDE,
  PushUpStage,
} from '../utils/pushUpStage.ts';
import { CameraView } from '../utils/torsoInclination.ts';
import {
  SquatExerciseTracker,
  type SquatExerciseMeasurements,
  type SquatExerciseTrackerOptions,
} from './squatTrackerAdapter.ts';
import {
  BicepCurlExerciseTracker,
  type BicepCurlExerciseMeasurements,
  type BicepCurlExerciseTrackerOptions,
} from './bicepCurlTracker.ts';
import {
  PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
  PushUpExerciseTracker,
  type PushUpExerciseTrackerOptions,
  type PushUpMeasurements,
} from './pushUpTracker.ts';
import {
  LEFT_FOOT_INDEX,
  LEFT_HEEL,
  RIGHT_FOOT_INDEX,
  RIGHT_HEEL,
} from '../utils/calfRaisePosition.ts';
import { CalfRaiseStage } from '../utils/calfRaiseStage.ts';
import {
  CalfRaiseExerciseTracker,
  DEFAULT_CALF_RAISE_SIDE,
  type CalfRaiseExerciseTrackerOptions,
  type CalfRaiseMeasurements,
} from './calfRaiseTracker.ts';
import { JumpingJackStage } from '../utils/jumpingJackStage.ts';
import {
  JumpingJackExerciseTracker,
  type JumpingJackExerciseTrackerOptions,
  type JumpingJackMeasurements,
} from './jumpingJackTracker.ts';
import { ShoulderPressStage } from '../utils/shoulderPressStage.ts';
import {
  DEFAULT_SHOULDER_PRESS_SIDE,
  ShoulderPressExerciseTracker,
  type ShoulderPressExerciseTrackerOptions,
  type ShoulderPressMeasurements,
} from './shoulderPressTracker.ts';
import { LateralRaiseStage } from '../utils/lateralRaiseStage.ts';
import {
  DEFAULT_LATERAL_RAISE_SIDE,
  LateralRaiseExerciseTracker,
  type LateralRaiseExerciseTrackerOptions,
  type LateralRaiseMeasurements,
} from './lateralRaiseTracker.ts';
import {
  DEFAULT_PLANK_SIDE,
  PlankExerciseTracker,
  PlankStage,
  type PlankExerciseTrackerOptions,
  type PlankMeasurements,
} from './plankTracker.ts';
import {
  DEFAULT_GLUTE_BRIDGE_SIDE,
  GluteBridgeExerciseTracker,
  type GluteBridgeExerciseTrackerOptions,
  type GluteBridgeMeasurements,
} from './gluteBridgeTracker.ts';
import { GluteBridgeStage } from '../utils/gluteBridgeStage.ts';
import {
  DEFAULT_LUNGE_LEAD_LEG,
  LungeExerciseTracker,
  type LungeExerciseTrackerOptions,
  type LungeMeasurements,
} from './lungeTracker.ts';
import { LungeStage } from '../utils/lungeStage.ts';

export type TrackerCreationResult<
  TStage extends string = string,
  TMeasurements = Record<string, unknown>,
> =
  | {
      ok: true;
      tracker: ExerciseTracker<TStage, TMeasurements>;
      definition: ExerciseDefinition<TStage, TMeasurements>;
    }
  | {
      ok: false;
      reason: ExerciseSelectionReasonType;
      definition?: ExerciseDefinition<TStage, TMeasurements>;
      message: string;
    };

export const SQUAT_EXERCISE_DEFINITION: ExerciseDefinition<
  SquatStage,
  SquatExerciseMeasurements,
  SquatExerciseTrackerOptions
> = {
  id: ExerciseId.SQUAT,
  displayName: 'Squat',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  description:
    'Rule-based squat stage detection, repetition counting, and 2D torso inclination tracking.',
  requiredLandmarks: [
    LEFT_SHOULDER,
    RIGHT_SHOULDER,
    LEFT_HIP,
    RIGHT_HIP,
    LEFT_KNEE,
    RIGHT_KNEE,
    LEFT_ANKLE,
    RIGHT_ANKLE,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_KNEE_ANGLE,
    ExerciseMeasurementKey.RIGHT_KNEE_ANGLE,
    ExerciseMeasurementKey.LEFT_HIP_ANGLE,
    ExerciseMeasurementKey.RIGHT_HIP_ANGLE,
  ],
  optionalMeasurements: [ExerciseMeasurementKey.TORSO_INCLINATION],
  supportedCameraViews: [
    CameraView.SIDE,
    CameraView.THREE_QUARTER,
    CameraView.FRONT,
  ],
  isImplemented: true,
  createTracker: (options?: SquatExerciseTrackerOptions) =>
    new SquatExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    SquatStage.STANDING,
    SquatStage.DESCENDING,
    SquatStage.BOTTOM,
    SquatStage.ASCENDING,
    SquatStage.UNKNOWN,
  ],
};

export const BICEP_CURL_EXERCISE_DEFINITION: ExerciseDefinition<
  BicepCurlStage,
  BicepCurlExerciseMeasurements,
  BicepCurlExerciseTrackerOptions
> = {
  id: ExerciseId.BICEP_CURL,
  displayName: 'Bicep Curl',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  description:
    'Single-arm bicep curl stage detection and repetition counting (side view preferred; front and three-quarter views not validated).',
  requiredLandmarks: [
    LEFT_SHOULDER,
    LEFT_ELBOW,
    LEFT_WRIST,
    RIGHT_SHOULDER,
    RIGHT_ELBOW,
    RIGHT_WRIST,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_ELBOW_ANGLE,
    ExerciseMeasurementKey.RIGHT_ELBOW_ANGLE,
  ],
  supportedCameraViews: [CameraView.SIDE],
  cameraViewMetadata: {
    preferredViews: [CameraView.SIDE],
    unvalidatedViews: [CameraView.THREE_QUARTER, CameraView.FRONT],
    notes:
      'Side-view measurement preferred for initial 2D elbow flexion testing. Front and three-quarter views are not validated.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_BICEP_CURL_ARM,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: BicepCurlExerciseTrackerOptions) =>
    new BicepCurlExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    BicepCurlStage.EXTENDED,
    BicepCurlStage.CURLING,
    BicepCurlStage.CONTRACTED,
    BicepCurlStage.LOWERING,
    BicepCurlStage.UNKNOWN,
  ],
};

export const PUSH_UP_EXERCISE_DEFINITION: ExerciseDefinition<
  PushUpStage,
  PushUpMeasurements,
  PushUpExerciseTrackerOptions
> = {
  id: ExerciseId.PUSH_UP,
  displayName: 'Push-Up',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  description:
    'Standard floor push-up position gating, stage detection, and repetition counting (experimental SIDE camera view preferred; no camera view is physically validated).',
  requiredLandmarks: [
    LEFT_SHOULDER,
    LEFT_ELBOW,
    LEFT_WRIST,
    LEFT_HIP,
    LEFT_KNEE,
    LEFT_ANKLE,
    RIGHT_SHOULDER,
    RIGHT_ELBOW,
    RIGHT_WRIST,
    RIGHT_HIP,
    RIGHT_KNEE,
    RIGHT_ANKLE,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_ELBOW_ANGLE,
    ExerciseMeasurementKey.RIGHT_ELBOW_ANGLE,
  ],
  optionalMeasurements: [
    ExerciseMeasurementKey.LEFT_HIP_ANGLE,
    ExerciseMeasurementKey.RIGHT_HIP_ANGLE,
    ExerciseMeasurementKey.LEFT_KNEE_ANGLE,
    ExerciseMeasurementKey.RIGHT_KNEE_ANGLE,
    PUSH_UP_BODY_LINE_MEASUREMENT_KEY,
  ],
  supportedCameraViews: [CameraView.SIDE],
  cameraViewMetadata: {
    preferredViews: [CameraView.SIDE],
    unvalidatedViews: [
      CameraView.SIDE,
      CameraView.THREE_QUARTER,
      CameraView.FRONT,
    ],
    notes:
      'SIDE is the preferred experimental camera view for standard floor push-ups. No camera view has undergone physical device validation yet.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_PUSH_UP_SIDE,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: PushUpExerciseTrackerOptions) =>
    new PushUpExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    PushUpStage.TOP,
    PushUpStage.DESCENDING,
    PushUpStage.BOTTOM,
    PushUpStage.ASCENDING,
    PushUpStage.UNKNOWN,
  ],
};

export class ExerciseRegistry {
  private definitions = new Map<
    ExerciseTypeId,
    ExerciseDefinition<any, any, any>
  >();

  register<
    TStage extends string = string,
    TMeasurements = Record<string, unknown>,
    TOptions = unknown,
  >(
    definition: ExerciseDefinition<TStage, TMeasurements, TOptions>,
    options: { overwrite?: boolean } = {}
  ): void {
    if (!definition.id || definition.id.trim().length === 0) {
      throw new Error('Exercise definition must specify a non-empty id.');
    }
    if (!definition.displayName || definition.displayName.trim().length === 0) {
      throw new Error(
        `Exercise "${definition.id}" must specify a non-empty displayName.`
      );
    }
    if (
      definition.isImplemented &&
      typeof definition.createTracker !== 'function'
    ) {
      throw new Error(
        `Implemented exercise "${definition.id}" must provide a createTracker factory.`
      );
    }
    if (!options.overwrite && this.definitions.has(definition.id)) {
      throw new Error(
        `Exercise "${definition.id}" is already registered. Pass { overwrite: true } to replace it.`
      );
    }

    const normalized: ExerciseDefinition<TStage, TMeasurements, TOptions> = {
      ...definition,
      createTracker: definition.isImplemented ? definition.createTracker : null,
    };
    this.definitions.set(definition.id, normalized);
  }

  unregister(id: ExerciseTypeId): boolean {
    return this.definitions.delete(id);
  }

  get(id: ExerciseTypeId): ExerciseDefinition<any, any, any> | undefined {
    return this.definitions.get(id);
  }

  has(id: ExerciseTypeId): boolean {
    return this.definitions.has(id);
  }

  isAvailable(id: ExerciseTypeId): boolean {
    const def = this.definitions.get(id);
    return (
      def !== undefined &&
      def.isImplemented === true &&
      typeof def.createTracker === 'function'
    );
  }

  listAll(): ExerciseDefinition<any, any, any>[] {
    return Array.from(this.definitions.values());
  }

  listAvailable(): ExerciseDefinition<any, any, any>[] {
    return this.listAll().filter(
      (def) => def.isImplemented && typeof def.createTracker === 'function'
    );
  }

  tryCreateTracker(
    id: ExerciseTypeId,
    options?: unknown
  ): TrackerCreationResult<any, any> {
    const def = this.definitions.get(id);
    if (!def) {
      return {
        ok: false,
        reason: ExerciseSelectionReason.NOT_REGISTERED,
        message: `Exercise "${id}" is not registered.`,
      };
    }

    if (!def.isImplemented || typeof def.createTracker !== 'function') {
      return {
        ok: false,
        reason: ExerciseSelectionReason.NOT_IMPLEMENTED,
        definition: def,
        message: `Exercise "${def.displayName}" (${def.id}) is registered as a placeholder and not yet implemented.`,
      };
    }

    return {
      ok: true,
      tracker: def.createTracker(options),
      definition: def,
    };
  }

  createTracker(
    id: ExerciseTypeId,
    options?: unknown
  ): ExerciseTracker<any, any> {
    const result = this.tryCreateTracker(id, options);
    if (!result.ok) {
      throw new Error(result.message);
    }
    return result.tracker;
  }
}

export const PLANK_EXERCISE_DEFINITION: ExerciseDefinition<
  PlankStage,
  PlankMeasurements,
  PlankExerciseTrackerOptions
> = {
  id: ExerciseId.PLANK,
  displayName: 'Forearm Plank',
  description:
    'Experimental forearm plank hold-duration tracking (SIDE camera view preferred; hold time does not verify spinal alignment or safety).',
  trackingMode: ExerciseTrackingMode.HOLD_DURATION,
  requiredLandmarks: [
    LEFT_SHOULDER,
    LEFT_ELBOW,
    LEFT_WRIST,
    LEFT_HIP,
    LEFT_KNEE,
    LEFT_ANKLE,
    RIGHT_SHOULDER,
    RIGHT_ELBOW,
    RIGHT_WRIST,
    RIGHT_HIP,
    RIGHT_KNEE,
    RIGHT_ANKLE,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_ELBOW_ANGLE,
    ExerciseMeasurementKey.RIGHT_ELBOW_ANGLE,
  ],
  supportedCameraViews: [CameraView.SIDE],
  cameraViewMetadata: {
    preferredViews: [CameraView.SIDE],
    unvalidatedViews: [CameraView.SIDE, CameraView.THREE_QUARTER, CameraView.FRONT],
    notes: 'SIDE camera view preferred for forearm plank hold tracking.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_PLANK_SIDE,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: PlankExerciseTrackerOptions) =>
    new PlankExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    PlankStage.READY,
    PlankStage.HOLDING,
    PlankStage.INTERRUPTED,
    PlankStage.UNKNOWN,
  ],
};

export const GLUTE_BRIDGE_EXERCISE_DEFINITION: ExerciseDefinition<
  GluteBridgeStage,
  GluteBridgeMeasurements,
  GluteBridgeExerciseTrackerOptions
> = {
  id: ExerciseId.GLUTE_BRIDGE,
  displayName: 'Glute Bridge',
  description:
    'Experimental glute bridge stage detection and repetition counting (SIDE camera view preferred).',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  requiredLandmarks: [
    LEFT_SHOULDER,
    LEFT_HIP,
    LEFT_KNEE,
    LEFT_ANKLE,
    RIGHT_SHOULDER,
    RIGHT_HIP,
    RIGHT_KNEE,
    RIGHT_ANKLE,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_HIP_ANGLE,
    ExerciseMeasurementKey.RIGHT_HIP_ANGLE,
    ExerciseMeasurementKey.LEFT_KNEE_ANGLE,
    ExerciseMeasurementKey.RIGHT_KNEE_ANGLE,
  ],
  supportedCameraViews: [CameraView.SIDE],
  cameraViewMetadata: {
    preferredViews: [CameraView.SIDE],
    unvalidatedViews: [CameraView.SIDE, CameraView.THREE_QUARTER, CameraView.FRONT],
    notes: 'SIDE camera view preferred for supine glute bridge tracking.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_GLUTE_BRIDGE_SIDE,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: GluteBridgeExerciseTrackerOptions) =>
    new GluteBridgeExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    GluteBridgeStage.LOWERED,
    GluteBridgeStage.RISING,
    GluteBridgeStage.RAISED,
    GluteBridgeStage.LOWERING,
    GluteBridgeStage.UNKNOWN,
  ],
};

export const LUNGE_EXERCISE_DEFINITION: ExerciseDefinition<
  LungeStage,
  LungeMeasurements,
  LungeExerciseTrackerOptions
> = {
  id: ExerciseId.LUNGE,
  displayName: 'Stationary Lunge',
  description:
    'Experimental stationary split-stance lunge tracking with explicit lead-leg selection (SIDE camera view preferred).',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  requiredLandmarks: [
    LEFT_SHOULDER,
    LEFT_HIP,
    LEFT_KNEE,
    LEFT_ANKLE,
    RIGHT_SHOULDER,
    RIGHT_HIP,
    RIGHT_KNEE,
    RIGHT_ANKLE,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_KNEE_ANGLE,
    ExerciseMeasurementKey.RIGHT_KNEE_ANGLE,
    ExerciseMeasurementKey.LEFT_HIP_ANGLE,
    ExerciseMeasurementKey.RIGHT_HIP_ANGLE,
  ],
  supportedCameraViews: [CameraView.SIDE],
  cameraViewMetadata: {
    preferredViews: [CameraView.SIDE],
    unvalidatedViews: [CameraView.SIDE, CameraView.THREE_QUARTER, CameraView.FRONT],
    notes: 'SIDE camera view preferred for stationary split-stance lunge tracking.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_LUNGE_LEAD_LEG,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: LungeExerciseTrackerOptions) =>
    new LungeExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    LungeStage.TOP,
    LungeStage.DESCENDING,
    LungeStage.BOTTOM,
    LungeStage.ASCENDING,
    LungeStage.UNKNOWN,
  ],
};

export const CALF_RAISE_EXERCISE_DEFINITION: ExerciseDefinition<
  CalfRaiseStage,
  CalfRaiseMeasurements,
  CalfRaiseExerciseTrackerOptions
> = {
  id: ExerciseId.CALF_RAISE,
  displayName: 'Calf Raise',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  requiredLandmarks: [
    LEFT_SHOULDER,
    RIGHT_SHOULDER,
    LEFT_HIP,
    RIGHT_HIP,
    LEFT_KNEE,
    RIGHT_KNEE,
    LEFT_ANKLE,
    RIGHT_ANKLE,
    LEFT_HEEL,
    RIGHT_HEEL,
    LEFT_FOOT_INDEX,
    RIGHT_FOOT_INDEX,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_KNEE_ANGLE,
    ExerciseMeasurementKey.RIGHT_KNEE_ANGLE,
  ],
  supportedCameraViews: [CameraView.SIDE],
  cameraViewMetadata: {
    preferredViews: [CameraView.SIDE],
    unvalidatedViews: [CameraView.SIDE, CameraView.THREE_QUARTER, CameraView.FRONT],
    notes: 'SIDE camera view preferred for observing 2D heel elevation relative to foot length.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_CALF_RAISE_SIDE,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: CalfRaiseExerciseTrackerOptions) =>
    new CalfRaiseExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    CalfRaiseStage.LOWERED,
    CalfRaiseStage.RISING,
    CalfRaiseStage.RAISED,
    CalfRaiseStage.LOWERING,
    CalfRaiseStage.UNKNOWN,
  ],
};

export const JUMPING_JACK_EXERCISE_DEFINITION: ExerciseDefinition<
  JumpingJackStage,
  JumpingJackMeasurements,
  JumpingJackExerciseTrackerOptions
> = {
  id: ExerciseId.JUMPING_JACK,
  displayName: 'Jumping Jack',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  requiredLandmarks: [
    LEFT_SHOULDER,
    RIGHT_SHOULDER,
    LEFT_WRIST,
    RIGHT_WRIST,
    LEFT_HIP,
    RIGHT_HIP,
    LEFT_ANKLE,
    RIGHT_ANKLE,
  ],
  requiredMeasurements: [],
  supportedCameraViews: [CameraView.FRONT],
  cameraViewMetadata: {
    preferredViews: [CameraView.FRONT],
    unvalidatedViews: [CameraView.FRONT, CameraView.THREE_QUARTER, CameraView.SIDE],
    notes: 'FRONT camera view preferred for bilateral arm elevation and stance width tracking.',
  },
  isImplemented: true,
  createTracker: (options?: JumpingJackExerciseTrackerOptions) =>
    new JumpingJackExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    JumpingJackStage.CLOSED,
    JumpingJackStage.OPENING,
    JumpingJackStage.OPEN,
    JumpingJackStage.CLOSING,
    JumpingJackStage.UNKNOWN,
  ],
};

export const SHOULDER_PRESS_EXERCISE_DEFINITION: ExerciseDefinition<
  ShoulderPressStage,
  ShoulderPressMeasurements,
  ShoulderPressExerciseTrackerOptions
> = {
  id: ExerciseId.SHOULDER_PRESS,
  displayName: 'Shoulder Press',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  requiredLandmarks: [
    LEFT_SHOULDER,
    RIGHT_SHOULDER,
    LEFT_ELBOW,
    RIGHT_ELBOW,
    LEFT_WRIST,
    RIGHT_WRIST,
    LEFT_HIP,
    RIGHT_HIP,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_ELBOW_ANGLE,
    ExerciseMeasurementKey.RIGHT_ELBOW_ANGLE,
  ],
  supportedCameraViews: [CameraView.FRONT, CameraView.THREE_QUARTER],
  cameraViewMetadata: {
    preferredViews: [CameraView.FRONT],
    unvalidatedViews: [CameraView.FRONT, CameraView.THREE_QUARTER, CameraView.SIDE],
    notes: 'FRONT or 45-degree view preferred for single-arm standing dumbbell shoulder press.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_SHOULDER_PRESS_SIDE,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: ShoulderPressExerciseTrackerOptions) =>
    new ShoulderPressExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    ShoulderPressStage.LOWERED,
    ShoulderPressStage.PRESSING,
    ShoulderPressStage.EXTENDED,
    ShoulderPressStage.LOWERING,
    ShoulderPressStage.UNKNOWN,
  ],
};

export const LATERAL_RAISE_EXERCISE_DEFINITION: ExerciseDefinition<
  LateralRaiseStage,
  LateralRaiseMeasurements,
  LateralRaiseExerciseTrackerOptions
> = {
  id: ExerciseId.LATERAL_RAISE,
  displayName: 'Lateral Raise',
  trackingMode: ExerciseTrackingMode.REPETITIONS,
  requiredLandmarks: [
    LEFT_SHOULDER,
    RIGHT_SHOULDER,
    LEFT_ELBOW,
    RIGHT_ELBOW,
    LEFT_WRIST,
    RIGHT_WRIST,
    LEFT_HIP,
    RIGHT_HIP,
  ],
  requiredMeasurements: [
    ExerciseMeasurementKey.LEFT_ELBOW_ANGLE,
    ExerciseMeasurementKey.RIGHT_ELBOW_ANGLE,
  ],
  supportedCameraViews: [CameraView.FRONT, CameraView.THREE_QUARTER],
  cameraViewMetadata: {
    preferredViews: [CameraView.FRONT],
    unvalidatedViews: [CameraView.FRONT, CameraView.THREE_QUARTER, CameraView.SIDE],
    notes: 'FRONT view preferred for single-arm standing dumbbell lateral raise so abduction lies in the image plane.',
  },
  armConfiguration: {
    supportedArms: [AnatomicalSide.LEFT, AnatomicalSide.RIGHT],
    defaultArm: DEFAULT_LATERAL_RAISE_SIDE,
    supportedModes: [ArmTrackingMode.SINGLE_ARM],
    defaultMode: ArmTrackingMode.SINGLE_ARM,
    requiresOnlySelectedArmInSingleMode: true,
  },
  isImplemented: true,
  createTracker: (options?: LateralRaiseExerciseTrackerOptions) =>
    new LateralRaiseExerciseTracker(options),
  resetBehavior: {
    onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
    onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
  },
  stages: [
    LateralRaiseStage.LOWERED,
    LateralRaiseStage.RAISING,
    LateralRaiseStage.RAISED,
    LateralRaiseStage.LOWERING,
    LateralRaiseStage.UNKNOWN,
  ],
};

export function createDefaultExerciseRegistry(): ExerciseRegistry {
  const registry = new ExerciseRegistry();
  registry.register(SQUAT_EXERCISE_DEFINITION);
  registry.register(BICEP_CURL_EXERCISE_DEFINITION);
  registry.register(PUSH_UP_EXERCISE_DEFINITION);
  registry.register(PLANK_EXERCISE_DEFINITION);
  registry.register(GLUTE_BRIDGE_EXERCISE_DEFINITION);
  registry.register(LUNGE_EXERCISE_DEFINITION);
  registry.register(CALF_RAISE_EXERCISE_DEFINITION);
  registry.register(JUMPING_JACK_EXERCISE_DEFINITION);
  registry.register(SHOULDER_PRESS_EXERCISE_DEFINITION);
  registry.register(LATERAL_RAISE_EXERCISE_DEFINITION);
  return registry;
}

export const defaultExerciseRegistry = createDefaultExerciseRegistry();
