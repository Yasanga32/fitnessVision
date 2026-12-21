/**
 * Exercise & Program Demonstration Asset Manifest (STEP 7.10, Sections 5 & 12).
 *
 * Pure TypeScript module (zero React Native runtime imports) supporting:
 * - Local images, animations, videos, and optional remote URLs with poster frames.
 * - Deterministic offline fallback and clearly labeled placeholders until
 *   original or properly licensed media assets are produced.
 * - Covers all 10 implemented exercises and 6 guided workout programs.
 */

import { ExerciseId, type ExerciseTypeId } from '../types/exercise.ts';
import type { CameraView } from '../utils/torsoInclination.ts';

export const DEMONSTRATION_MANIFEST_VERSION = '1.0.0' as const;

export type DemonstrationMediaType =
  | 'PLACEHOLDER'
  | 'LOCAL_IMAGE'
  | 'REMOTE_IMAGE'
  | 'ANIMATION'
  | 'VIDEO';

export type AssetLicenseStatus =
  | 'PENDING_PRODUCTION'
  | 'ORIGINAL_IN_HOUSE'
  | 'LICENSED_COMMERCIAL';

export interface ExerciseDemonstrationSpec {
  readonly exerciseId: Exclude<ExerciseTypeId, 'unknown'>;
  readonly assetId: string;
  readonly displayName: string;
  readonly supportedVariation: string;
  readonly recommendedCameraView: CameraView;
  readonly cameraSetupCue: string;
  readonly mediaType: DemonstrationMediaType;
  readonly mediaUri: string | null;
  readonly posterUri: string | null;
  readonly offlineFallbackSummary: string;
  readonly keyPositions: readonly string[];
  readonly licenseStatus: AssetLicenseStatus;
  readonly licenseNote: string;
}

export interface ResolvedDemonstrationPresentation {
  readonly spec: ExerciseDemonstrationSpec;
  readonly renderMode: 'MEDIA' | 'OFFLINE_FALLBACK' | 'PLACEHOLDER';
  readonly badgeLabel: string;
  readonly accessibleLabel: string;
  readonly fallbackNotice: string | null;
}

export interface ProgramArtworkSpec {
  readonly programId: string;
  readonly assetId: string;
  readonly title: string;
  readonly mediaType: DemonstrationMediaType;
  readonly uri: string | null;
  readonly licenseStatus: AssetLicenseStatus;
  readonly accentTag: string;
}

export interface BrandingAssetSpec {
  readonly id: string;
  readonly purpose: string;
  readonly path: string;
  readonly recommendedSpec: string;
  readonly status: 'PRESENT_PLACEHOLDER' | 'PRODUCTION_READY' | 'PENDING_CREATION';
}

