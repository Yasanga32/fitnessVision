/**
 * Configurable Camera Setup Profiles for all 10 implemented home-workout
 * exercises (STEP 6.3.4, Section 1).
 *
 * Reuses `EXERCISE_MEASUREMENT_PROFILES` preferredCameraViews and only
 * requires the body region actually needed by each tracker (e.g., upper-body
 * exercises do NOT require full-body framing).
 *
 * All framing span and edge-margin ratios are provisional engineering defaults
 * pending physical Android validation.
 */

import {
  AnatomicalSide,
  ExerciseId,
  type ExerciseTypeId,
} from '../types/exercise.ts';
import {
  BodyFramingRegion,
  type CameraSetupProfile,
} from '../types/readiness.ts';
import { EXERCISE_MEASUREMENT_PROFILES } from '../analysis/exerciseMeasurementProfiles.ts';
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
import {
  LEFT_FOOT_INDEX,
  LEFT_HEEL,
  RIGHT_FOOT_INDEX,
  RIGHT_HEEL,
} from '../utils/calfRaisePosition.ts';
import { CameraView } from '../utils/torsoInclination.ts';

export const LANDMARK_DISPLAY_LABELS: Readonly<Record<number, string>> = {
  [LEFT_SHOULDER]: 'Left Shoulder',
  [RIGHT_SHOULDER]: 'Right Shoulder',
  [LEFT_ELBOW]: 'Left Elbow',
  [RIGHT_ELBOW]: 'Right Elbow',
  [LEFT_WRIST]: 'Left Wrist',
  [RIGHT_WRIST]: 'Right Wrist',
  [LEFT_HIP]: 'Left Hip',
  [RIGHT_HIP]: 'Right Hip',
  [LEFT_KNEE]: 'Left Knee',
  [RIGHT_KNEE]: 'Right Knee',
  [LEFT_ANKLE]: 'Left Ankle',
  [RIGHT_ANKLE]: 'Right Ankle',
  [LEFT_HEEL]: 'Left Heel',
  [RIGHT_HEEL]: 'Right Heel',
  [LEFT_FOOT_INDEX]: 'Left Foot',
  [RIGHT_FOOT_INDEX]: 'Right Foot',
};

export const EXERCISE_CAMERA_PROFILES: Record<
  Exclude<ExerciseTypeId, 'unknown'>,
  CameraSetupProfile
