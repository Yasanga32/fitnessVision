/**
 * Global operational tracking & positioning feedback rules (STEP 6.1.6).
 *
 * All messages use neutral, actionable language backed strictly by observed
 * tracking diagnostics (no inferred lighting/distance causes, no form scores,
 * and no safety claims).
 */

import {
  ExerciseId,
  FeedbackAvailabilityStatus,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
} from '../types/exercise.ts';
import { CameraView } from '../utils/torsoInclination.ts';
import {
  FeedbackCategory,
  FeedbackPriority,
  FeedbackValidationStatus,
  ReferenceEvaluationStatus,
  TrainerReviewStatus,
  type FeedbackRule,
  type FeedbackValidationMetadata,
} from '../types/feedback.ts';

const GLOBAL_OPERATIONAL_VALIDATION: FeedbackValidationMetadata = {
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
  knownLimitations: [
    'Reports landmark and measurement availability only; does not assess exercise technique or safety.',
  ],
};

export function createGlobalFeedbackRules(): FeedbackRule[] {
  let wasTrackingLost = false;
  let reacquiredEpoch = 0;

  const noPersonRule: FeedbackRule = {
    id: 'global.no_person',
    displayName: 'No Person Detected',
    category: FeedbackCategory.TRACKING_STATUS,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CRITICAL_TRACKING,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 0,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.isPersonDetected) {
        wasTrackingLost = true;
        return {
          semanticId: 'tracking.no_person',
          title: 'No Person Detected',
          message: 'Move into the camera frame.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: false,
        };
      }
      return null;
    },
  };

  const stalePoseRule: FeedbackRule = {
    id: 'global.stale_pose',
    displayName: 'Stale Pose Measurements',
    category: FeedbackCategory.TRACKING_STATUS,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CRITICAL_TRACKING,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 0,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (ctx.isPersonDetected && ctx.isStale) {
        wasTrackingLost = true;
        return {
          semanticId: 'tracking.stale',
          title: 'Pose Feed Stale',
          message: 'Pose measurements are outdated. Waiting for fresh camera frames.',
          availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: false,
        };
      }
      return null;
    },
  };

  const trackingLostRule: FeedbackRule = {
    id: 'global.tracking_lost',
    displayName: 'Tracking Lost',
    category: FeedbackCategory.TRACKING_STATUS,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CRITICAL_TRACKING,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 0,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.isPersonDetected || ctx.isStale || !ctx.output) {
        return null;
      }
      if (
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration
      ) {
        return null;
      }
      if (
        ctx.output.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST ||
        ctx.output.reliability.isTrackingLost
      ) {
        wasTrackingLost = true;
        return {
          semanticId: 'tracking.lost',
          title: 'Tracking Lost',
          message: 'Tracking lost. Reposition yourself to continue.',
          availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: false,
        };
      }
      return null;
    },
  };

  const selectedSideUnavailableRule: FeedbackRule = {
    id: 'global.selected_side_unavailable',
    displayName: 'Selected Side Not Visible',
    category: FeedbackCategory.MEASUREMENT_AVAILABILITY,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.MEASUREMENT_UNAVAILABLE,
      timing: {
        entryDebounceMs: 350,
        exitDebounceMs: 0,
        cooldownMs: 3500,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (
        !ctx.isPersonDetected ||
        ctx.isStale ||
        !ctx.output ||
        ctx.selectedSide === null ||
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration
      ) {
        return null;
      }
      if (
        ctx.output.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST ||
        ctx.output.reliability.isTrackingLost
      ) {
        return null;
      }
      if (!ctx.output.reliability.isReliableForStaging) {
        const isArm = ctx.expectedExerciseId === ExerciseId.BICEP_CURL;
        const sideLabel = ctx.selectedSide === 'LEFT' ? 'left' : 'right';
        return {
          semanticId: 'measurement.selected_side_unavailable',
          title: isArm ? 'Selected Arm Not Visible' : 'Selected Body Side Not Visible',
          message: isArm
            ? `Your selected ${sideLabel} arm is not clearly visible.`
            : `Your selected ${sideLabel} body side is not clearly visible.`,
          availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: false,
          supportingDiagnostics: {
            selectedSide: ctx.selectedSide,
            reliabilityLevel: ctx.output.reliability.level,
          },
        };
      }
      return null;
    },
  };

  const measurementsUnavailableRule: FeedbackRule = {
    id: 'global.measurements_unavailable',
    displayName: 'Required Measurements Unavailable',
    category: FeedbackCategory.MEASUREMENT_AVAILABILITY,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.MEASUREMENT_UNAVAILABLE,
      timing: {
        entryDebounceMs: 400,
        exitDebounceMs: 0,
        cooldownMs: 3500,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (
        !ctx.isPersonDetected ||
        ctx.isStale ||
        !ctx.output ||
        ctx.selectedSide !== null ||
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration
      ) {
        return null;
      }
      if (
        ctx.output.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST ||
        ctx.output.reliability.isTrackingLost
      ) {
        return null;
      }
      if (!ctx.output.reliability.isReliableForStaging) {
        const unavailableKeys = Object.entries(ctx.output.measurementAvailability)
          .filter(
            ([, entry]) =>
              !entry.isAvailable ||
              entry.status !== MeasurementAvailabilityStatus.AVAILABLE,
          )
          .map(([k]) => k);
        return {
          semanticId: 'measurement.unavailable',
          title: 'Measurements Unavailable',
          message: 'Required joint measurements are currently unavailable.',
          availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: false,
          supportingDiagnostics: {
            unavailableCount: unavailableKeys.length,
          },
        };
      }
      return null;
    },
  };

  const unsupportedCameraViewRule: FeedbackRule = {
    id: 'global.unsupported_camera_view',
    displayName: 'Unsupported Camera View Guidance',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 600,
        exitDebounceMs: 0,
        cooldownMs: 4000,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (
        !ctx.isPersonDetected ||
        ctx.isStale ||
        !ctx.output ||
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration
      ) {
        return null;
      }
      if (!ctx.output.reliability.isSupportedView) {
        return {
          semanticId: 'camera.unsupported_view',
          title: 'Camera View Guidance',
          message: 'Side camera view recommended for clearer tracking.',
          availability: FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: false,
          supportingDiagnostics: {
            cameraView: ctx.output.reliability.cameraView,
          },
        };
      }
      return null;
    },
  };

  const trackingReacquiredRule: FeedbackRule = {
    id: 'global.tracking_reacquired',
    displayName: 'Tracking Reacquired',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 3000,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: 2500,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (wasTrackingLost) {
        wasTrackingLost = false;
        reacquiredEpoch += 1;
        return {
          semanticId: 'tracking.reacquired',
          title: 'Tracking Reacquired',
          message: 'Pose tracking is active again.',
          availability: FeedbackAvailabilityStatus.AVAILABLE,
          isPersistentStatus: false,
          dependsOnLiveMeasurement: true,
          eventKey: `tracking:reacquired:${ctx.expectedTrackerGeneration}:${reacquiredEpoch}`,
        };
      }
      return null;
    },
  };

  const trackingAvailableRule: FeedbackRule = {
    id: 'global.tracking_available',
    displayName: 'Tracking Available',
    category: FeedbackCategory.TRACKING_STATUS,
    exerciseId: null,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: GLOBAL_OPERATIONAL_VALIDATION,
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 0,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      return {
        semanticId: 'tracking.available',
        title: 'Tracking Available',
        message: 'Pose tracking active. Experimental movement measurement only.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: true,
        dependsOnLiveMeasurement: true,
        supportingDiagnostics: {
          stage: ctx.output?.stage.stage ?? 'UNKNOWN',
        },
      };
    },
  };

  return [
    noPersonRule,
    stalePoseRule,
    trackingLostRule,
    selectedSideUnavailableRule,
    measurementsUnavailableRule,
    unsupportedCameraViewRule,
    trackingReacquiredRule,
    trackingAvailableRule,
  ];
}
