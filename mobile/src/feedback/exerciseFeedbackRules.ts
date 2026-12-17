/**
 * Exercise-specific operational feedback rules & disabled future technique
 * rule examples (STEP 6.1.6, Tasks 9 & 11).
 *
 * - Operational rules cover Squat, Bicep Curl, and Push-Up availability,
 *   positioning guidance, and configured movement-cycle completion.
 * - Future biomechanical technique rules are strictly DISABLED and marked
 *   `EXPERIMENTAL_UNVALIDATED` / `NOT_STARTED` so they can never emit
 *   production coaching messages without explicit validation & approval.
 */

import { isBicepCurlExerciseOutput } from '../exercises/bicepCurlTracker.ts';
import { isCalfRaiseExerciseOutput } from '../exercises/calfRaiseTracker.ts';
import { isGluteBridgeExerciseOutput } from '../exercises/gluteBridgeTracker.ts';
import { isJumpingJackExerciseOutput } from '../exercises/jumpingJackTracker.ts';
import { isLateralRaiseExerciseOutput } from '../exercises/lateralRaiseTracker.ts';
import { isLungeExerciseOutput } from '../exercises/lungeTracker.ts';
import { isPlankExerciseOutput } from '../exercises/plankTracker.ts';
import { isPushUpExerciseOutput } from '../exercises/pushUpTracker.ts';
import { isShoulderPressExerciseOutput } from '../exercises/shoulderPressTracker.ts';
import { isSquatExerciseOutput } from '../exercises/squatTrackerAdapter.ts';
import {
  ExerciseId,
  FeedbackAvailabilityStatus,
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
import { CalfRaiseEligibilityStatus } from '../utils/calfRaisePosition.ts';
import { GluteBridgeEligibilityStatus } from '../utils/gluteBridgePosition.ts';
import { JumpingJackEligibilityStatus } from '../utils/jumpingJackMetrics.ts';
import { LateralRaiseEligibilityStatus } from '../utils/lateralRaiseMetrics.ts';
import { LungeStanceStatus } from '../utils/lungeStage.ts';
import { PlankEligibilityStatus } from '../utils/plankPosition.ts';
import { PushUpEligibilityStatus } from '../utils/pushUpPosition.ts';
import { ShoulderPressEligibilityStatus } from '../utils/shoulderPressMetrics.ts';

function operationalMeta(
  variant: string,
  views: readonly CameraView[],
  requiredMeasurements: readonly string[],
): FeedbackValidationMetadata {
  return {
    ruleVersion: '1.0.0',
    supportedExerciseVariant: variant,
    supportedCameraConditions: views,
    requiredMeasurements,
    trainerReviewStatus: TrainerReviewStatus.NOT_REQUIRED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_REQUIRED,
    approvalStatus: FeedbackValidationStatus.OPERATIONAL,
    knownLimitations: [
      'Operational tracking/cycle feedback only; does not evaluate exercise form or safety.',
    ],
  };
}

function unapprovedExperimentalMeta(
  variant: string,
  requiredMeasurements: readonly string[],
  limitations: readonly string[],
): FeedbackValidationMetadata {
  return {
    ruleVersion: '0.1.0-example',
    supportedExerciseVariant: variant,
    supportedCameraConditions: [CameraView.SIDE],
    requiredMeasurements,
    trainerReviewStatus: TrainerReviewStatus.NOT_STARTED,
    referenceEvaluationStatus: ReferenceEvaluationStatus.NOT_STARTED,
    approvalStatus: FeedbackValidationStatus.EXPERIMENTAL_UNVALIDATED,
    knownLimitations: limitations,
  };
}

export function createExerciseFeedbackRules(): FeedbackRule[] {
  // Track last announced rep per (exerciseId, trackerGeneration) so repeated
  // renders never re-emit the same cycle-completed event.
  const lastCycleRepByKey = new Map<string, number>();
  const lastPlankMilestoneByKey = new Map<string, number>();

  function detectNewCycleRep(
    exerciseId: string,
    generation: number,
    reps: number,
  ): number | null {
    const key = `${exerciseId}:${generation}`;
    const prev = lastCycleRepByKey.get(key) ?? 0;
    if (reps > prev) {
      lastCycleRepByKey.set(key, reps);
      return reps;
    }
    if (reps < prev) {
      lastCycleRepByKey.set(key, reps);
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // 1. Squat Operational Rules
  // -------------------------------------------------------------------------

  const squatTorsoCannotAssess: FeedbackRule = {
    id: 'squat.torso_cannot_assess',
    displayName: 'Squat Torso Inclination Unavailable',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.SQUAT,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta(
      'bodyweight_squat',
      [CameraView.SIDE, CameraView.THREE_QUARTER, CameraView.FRONT],
      [],
    ),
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
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (!ctx.output || !isSquatExerciseOutput(ctx.output)) return null;
      const torso = ctx.output.measurements.torsoResult;
      if (!torso || !torso.isReliable) {
        const isFront = torso?.cameraView === CameraView.FRONT;
        return {
          semanticId: 'squat.torso_cannot_assess',
          title: 'Torso Measurement Unavailable',
          message: isFront
            ? 'Torso inclination cannot be assessed from front view. Side view recommended.'
            : 'Torso inclination cannot be assessed right now.',
          availability: isFront
            ? FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW
            : FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: {
            cameraView: torso?.cameraView ?? 'UNKNOWN',
          },
        };
      }
      return null;
    },
  };

  const squatCycleCompleted: FeedbackRule = {
    id: 'squat.cycle_completed',
    displayName: 'Squat Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.SQUAT,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta(
      'bodyweight_squat',
      [CameraView.SIDE, CameraView.THREE_QUARTER, CameraView.FRONT],
      [],
    ),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isSquatExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.SQUAT,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'squat.cycle_completed',
        title: `Rep ${newRep} Recorded`,
        message: 'Configured squat movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:squat:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 2. Bicep Curl Operational Rules
  // -------------------------------------------------------------------------

  const bicepCurlCycleCompleted: FeedbackRule = {
    id: 'bicep_curl.cycle_completed',
    displayName: 'Bicep Curl Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.BICEP_CURL,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('single_arm_bicep_curl', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isBicepCurlExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.BICEP_CURL,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      const arm = ctx.output.measurements.selectedArm;
      return {
        semanticId: 'bicep_curl.cycle_completed',
        title: `Rep ${newRep} Recorded (${arm})`,
        message: 'Configured bicep curl movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:bicep_curl:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 3. Push-Up Operational Rules
  // -------------------------------------------------------------------------

  const pushUpPositionNotRecognized: FeedbackRule = {
    id: 'push_up.position_not_recognized',
    displayName: 'Push-Up Position Not Recognized',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.PUSH_UP,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('standard_floor_push_up', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isPushUpExerciseOutput(ctx.output)
      ) {
        return null;
      }
      const eligibility = ctx.output.measurements.positionEligibility.status;
      if (eligibility === PushUpEligibilityStatus.NOT_ELIGIBLE) {
        return {
          semanticId: 'push_up.position_not_recognized',
          title: 'Position Not Recognized',
          message:
            'Push-up floor position not recognized. Side camera view recommended.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: {
            eligibility,
          },
        };
      }
      return null;
    },
  };

  const pushUpPositionCannotAssess: FeedbackRule = {
    id: 'push_up.position_cannot_assess',
    displayName: 'Push-Up Position Cannot Be Assessed',
    category: FeedbackCategory.MEASUREMENT_AVAILABILITY,
    exerciseId: ExerciseId.PUSH_UP,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('standard_floor_push_up', [CameraView.SIDE], []),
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isPushUpExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (ctx.output.reliability.isTrackingLost) {
        return null;
      }
      const eligibility = ctx.output.measurements.positionEligibility.status;
      if (eligibility === PushUpEligibilityStatus.CANNOT_ASSESS) {
        return {
          semanticId: 'push_up.position_cannot_assess',
          title: 'Cannot Assess Position',
          message:
            'Push-up position cannot be assessed. Keep selected shoulder, hip, and ankle visible.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: {
            eligibility,
          },
        };
      }
      return null;
    },
  };

  const pushUpCycleCompleted: FeedbackRule = {
    id: 'push_up.cycle_completed',
    displayName: 'Push-Up Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.PUSH_UP,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('standard_floor_push_up', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isPushUpExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.PUSH_UP,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'push_up.cycle_completed',
        title: `Rep ${newRep} Recorded`,
        message: 'Configured push-up movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:push_up:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 4. Disabled Future Technique Rule Examples (Task 11 — NEVER enabled in prod)
  // -------------------------------------------------------------------------

  const experimentalSquatTorsoExample: FeedbackRule = {
    id: 'experimental.squat_torso_technique_example',
    displayName: 'Experimental Squat Torso Example (Disabled)',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    exerciseId: ExerciseId.SQUAT,
    requiredMeasurements: ['torso_inclination'],
    supportedCameraViews: [CameraView.SIDE],
    applicableStages: ['BOTTOM'],
    requiresReliableTracking: true,
    validation: unapprovedExperimentalMeta(
      'bodyweight_squat',
      ['torso_inclination'],
      [
        'Unvalidated placeholder demonstrating future rule structure only.',
        'Appropriate torso inclination varies by squat archetype and anthropometry.',
      ],
    ),
    defaultConfig: {
      enabled: false,
      priority: FeedbackPriority.APPROVED_CORRECTION,
      timing: {
        entryDebounceMs: 500,
        exitDebounceMs: 0,
        cooldownMs: 5000,
        minDisplayDurationMs: 1500,
        maxDisplayDurationMs: 3000,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (!ctx.output || !isSquatExerciseOutput(ctx.output)) return null;
      const angle = ctx.output.measurements.torsoResult?.smoothedAngle;
      if (angle === null || angle === undefined) return null;
      return {
        semanticId: 'experimental.squat_torso',
        title: 'Experimental Torso Observation',
        message: `Observed torso angle: ${Math.round(angle)}°`,
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: true,
      };
    },
  };

  const experimentalBicepCurlExample: FeedbackRule = {
    id: 'experimental.bicep_curl_elbow_technique_example',
    displayName: 'Experimental Bicep Curl Example (Disabled)',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    exerciseId: ExerciseId.BICEP_CURL,
    requiredMeasurements: [],
    supportedCameraViews: [CameraView.SIDE],
    applicableStages: ['CONTRACTED'],
    requiresReliableTracking: true,
    validation: unapprovedExperimentalMeta(
      'single_arm_bicep_curl',
      ['left_elbow_angle', 'right_elbow_angle'],
      ['Unvalidated placeholder; trainer review and physical validation required.'],
    ),
    defaultConfig: {
      enabled: false,
      priority: FeedbackPriority.APPROVED_CORRECTION,
      timing: {
        entryDebounceMs: 500,
        exitDebounceMs: 0,
        cooldownMs: 5000,
        minDisplayDurationMs: 1500,
        maxDisplayDurationMs: 3000,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (!ctx.output || !isBicepCurlExerciseOutput(ctx.output)) return null;
      const activeAngle = ctx.output.measurements.activeElbowAngle;
      if (activeAngle === null) return null;
      return {
        semanticId: 'experimental.bicep_curl_elbow',
        title: 'Experimental Elbow Observation',
        message: `Observed elbow angle: ${Math.round(activeAngle)}°`,
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: true,
      };
    },
  };

  const experimentalPushUpExample: FeedbackRule = {
    id: 'experimental.push_up_hip_displacement_example',
    displayName: 'Experimental Push-Up Hip Displacement Example (Disabled)',
    category: FeedbackCategory.TECHNIQUE_CORRECTION,
    exerciseId: ExerciseId.PUSH_UP,
    requiredMeasurements: [],
    supportedCameraViews: [CameraView.SIDE],
    applicableStages: ['DESCENDING', 'BOTTOM', 'ASCENDING'],
    requiresReliableTracking: true,
    validation: unapprovedExperimentalMeta(
      'standard_floor_push_up',
      ['push_up_body_line'],
      [
        'Unvalidated placeholder; 2D projected hip displacement is not spinal curvature or injury risk.',
      ],
    ),
    defaultConfig: {
      enabled: false,
      priority: FeedbackPriority.APPROVED_CORRECTION,
      timing: {
        entryDebounceMs: 500,
        exitDebounceMs: 0,
        cooldownMs: 5000,
        minDisplayDurationMs: 1500,
        maxDisplayDurationMs: 3000,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (!ctx.output || !isPushUpExerciseOutput(ctx.output)) return null;
      const disp = ctx.output.measurements.hipDisplacementRatio;
      if (disp === null) return null;
      return {
        semanticId: 'experimental.push_up_hip',
        title: 'Experimental Body-Line Observation',
        message: `Observed projected hip displacement: ${disp.toFixed(2)}`,
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: true,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 4. Forearm Plank Operational Rules
  // -------------------------------------------------------------------------

  const plankPositionNotRecognized: FeedbackRule = {
    id: 'plank.position_not_recognized',
    displayName: 'Plank Position Not Recognized',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.PLANK,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('forearm_plank', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isPlankExerciseOutput(ctx.output)
      ) {
        return null;
      }
      const eligibility = ctx.output.measurements.positionEligibility.status;
      if (eligibility === PlankEligibilityStatus.NOT_ELIGIBLE) {
        return {
          semanticId: 'plank.position_not_recognized',
          title: 'Plank Position Not Recognized',
          message:
            'Forearm plank position not recognized; hold timer paused. Side view recommended.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: { eligibility },
        };
      }
      return null;
    },
  };

  const plankPositionCannotAssess: FeedbackRule = {
    id: 'plank.position_cannot_assess',
    displayName: 'Plank Position Cannot Be Assessed',
    category: FeedbackCategory.MEASUREMENT_AVAILABILITY,
    exerciseId: ExerciseId.PLANK,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('forearm_plank', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
        exitDebounceMs: 0,
        cooldownMs: 3500,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (
        !ctx.isPersonDetected ||
        ctx.isStale ||
        !ctx.output ||
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isPlankExerciseOutput(ctx.output)
      ) {
        return null;
      }
      const eligibility = ctx.output.measurements.positionEligibility.status;
      if (eligibility === PlankEligibilityStatus.CANNOT_ASSESS) {
        return {
          semanticId: 'plank.position_cannot_assess',
          title: 'Cannot Assess Plank Position',
          message:
            'Keep selected-side shoulder, elbow, hip, and ankle visible in side view.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: { eligibility },
        };
      }
      return null;
    },
  };

  const plankHoldMilestone: FeedbackRule = {
    id: 'plank.hold_milestone',
    displayName: 'Plank Hold Duration Milestone',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.PLANK,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: ['HOLDING'],
    requiresReliableTracking: true,
    validation: operationalMeta('forearm_plank', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 1200,
        maxDisplayDurationMs: 2500,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isPlankExerciseOutput(ctx.output)) return null;
      const holdSec = Math.floor(ctx.output.repetition.holdDurationSec ?? 0);
      if (holdSec < 10 || holdSec % 10 !== 0) return null;
      const key = `plank:${ctx.expectedTrackerGeneration}`;
      const prev = lastPlankMilestoneByKey.get(key) ?? 0;
      if (holdSec <= prev) return null;
      lastPlankMilestoneByKey.set(key, holdSec);
      return {
        semanticId: 'plank.hold_milestone',
        title: `${holdSec}s Hold Reached`,
        message: `Forearm plank held for ${holdSec} seconds.`,
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `hold:plank:${ctx.expectedTrackerGeneration}:${holdSec}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 5. Glute Bridge Operational Rules
  // -------------------------------------------------------------------------

  const gluteBridgePositionNotRecognized: FeedbackRule = {
    id: 'glute_bridge.position_not_recognized',
    displayName: 'Glute Bridge Position Not Recognized',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.GLUTE_BRIDGE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('supine_glute_bridge', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isGluteBridgeExerciseOutput(ctx.output)
      ) {
        return null;
      }
      const eligibility = ctx.output.measurements.positionEligibility.status;
      if (eligibility === GluteBridgeEligibilityStatus.NOT_ELIGIBLE) {
        return {
          semanticId: 'glute_bridge.position_not_recognized',
          title: 'Glute Bridge Position Not Recognized',
          message:
            'Lie supine with knees bent in side view to track glute bridge cycles.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: { eligibility },
        };
      }
      return null;
    },
  };

  const gluteBridgeCycleCompleted: FeedbackRule = {
    id: 'glute_bridge.cycle_completed',
    displayName: 'Glute Bridge Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.GLUTE_BRIDGE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('supine_glute_bridge', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isGluteBridgeExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.GLUTE_BRIDGE,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'glute_bridge.cycle_completed',
        title: `Rep ${newRep} Recorded`,
        message: 'Configured glute bridge movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:glute_bridge:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 6. Stationary Split-Stance Lunge Operational Rules
  // -------------------------------------------------------------------------

  const lungeUnsupportedVariation: FeedbackRule = {
    id: 'lunge.unsupported_variation',
    displayName: 'Unsupported Lunge Stance',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.LUNGE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('stationary_split_stance_lunge', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isLungeExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (ctx.output.measurements.stanceEvaluation.status === LungeStanceStatus.UNSUPPORTED_VARIATION) {
        return {
          semanticId: 'lunge.unsupported_variation',
          title: 'Unsupported Lunge Stance',
          message:
            'Use a stationary split stance in side view with your selected lead leg forward.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
          supportingDiagnostics: {
            stanceStatus: ctx.output.measurements.stanceEvaluation.status,
          },
        };
      }
      return null;
    },
  };

  const lungeCycleCompleted: FeedbackRule = {
    id: 'lunge.cycle_completed',
    displayName: 'Lunge Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.LUNGE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('stationary_split_stance_lunge', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isLungeExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.LUNGE,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      const leg = ctx.output.measurements.leadLeg;
      return {
        semanticId: 'lunge.cycle_completed',
        title: `Rep ${newRep} Recorded (${leg} Lead)`,
        message: 'Configured split-stance lunge movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:lunge:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 7. Standing Calf Raise Operational Rules
  // -------------------------------------------------------------------------

  const calfRaiseFootUnavailable: FeedbackRule = {
    id: 'calf_raise.foot_landmarks_unavailable',
    displayName: 'Calf Raise Foot Landmarks Unavailable',
    category: FeedbackCategory.MEASUREMENT_AVAILABILITY,
    exerciseId: ExerciseId.CALF_RAISE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('standing_calf_raise', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isCalfRaiseExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (ctx.output.measurements.footLandmarksUnavailable) {
        return {
          semanticId: 'calf_raise.foot_landmarks_unavailable',
          title: 'Selected Foot Not Clearly Visible',
          message:
            'Required foot landmarks unavailable. Keep selected ankle, heel, and toe in side view.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      return null;
    },
  };

  const calfRaisePositionCannotAssess: FeedbackRule = {
    id: 'calf_raise.position_cannot_assess',
    displayName: 'Calf Raise Position Cannot Be Assessed',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.CALF_RAISE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('standing_calf_raise', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
        exitDebounceMs: 0,
        cooldownMs: 3500,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (
        !ctx.isPersonDetected ||
        ctx.isStale ||
        !ctx.output ||
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isCalfRaiseExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (
        !ctx.output.measurements.footLandmarksUnavailable &&
        ctx.output.measurements.positionEligibility.status !==
          CalfRaiseEligibilityStatus.ELIGIBLE
      ) {
        return {
          semanticId: 'calf_raise.position_cannot_assess',
          title: 'Position Cannot Be Assessed',
          message:
            'Stand upright with straight legs in side view to track standing calf raises.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      return null;
    },
  };

  const calfRaiseCycleCompleted: FeedbackRule = {
    id: 'calf_raise.cycle_completed',
    displayName: 'Calf Raise Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.CALF_RAISE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('standing_calf_raise', [CameraView.SIDE], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isCalfRaiseExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.CALF_RAISE,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'calf_raise.cycle_completed',
        title: `Rep ${newRep} Recorded`,
        message: 'Configured calf raise movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:calf_raise:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 8. Standard Jumping Jack Operational Rules
  // -------------------------------------------------------------------------

  const jumpingJackFrontViewRecommended: FeedbackRule = {
    id: 'jumping_jack.front_view_recommended',
    displayName: 'Front View Recommended for Jumping Jacks',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.JUMPING_JACK,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('standard_jumping_jack', [CameraView.FRONT], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isJumpingJackExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (ctx.output.measurements.isFrontViewRecommended) {
        return {
          semanticId: 'jumping_jack.front_view_recommended',
          title: 'Front View Recommended',
          message:
            'Front camera view recommended for jumping jacks so both arms and legs are visible.',
          availability: FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      return null;
    },
  };

  const jumpingJackBilateralUnavailable: FeedbackRule = {
    id: 'jumping_jack.bilateral_landmarks_unavailable',
    displayName: 'Jumping Jack Bilateral Landmarks Unavailable',
    category: FeedbackCategory.MEASUREMENT_AVAILABILITY,
    exerciseId: ExerciseId.JUMPING_JACK,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('standard_jumping_jack', [CameraView.FRONT], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isJumpingJackExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (
        ctx.output.measurements.bilateralLandmarksUnavailable ||
        ctx.output.measurements.bilateralEvaluation.status ===
          JumpingJackEligibilityStatus.NOT_ELIGIBLE
      ) {
        return {
          semanticId: 'jumping_jack.bilateral_landmarks_unavailable',
          title: ctx.output.measurements.bilateralLandmarksUnavailable
            ? 'Required Bilateral Landmarks Unavailable'
            : 'Position Cannot Be Assessed',
          message: ctx.output.measurements.bilateralLandmarksUnavailable
            ? 'Keep both shoulders, wrists, hips, and ankles visible in front view.'
            : 'Stand upright facing the camera to track jumping jacks.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      return null;
    },
  };

  const jumpingJackCycleCompleted: FeedbackRule = {
    id: 'jumping_jack.cycle_completed',
    displayName: 'Jumping Jack Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.JUMPING_JACK,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('standard_jumping_jack', [CameraView.FRONT], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isJumpingJackExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.JUMPING_JACK,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'jumping_jack.cycle_completed',
        title: `Rep ${newRep} Recorded`,
        message: 'Configured jumping jack movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:jumping_jack:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 9. Standing Dumbbell Shoulder Press Operational Rules
  // -------------------------------------------------------------------------

  const shoulderPressPositionUnavailable: FeedbackRule = {
    id: 'shoulder_press.position_unavailable',
    displayName: 'Shoulder Press Position Unavailable',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.SHOULDER_PRESS,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta(
      'single_arm_standing_shoulder_press',
      [CameraView.FRONT, CameraView.THREE_QUARTER],
      [],
    ),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
        exitDebounceMs: 0,
        cooldownMs: 3500,
        minDisplayDurationMs: 1000,
        maxDisplayDurationMs: null,
      },
      visualEligible: true,
      voiceEligible: false,
    },
    evaluate(ctx) {
      if (
        !ctx.isPersonDetected ||
        ctx.isStale ||
        !ctx.output ||
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isShoulderPressExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (
        ctx.output.measurements.positionEligibility.status !==
        ShoulderPressEligibilityStatus.ELIGIBLE
      ) {
        return {
          semanticId: 'shoulder_press.position_unavailable',
          title: 'Position Cannot Be Assessed',
          message:
            'Stand upright in front or 45° view with your selected arm clearly visible.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      return null;
    },
  };

  const shoulderPressCycleCompleted: FeedbackRule = {
    id: 'shoulder_press.cycle_completed',
    displayName: 'Shoulder Press Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.SHOULDER_PRESS,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta(
      'single_arm_standing_shoulder_press',
      [CameraView.FRONT, CameraView.THREE_QUARTER],
      [],
    ),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isShoulderPressExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.SHOULDER_PRESS,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'shoulder_press.cycle_completed',
        title: `Rep ${newRep} Recorded (${ctx.output.measurements.selectedSide})`,
        message: 'Configured shoulder press movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:shoulder_press:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  // -------------------------------------------------------------------------
  // 10. Standing Dumbbell Lateral Raise Operational Rules
  // -------------------------------------------------------------------------

  const lateralRaiseFrontViewRecommended: FeedbackRule = {
    id: 'lateral_raise.front_view_recommended',
    displayName: 'Front View Recommended for Lateral Raise',
    category: FeedbackCategory.CAMERA_GUIDANCE,
    exerciseId: ExerciseId.LATERAL_RAISE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: false,
    validation: operationalMeta('single_arm_standing_lateral_raise', [CameraView.FRONT], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      timing: {
        entryDebounceMs: 500,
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
        ctx.output.exerciseId !== ctx.expectedExerciseId ||
        ctx.outputTrackerGeneration !== ctx.expectedTrackerGeneration ||
        !isLateralRaiseExerciseOutput(ctx.output)
      ) {
        return null;
      }
      if (ctx.output.measurements.isFrontViewRecommended) {
        return {
          semanticId: 'lateral_raise.front_view_recommended',
          title: 'Front View Recommended',
          message:
            'Front camera view recommended for lateral raises so lateral arm elevation is clearly visible.',
          availability: FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      if (
        ctx.output.measurements.positionEligibility.status !==
        LateralRaiseEligibilityStatus.ELIGIBLE
      ) {
        return {
          semanticId: 'lateral_raise.front_view_recommended',
          title: 'Position Cannot Be Assessed',
          message:
            'Stand upright in front view with your selected arm clearly visible.',
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          isPersistentStatus: true,
          dependsOnLiveMeasurement: true,
        };
      }
      return null;
    },
  };

  const lateralRaiseCycleCompleted: FeedbackRule = {
    id: 'lateral_raise.cycle_completed',
    displayName: 'Lateral Raise Movement Cycle Completed',
    category: FeedbackCategory.MOVEMENT_EVENT,
    exerciseId: ExerciseId.LATERAL_RAISE,
    requiredMeasurements: [],
    supportedCameraViews: null,
    applicableStages: null,
    requiresReliableTracking: true,
    validation: operationalMeta('single_arm_standing_lateral_raise', [CameraView.FRONT], []),
    defaultConfig: {
      enabled: true,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      timing: {
        entryDebounceMs: 0,
        exitDebounceMs: 0,
        cooldownMs: 0,
        minDisplayDurationMs: 900,
        maxDisplayDurationMs: 2200,
      },
      visualEligible: true,
      voiceEligible: true,
    },
    evaluate(ctx) {
      if (!ctx.output || !isLateralRaiseExerciseOutput(ctx.output)) return null;
      const newRep = detectNewCycleRep(
        ExerciseId.LATERAL_RAISE,
        ctx.expectedTrackerGeneration,
        ctx.output.repetition.reps,
      );
      if (newRep === null) return null;
      return {
        semanticId: 'lateral_raise.cycle_completed',
        title: `Rep ${newRep} Recorded (${ctx.output.measurements.selectedSide})`,
        message: 'Configured lateral raise movement cycle completed.',
        availability: FeedbackAvailabilityStatus.AVAILABLE,
        isPersistentStatus: false,
        dependsOnLiveMeasurement: false,
        eventKey: `cycle:lateral_raise:${ctx.expectedTrackerGeneration}:${newRep}`,
      };
    },
  };

  return [
    squatTorsoCannotAssess,
    squatCycleCompleted,
    bicepCurlCycleCompleted,
    pushUpPositionNotRecognized,
    pushUpPositionCannotAssess,
    pushUpCycleCompleted,
    plankPositionNotRecognized,
    plankPositionCannotAssess,
    plankHoldMilestone,
    gluteBridgePositionNotRecognized,
    gluteBridgeCycleCompleted,
    lungeUnsupportedVariation,
    lungeCycleCompleted,
    calfRaiseFootUnavailable,
    calfRaisePositionCannotAssess,
    calfRaiseCycleCompleted,
    jumpingJackFrontViewRecommended,
    jumpingJackBilateralUnavailable,
    jumpingJackCycleCompleted,
    shoulderPressPositionUnavailable,
    shoulderPressCycleCompleted,
    lateralRaiseFrontViewRecommended,
    lateralRaiseCycleCompleted,
    experimentalSquatTorsoExample,
    experimentalBicepCurlExample,
    experimentalPushUpExample,
  ];
}