> = {
  [ExerciseId.SQUAT]: {
    exerciseId: ExerciseId.SQUAT,
    displayName: 'Squat',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.SQUAT].preferredCameraViews,
    acceptableCameraViews: [
      CameraView.SIDE,
      CameraView.THREE_QUARTER,
      CameraView.FRONT,
    ],
    requiredBodyRegion: BodyFramingRegion.FULL_BODY,
    requiredBodyRegionLabel: 'Full body (shoulders to ankles)',
    requiresSelectedSide: false,
    leftRequiredLandmarks: [LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE],
    rightRequiredLandmarks: [RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE],
    minRequiredSpanRatio: 0.25,
    maxRequiredSpanRatio: 0.94,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways or 45° to the camera for torso tracking.',
    framingInstruction: 'Adjust the phone so shoulders, hips, knees, and ankles are visible.',
    setupNotes: [
      'Side or 45° view enables 2D torso inclination; front view tracks reps only.',
    ],
  },
  [ExerciseId.PUSH_UP]: {
    exerciseId: ExerciseId.PUSH_UP,
    displayName: 'Push-Up',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.PUSH_UP].preferredCameraViews,
    acceptableCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.FLOOR_FULL_BODY,
    requiredBodyRegionLabel: 'Full floor profile (shoulder to ankle)',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [
      LEFT_SHOULDER,
      LEFT_ELBOW,
      LEFT_WRIST,
      LEFT_HIP,
      LEFT_KNEE,
      LEFT_ANKLE,
    ],
    rightRequiredLandmarks: [
      RIGHT_SHOULDER,
      RIGHT_ELBOW,
      RIGHT_WRIST,
      RIGHT_HIP,
      RIGHT_KNEE,
      RIGHT_ANKLE,
    ],
    minRequiredSpanRatio: 0.22,
    maxRequiredSpanRatio: 0.95,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways to the camera.',
    framingInstruction:
      'Adjust the phone low enough that your selected shoulder, wrist, hip, and ankle stay visible.',
    setupNotes: ['Side view required for floor push-up position eligibility.'],
  },
  [ExerciseId.BICEP_CURL]: {
    exerciseId: ExerciseId.BICEP_CURL,
    displayName: 'Bicep Curl',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.BICEP_CURL].preferredCameraViews,
    acceptableCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.UPPER_BODY,
    requiredBodyRegionLabel: 'Upper body & selected arm',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST, LEFT_HIP],
    rightRequiredLandmarks: [RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST, RIGHT_HIP],
    minRequiredSpanRatio: 0.14,
    maxRequiredSpanRatio: 0.92,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways to the camera with your selected arm facing the lens.',
    framingInstruction:
      'Adjust the phone so your selected shoulder, elbow, wrist, and hip are visible.',
    setupNotes: ['Full-body framing is not required for single-arm bicep curls.'],
  },
  [ExerciseId.PLANK]: {
    exerciseId: ExerciseId.PLANK,
    displayName: 'Forearm Plank',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.PLANK].preferredCameraViews,
    acceptableCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.FLOOR_FULL_BODY,
    requiredBodyRegionLabel: 'Full floor profile (shoulder to ankle)',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [
      LEFT_SHOULDER,
      LEFT_ELBOW,
      LEFT_WRIST,
      LEFT_HIP,
      LEFT_KNEE,
      LEFT_ANKLE,
    ],
    rightRequiredLandmarks: [
      RIGHT_SHOULDER,
      RIGHT_ELBOW,
      RIGHT_WRIST,
      RIGHT_HIP,
      RIGHT_KNEE,
      RIGHT_ANKLE,
    ],
    minRequiredSpanRatio: 0.22,
    maxRequiredSpanRatio: 0.95,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways to the camera.',
    framingInstruction:
      'Adjust the phone so your selected forearm, shoulder, hip, and ankle are visible.',
    setupNotes: ['Hold timer pauses automatically when framing or tracking is lost.'],
  },
  [ExerciseId.GLUTE_BRIDGE]: {
    exerciseId: ExerciseId.GLUTE_BRIDGE,
    displayName: 'Glute Bridge',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.GLUTE_BRIDGE].preferredCameraViews,
    acceptableCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.FLOOR_FULL_BODY,
    requiredBodyRegionLabel: 'Supine floor profile (shoulder to ankle)',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [LEFT_SHOULDER, LEFT_HIP, LEFT_KNEE, LEFT_ANKLE],
    rightRequiredLandmarks: [RIGHT_SHOULDER, RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE],
    minRequiredSpanRatio: 0.20,
    maxRequiredSpanRatio: 0.95,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways to the camera.',
    framingInstruction:
      'Adjust the phone so your selected shoulder, hip, bent knee, and ankle are visible.',
    setupNotes: ['Side view required to observe supine hip extension clearly.'],
  },
  [ExerciseId.LUNGE]: {
    exerciseId: ExerciseId.LUNGE,
    displayName: 'Stationary Lunge',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.LUNGE].preferredCameraViews,
    acceptableCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.FULL_BODY,
    requiredBodyRegionLabel: 'Full split-stance body (shoulder to ankles)',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [
      LEFT_SHOULDER,
      LEFT_HIP,
      LEFT_KNEE,
      LEFT_ANKLE,
      RIGHT_ANKLE,
    ],
    rightRequiredLandmarks: [
      RIGHT_SHOULDER,
      RIGHT_HIP,
      RIGHT_KNEE,
      RIGHT_ANKLE,
      LEFT_ANKLE,
    ],
    minRequiredSpanRatio: 0.25,
    maxRequiredSpanRatio: 0.94,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways to the camera in a stationary split stance.',
    framingInstruction:
      'Adjust the phone so your torso, lead leg, and both ankles stay visible.',
    setupNotes: ['Ensure your selected lead leg is clearly visible in side view.'],
  },
  [ExerciseId.CALF_RAISE]: {
    exerciseId: ExerciseId.CALF_RAISE,
    displayName: 'Calf Raise',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.CALF_RAISE].preferredCameraViews,
    acceptableCameraViews: [CameraView.SIDE, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.LOWER_BODY_AND_FOOT,
    requiredBodyRegionLabel: 'Side leg & foot (hip to heel/toe)',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [
      LEFT_SHOULDER,
      LEFT_HIP,
      LEFT_KNEE,
      LEFT_ANKLE,
      LEFT_HEEL,
      LEFT_FOOT_INDEX,
    ],
    rightRequiredLandmarks: [
      RIGHT_SHOULDER,
      RIGHT_HIP,
      RIGHT_KNEE,
      RIGHT_ANKLE,
      RIGHT_HEEL,
      RIGHT_FOOT_INDEX,
    ],
    minRequiredSpanRatio: 0.25,
    maxRequiredSpanRatio: 0.95,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Turn sideways to the camera so your foot profile is visible.',
    framingInstruction:
      'Adjust the phone so your selected ankle, heel, and toe are clearly visible.',
    setupNotes: ['Side view required to observe 2D heel lift relative to foot length.'],
  },
  [ExerciseId.JUMPING_JACK]: {
    exerciseId: ExerciseId.JUMPING_JACK,
    displayName: 'Jumping Jack',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.JUMPING_JACK].preferredCameraViews,
    acceptableCameraViews: [CameraView.FRONT],
    requiredBodyRegion: BodyFramingRegion.FULL_BODY,
    requiredBodyRegionLabel: 'Full body facing camera (overhead reach & feet)',
    requiresSelectedSide: false,
    leftRequiredLandmarks: [
      LEFT_SHOULDER,
      RIGHT_SHOULDER,
      LEFT_WRIST,
      RIGHT_WRIST,
      LEFT_HIP,
      RIGHT_HIP,
      LEFT_ANKLE,
      RIGHT_ANKLE,
    ],
    rightRequiredLandmarks: [
      LEFT_SHOULDER,
      RIGHT_SHOULDER,
      LEFT_WRIST,
      RIGHT_WRIST,
      LEFT_HIP,
      RIGHT_HIP,
      LEFT_ANKLE,
      RIGHT_ANKLE,
    ],
    minRequiredSpanRatio: 0.24,
    maxRequiredSpanRatio: 0.92,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Face the camera directly.',
    framingInstruction:
      'Adjust the phone so both shoulders, wrists, hips, and ankles remain visible.',
    setupNotes: ['Front view is required for bilateral arm & stance-width tracking.'],
  },
  [ExerciseId.SHOULDER_PRESS]: {
    exerciseId: ExerciseId.SHOULDER_PRESS,
    displayName: 'Shoulder Press',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.SHOULDER_PRESS].preferredCameraViews,
    acceptableCameraViews: [CameraView.FRONT, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.UPPER_BODY,
    requiredBodyRegionLabel: 'Upper body & overhead reach',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST, LEFT_HIP],
    rightRequiredLandmarks: [RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST, RIGHT_HIP],
    minRequiredSpanRatio: 0.14,
    maxRequiredSpanRatio: 0.90,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Face the camera (or turn 45°).',
    framingInstruction:
      'Adjust the phone so your selected arm, torso, and space above your head are visible.',
    setupNotes: ['Full-body framing is not required for standing shoulder press.'],
  },
  [ExerciseId.LATERAL_RAISE]: {
    exerciseId: ExerciseId.LATERAL_RAISE,
    displayName: 'Lateral Raise',
    preferredCameraViews:
      EXERCISE_MEASUREMENT_PROFILES[ExerciseId.LATERAL_RAISE].preferredCameraViews,
    acceptableCameraViews: [CameraView.FRONT, CameraView.THREE_QUARTER],
    requiredBodyRegion: BodyFramingRegion.UPPER_BODY,
    requiredBodyRegionLabel: 'Upper body & lateral arm sweep',
    requiresSelectedSide: true,
    leftRequiredLandmarks: [LEFT_SHOULDER, LEFT_ELBOW, LEFT_WRIST, LEFT_HIP],
    rightRequiredLandmarks: [RIGHT_SHOULDER, RIGHT_ELBOW, RIGHT_WRIST, RIGHT_HIP],
    minRequiredSpanRatio: 0.14,
    maxRequiredSpanRatio: 0.90,
    minEdgeMarginRatio: 0.02,
    viewInstruction: 'Face the camera directly.',
    framingInstruction:
      'Adjust the phone so your torso and full lateral arm raise stay inside the frame.',
    setupNotes: ['Full-body framing is not required for standing lateral raise.'],
  },
};

export function getCameraSetupProfile(
  exerciseId: ExerciseTypeId,
): CameraSetupProfile | null {
  if (exerciseId === ExerciseId.UNKNOWN) return null;
  return EXERCISE_CAMERA_PROFILES[exerciseId] ?? null;
}

export function getRequiredLandmarksForSide(
  profile: CameraSetupProfile,
  selectedSide: AnatomicalSide | null,
): readonly number[] {
  if (selectedSide === AnatomicalSide.RIGHT) {
    return profile.rightRequiredLandmarks;
  }
  return profile.leftRequiredLandmarks;
}