export const EXERCISE_DEMONSTRATION_MANIFEST: readonly ExerciseDemonstrationSpec[] = [
  {
    exerciseId: ExerciseId.SQUAT,
    assetId: 'demo_squat_v1',
    displayName: 'Squat',
    supportedVariation: 'Bodyweight Standing Squat',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side or 45° view with full body from shoulders to ankles visible.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Stand shoulder-width, lower hips smoothly, and return upright.',
    keyPositions: ['Standing upright', 'Controlled bottom depth', 'Full standing lockout'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original side-view bodyweight squat loop before public release.',
  },
  {
    exerciseId: ExerciseId.PUSH_UP,
    assetId: 'demo_push_up_v1',
    displayName: 'Push-Up',
    supportedVariation: 'Standard Floor Push-Up',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side floor view showing shoulder, elbow, wrist, hip, and ankle.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Standard floor plank stance, lower chest with elbows controlled, press back up.',
    keyPositions: ['High plank top', 'Controlled lowered chest', 'Full elbow extension'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original floor push-up loop (standard variation only).',
  },
  {
    exerciseId: ExerciseId.BICEP_CURL,
    assetId: 'demo_bicep_curl_v1',
    displayName: 'Bicep Curl',
    supportedVariation: 'Single-Arm Standing Bicep Curl',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side view with selected arm facing the camera from shoulder to wrist.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Keep upper arm steady, curl selected forearm upward, lower back to extension.',
    keyPositions: ['Arm extended at side', 'Peak elbow flexion', 'Controlled return'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original single-arm dumbbell bicep curl loop.',
  },
  {
    exerciseId: ExerciseId.PLANK,
    assetId: 'demo_plank_v1',
    displayName: 'Forearm Plank',
    supportedVariation: 'Standard Forearm Plank (Timed Hold)',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side floor view showing shoulder, elbow, hip, knee, and ankle.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Support on forearms and toes, hold steady while valid hold time accumulates.',
    keyPositions: ['Forearms grounded', 'Steady torso alignment', 'Continuous hold'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original side-view forearm plank still/loop.',
  },
  {
    exerciseId: ExerciseId.GLUTE_BRIDGE,
    assetId: 'demo_glute_bridge_v1',
    displayName: 'Glute Bridge',
    supportedVariation: 'Supine Bodyweight Glute Bridge',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side floor view showing shoulder, hip, knee, and ankle.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Lie supine with knees bent, lift hips smoothly into extension, lower down.',
    keyPositions: ['Hips lowered on floor', 'Hips raised in bridge', 'Controlled lowering'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original side-view glute bridge loop.',
  },
  {
    exerciseId: ExerciseId.LUNGE,
    assetId: 'demo_lunge_v1',
    displayName: 'Stationary Lunge',
    supportedVariation: 'Stationary Split-Stance Lunge',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side view with selected lead leg clearly visible from hip to ankle.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Take a stationary split stance, lower vertically, and press back to start.',
    keyPositions: ['Split stance top', 'Controlled lowered lunge', 'Return to split stance'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original stationary split-stance lunge loop.',
  },
  {
    exerciseId: ExerciseId.CALF_RAISE,
    assetId: 'demo_calf_raise_v1',
    displayName: 'Calf Raise',
    supportedVariation: 'Standing Bodyweight Calf Raise',
    recommendedCameraView: 'SIDE',
    cameraSetupCue: 'Side view with lower leg, ankle, heel, and toe fully inside frame.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Stand tall, rise onto the balls of your feet, pause briefly, lower heels.',
    keyPositions: ['Heels flat', 'Elevated heel peak', 'Controlled heel return'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original side-view standing calf raise loop.',
  },
  {
    exerciseId: ExerciseId.JUMPING_JACK,
    assetId: 'demo_jumping_jack_v1',
    displayName: 'Jumping Jack',
    supportedVariation: 'Standard Coordinated Jumping Jack',
    recommendedCameraView: 'FRONT',
    cameraSetupCue: 'Front view with full body from overhead reach to ankles visible.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Open both arms overhead while stepping/jumping feet wide, then close together.',
    keyPositions: ['Arms down, feet together', 'Arms overhead, feet wide', 'Return closed'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original front-view jumping jack loop.',
  },
  {
    exerciseId: ExerciseId.SHOULDER_PRESS,
    assetId: 'demo_shoulder_press_v1',
    displayName: 'Shoulder Press',
    supportedVariation: 'Single-Arm Standing Dumbbell Shoulder Press',
    recommendedCameraView: 'FRONT',
    cameraSetupCue: 'Front or 45° view with selected shoulder, elbow, wrist, and overhead clearance.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Start racked at shoulder height, press smoothly overhead, lower with control.',
    keyPositions: ['Racked near shoulder', 'Overhead arm extension', 'Controlled return'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original single-arm standing shoulder press loop.',
  },
  {
    exerciseId: ExerciseId.LATERAL_RAISE,
    assetId: 'demo_lateral_raise_v1',
    displayName: 'Lateral Raise',
    supportedVariation: 'Single-Arm Standing Dumbbell Lateral Raise',
    recommendedCameraView: 'FRONT',
    cameraSetupCue: 'Front view with selected shoulder, elbow, wrist, and torso visible.',
    mediaType: 'PLACEHOLDER',
    mediaUri: null,
    posterUri: null,
    offlineFallbackSummary: 'Raise selected arm out to the side toward shoulder height, then lower smoothly.',
    keyPositions: ['Arm resting at side', 'Arm raised to shoulder level', 'Controlled lowering'],
    licenseStatus: 'PENDING_PRODUCTION',
    licenseNote: 'Placeholder — record original single-arm lateral raise loop.',
  },
];

export const WORKOUT_PROGRAM_ASSET_MANIFEST: readonly ProgramArtworkSpec[] = [
  {
    programId: 'prog_full_body_bodyweight',
    assetId: 'program_cover_full_body_v1',
    title: 'Full Body Bodyweight',
    mediaType: 'PLACEHOLDER',
    uri: null,
    licenseStatus: 'PENDING_PRODUCTION',
    accentTag: 'FULL BODY',
  },
  {
    programId: 'prog_upper_body_dumbbell',
    assetId: 'program_cover_upper_dumbbell_v1',
    title: 'Upper Body Dumbbell',
    mediaType: 'PLACEHOLDER',
    uri: null,
    licenseStatus: 'PENDING_PRODUCTION',
    accentTag: 'UPPER BODY',
  },
  {
    programId: 'prog_lower_body_bodyweight',
    assetId: 'program_cover_lower_body_v1',
    title: 'Lower Body Bodyweight',
    mediaType: 'PLACEHOLDER',
    uri: null,
    licenseStatus: 'PENDING_PRODUCTION',
    accentTag: 'LOWER BODY',
  },
  {
    programId: 'prog_core_workout',
    assetId: 'program_cover_core_v1',
    title: 'Core Workout',
    mediaType: 'PLACEHOLDER',
    uri: null,
    licenseStatus: 'PENDING_PRODUCTION',
    accentTag: 'CORE',
  },
  {
    programId: 'prog_dumbbell_strength',
    assetId: 'program_cover_dumbbell_strength_v1',
    title: 'Dumbbell Strength',
    mediaType: 'PLACEHOLDER',
    uri: null,
    licenseStatus: 'PENDING_PRODUCTION',
    accentTag: 'STRENGTH',
  },
  {
    programId: 'prog_bodyweight_cardio',
    assetId: 'program_cover_cardio_v1',
    title: 'Bodyweight Cardio',
    mediaType: 'PLACEHOLDER',
    uri: null,
    licenseStatus: 'PENDING_PRODUCTION',
    accentTag: 'CARDIO',
  },
];

export const APP_BRANDING_ASSET_MANIFEST: readonly BrandingAssetSpec[] = [
  {
    id: 'app_icon',
    purpose: 'Primary iOS & Android App Icon',
    path: 'mobile/assets/icon.png',
    recommendedSpec: '1024×1024 PNG, opaque #0D0F12 background with #C4FF2E fitnessVision mark',
    status: 'PRESENT_PLACEHOLDER',
  },
  {
    id: 'android_adaptive_foreground',
    purpose: 'Android Adaptive Icon Foreground',
    path: 'mobile/assets/android-icon-foreground.png',
    recommendedSpec: '1024×1024 PNG with 66% safe-zone centered mark on transparent background',
    status: 'PRESENT_PLACEHOLDER',
  },
  {
    id: 'android_monochrome_notification',
    purpose: 'Android Monochrome & Notification Icon',
    path: 'mobile/assets/android-icon-monochrome.png',
    recommendedSpec: '96×96+ single-color white silhouette on transparent background (tinted #C4FF2E)',
    status: 'PRESENT_PLACEHOLDER',
  },
  {
    id: 'splash_screen',
    purpose: 'Launch Splash Screen Graphic',
    path: 'mobile/assets/splash-icon.png',
    recommendedSpec: 'Centered fitnessVision emblem on #0D0F12 background (app.json splash configured)',
    status: 'PRESENT_PLACEHOLDER',
  },
  {
    id: 'store_screenshots',
    purpose: 'Google Play & Apple App Store Screenshots',
    path: 'Pending capture from physical Android/iOS builds',
    recommendedSpec: '6.5" iPhone, 6.7" iPhone, and 1080×1920+ Android captures of actual app screens',
    status: 'PENDING_CREATION',
  },
];

export function getExerciseDemonstrationSpec(
  exerciseId: ExerciseTypeId,
): ExerciseDemonstrationSpec | null {
  return (
    EXERCISE_DEMONSTRATION_MANIFEST.find((s) => s.exerciseId === exerciseId) ??
    null
  );
}

/**
 * Pure presentation resolver for exercise demonstration media.
 * Guarantees a usable offline fallback whenever remote media is unavailable or
 * when an exercise currently uses a clearly labeled placeholder.
 */
export function resolveDemonstrationPresentation(
  exerciseId: ExerciseTypeId,
  options: { isOffline?: boolean; remoteFailed?: boolean } = {},
): ResolvedDemonstrationPresentation | null {
  const spec = getExerciseDemonstrationSpec(exerciseId);
  if (!spec) return null;

  const isRemote =
    spec.mediaType === 'REMOTE_IMAGE' ||
    (spec.mediaUri !== null && /^https?:\/\//i.test(spec.mediaUri));

  if (spec.mediaType === 'PLACEHOLDER' || !spec.mediaUri) {
    return {
      spec,
      renderMode: 'PLACEHOLDER',
      badgeLabel: 'DEMONSTRATION PLACEHOLDER',
      accessibleLabel: `${spec.displayName} (${spec.supportedVariation}) demonstration placeholder. Recommended view: ${spec.recommendedCameraView}.`,
      fallbackNotice: spec.licenseNote,
    };
  }

  if (isRemote && (options.isOffline || options.remoteFailed)) {
    return {
      spec,
      renderMode: 'OFFLINE_FALLBACK',
      badgeLabel: 'OFFLINE GUIDE',
      accessibleLabel: `${spec.displayName} offline movement guide. ${spec.offlineFallbackSummary}`,
      fallbackNotice:
        'Remote demonstration media unavailable offline. Showing local movement guide.',
    };
  }

  return {
    spec,
    renderMode: 'MEDIA',
    badgeLabel: spec.mediaType.replace(/_/g, ' '),
    accessibleLabel: `${spec.displayName} demonstration (${spec.supportedVariation}).`,
    fallbackNotice: null,
  };
}
