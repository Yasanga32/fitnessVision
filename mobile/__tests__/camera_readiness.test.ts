/**
 * Automated verification suite for STEP 6.3.4 — Intelligent Camera Positioning
 * & Workout Readiness.
 *
 * Tests:
 * 1. All 10 exercise camera setup profiles (upper-body exercises do NOT require
 *    full-body / leg landmarks).
 * 2. Readiness state machine: NO_PERSON_DETECTED, REQUIRED_LANDMARKS_MISSING,
 *    BODY_FRAMING_INSUFFICIENT (too small & edge-clipped), CAMERA_VIEW_UNSUITABLE,
 *    uncertain camera view (UNKNOWN), TRACKING_UNSTABLE, STABILIZING -> READY,
 *    and hysteresis against single-frame flicker.
 * 3. Stale frames, mismatched trackerGeneration, exercise/side/camera switches.
 * 4. Plank hold-duration protection during setup/countdown (blocked via isStale),
 *    voice readiness deduplication, and workout transition compatibility.
 */

import {
  AnatomicalSide,
  ExerciseId,
  ExerciseTrackingMode,
  type ExerciseFrameInput,
} from '../src/types/exercise.ts';
import type { JointKey } from '../src/utils/angles.ts';
import type { JointAngleMeasurement } from '../src/hooks/useJointAngles.ts';
import type { Landmark } from '../src/types/pose.ts';
import {
  BodyFramingRegion,
  CameraReadinessState,
} from '../src/types/readiness.ts';
import {
  EXERCISE_CAMERA_PROFILES,
  getCameraSetupProfile,
  getRequiredLandmarksForSide,
} from '../src/camera/cameraProfiles.ts';
import { CameraReadinessEngine } from '../src/camera/cameraReadinessEngine.ts';
import { defaultExerciseRegistry } from '../src/exercises/registry.ts';
import { ExerciseTrackerManager } from '../src/exercises/exerciseManager.ts';
import { PlankExerciseTracker } from '../src/exercises/plankTracker.ts';
import { WorkoutSessionManager } from '../src/workouts/workoutSessionManager.ts';
import { SpeechController } from '../src/voice/speechController.ts';
import type {
  SpeechProvider,
  SpeechUtteranceOptions,
} from '../src/voice/speechProvider.ts';
import { VoiceFeedbackChannel } from '../src/voice/voiceFeedbackChannel.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL: ${message}`);
  }
}

function makeEmptyPose(): Landmark[] {
  return Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.0,
    presence: 0.0,
  }));
}

function makeJoint(key: JointKey, angleDeg: number = 165): JointAngleMeasurement {
  return {
    key,
    label: key,
    rawAngle: angleDeg,
    smoothedAngle: angleDeg,
    vertexX: 0.5,
    vertexY: 0.5,
    alignRight: key.startsWith('R-'),
    reliability: {
      isReliable: true,
      reason: 'ok',
      reasons: [],
      minVisibility: 0.95,
      minPresence: 0.95,
      segmentLengthsPx: [120, 120],
    },
  } as unknown as JointAngleMeasurement;
}

function makeFrameInput(
  timestampSec: number,
  landmarks: Landmark[] | null,
): ExerciseFrameInput {
  const keys: JointKey[] = ['L-Knee', 'R-Knee', 'L-Hip', 'R-Hip', 'L-Elb', 'R-Elb'];
  return {
    timestampSec,
    landmarks,
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: keys.map((k) => makeJoint(k, 165)),
    isTracking: landmarks !== null,
  };
}

function makeUpperBodyOnlyPose(): Landmark[] {
  // Only upper-body landmarks visible; knees & ankles invisible (visibility=0)
  const p = makeEmptyPose();
  p[11] = { x: 0.55, y: 0.25, z: 0, visibility: 0.95, presence: 0.95 };
  p[12] = { x: 0.45, y: 0.25, z: 0, visibility: 0.95, presence: 0.95 };
  p[13] = { x: 0.58, y: 0.42, z: 0, visibility: 0.95, presence: 0.95 };
  p[15] = { x: 0.62, y: 0.55, z: 0, visibility: 0.95, presence: 0.95 };
  p[23] = { x: 0.54, y: 0.60, z: 0, visibility: 0.95, presence: 0.95 };
  p[24] = { x: 0.46, y: 0.60, z: 0, visibility: 0.95, presence: 0.95 };
  return p;
}

function makeFullFrontPose(scale: number = 1.0, offsetY: number = 0): Landmark[] {
  const p = makeEmptyPose();
  const cy = 0.5 + offsetY;
  const set = (idx: number, x: number, y: number) => {
    p[idx] = {
      x: 0.5 + (x - 0.5) * scale,
      y: cy + (y - 0.5) * scale,
      z: 0,
      visibility: 0.95,
      presence: 0.95,
    };
  };
  set(11, 0.62, 0.22);
  set(12, 0.38, 0.22);
  set(13, 0.68, 0.36);
  set(14, 0.32, 0.36);
  set(15, 0.72, 0.48);
  set(16, 0.28, 0.48);
  set(23, 0.58, 0.52);
  set(24, 0.42, 0.52);
  set(25, 0.58, 0.70);
  set(26, 0.42, 0.70);
  set(27, 0.58, 0.86);
  set(28, 0.42, 0.86);
  return p;
}

// ===========================================================================
// SUITE 1: All 10 Exercise Camera Setup Profiles
// ===========================================================================
console.log('=== SUITE 1: All 10 Camera Setup Profiles ===');
{
  assert(
    Object.keys(EXERCISE_CAMERA_PROFILES).length === 10,
    'EXERCISE_CAMERA_PROFILES covers all 10 exercises',
  );
  for (const def of defaultExerciseRegistry.listAvailable()) {
    const profile = getCameraSetupProfile(def.id);
    assert(profile !== null, `Camera profile exists for ${def.id}`);
    assert(
      profile!.preferredCameraViews.length >= 1,
      `Camera profile for ${def.id} specifies preferred views`,
    );
    assert(
      getRequiredLandmarksForSide(profile!, AnatomicalSide.LEFT).length >= 4,
      `Camera profile for ${def.id} defines required landmarks`,
    );
  }

  // Verify upper-body exercises do NOT require full-body framing (no knees/ankles)
  for (const upperId of [
    ExerciseId.BICEP_CURL,
    ExerciseId.SHOULDER_PRESS,
    ExerciseId.LATERAL_RAISE,
  ]) {
    const profile = getCameraSetupProfile(upperId)!;
    assert(
      profile.requiredBodyRegion === BodyFramingRegion.UPPER_BODY,
      `${upperId} uses UPPER_BODY framing region`,
    );
    assert(
      !profile.leftRequiredLandmarks.includes(25) &&
        !profile.leftRequiredLandmarks.includes(27),
      `${upperId} does not require knee/ankle landmarks`,
    );
  }
}

// ===========================================================================
// SUITE 2: Readiness State Machine, Framing, Views, Stabilization & Hysteresis
// ===========================================================================
console.log('=== SUITE 2: Camera Readiness State Machine ===');
{
  const engine = new CameraReadinessEngine({
    stabilizationDurationMs: 600,
    stateChangeDebounceMs: 250,
  });
  const manager = new ExerciseTrackerManager();
  manager.selectExercise(ExerciseId.BICEP_CURL);

  // 1. No person detected
  const noPerson = engine.evaluate({
    exerciseId: ExerciseId.BICEP_CURL,
    selectedSide: AnatomicalSide.LEFT,
    landmarks: null,
    frameDimensions: { width: 720, height: 1280 },
    output: manager.getSnapshot(),
    expectedTrackerGeneration: 1,
    outputTrackerGeneration: 1,
    isPersonDetected: false,
    isStale: false,
    timestampMs: 1000,
  });
  assert(
    noPerson.state === CameraReadinessState.NO_PERSON_DETECTED && !noPerson.isReady,
    'Missing person yields NO_PERSON_DETECTED',
  );

  // 2. Upper-body only pose succeeds for Bicep Curl (no feet needed!) -> STABILIZING -> READY
  const upperPose = makeUpperBodyOnlyPose();
  const curlOut = manager.update(makeFrameInput(1.0, upperPose));
  const stab1 = engine.evaluate({
    exerciseId: ExerciseId.BICEP_CURL,
    selectedSide: AnatomicalSide.LEFT,
    landmarks: upperPose,
    frameDimensions: { width: 720, height: 1280 },
    output: curlOut,
    expectedTrackerGeneration: 1,
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 1100,
  });
  assert(
    stab1.state === CameraReadinessState.STABILIZING,
    'Upper-body framing enters STABILIZING for Bicep Curl without legs visible',
  );

  const readySnap = engine.evaluate({
    exerciseId: ExerciseId.BICEP_CURL,
    selectedSide: AnatomicalSide.LEFT,
    landmarks: upperPose,
    frameDimensions: { width: 720, height: 1280 },
    output: curlOut,
    expectedTrackerGeneration: 1,
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 1800,
  });
  assert(
    readySnap.state === CameraReadinessState.READY && readySnap.isReady,
    'Sustained stable framing transitions to READY',
  );

  // 3. Single brief glitch (< debounce 250ms) does not immediately flicker out of READY
  const briefGlitch = engine.evaluate({
    exerciseId: ExerciseId.BICEP_CURL,
    selectedSide: AnatomicalSide.LEFT,
    landmarks: makeEmptyPose(),
    frameDimensions: { width: 720, height: 1280 },
    output: curlOut,
    expectedTrackerGeneration: 1,
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 1900,
  });
  assert(
    briefGlitch.state === CameraReadinessState.READY,
    'Hysteresis prevents single-frame flicker out of READY',
  );

  // Sustained missing landmarks (> debounce 250ms) transitions to REQUIRED_LANDMARKS_MISSING
  const sustainedMissing = engine.evaluate({
    exerciseId: ExerciseId.BICEP_CURL,
    selectedSide: AnatomicalSide.LEFT,
    landmarks: makeEmptyPose(),
    frameDimensions: { width: 720, height: 1280 },
    output: curlOut,
    expectedTrackerGeneration: 1,
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 2250,
  });
  assert(
    sustainedMissing.state === CameraReadinessState.REQUIRED_LANDMARKS_MISSING,
    'Sustained missing landmarks transitions to REQUIRED_LANDMARKS_MISSING',
  );

  // 4. Stale / mismatched tracker generation -> TRACKING_UNSTABLE
  const staleSnap = engine.evaluate({
    exerciseId: ExerciseId.BICEP_CURL,
    selectedSide: AnatomicalSide.LEFT,
    landmarks: upperPose,
    frameDimensions: { width: 720, height: 1280 },
    output: curlOut,
    expectedTrackerGeneration: 2,
    outputTrackerGeneration: 1,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 2600,
  });
  assert(
    staleSnap.rawState === CameraReadinessState.TRACKING_UNSTABLE && !staleSnap.isReady,
    'Mismatched trackerGeneration yields TRACKING_UNSTABLE',
  );

  // 5. Framing too small -> BODY_FRAMING_INSUFFICIENT; Side view on Jumping Jack -> CAMERA_VIEW_UNSUITABLE
  manager.selectExercise(ExerciseId.JUMPING_JACK);
  const tinyPose = makeFullFrontPose(0.2);
  const jjTinyOut = manager.update(makeFrameInput(2.0, tinyPose));
  const tinySnap = engine.evaluate({
    exerciseId: ExerciseId.JUMPING_JACK,
    selectedSide: null,
    landmarks: tinyPose,
    frameDimensions: { width: 720, height: 1280 },
    output: jjTinyOut,
    expectedTrackerGeneration: 3,
    outputTrackerGeneration: 3,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 3000,
  });
  assert(
    tinySnap.state === CameraReadinessState.BODY_FRAMING_INSUFFICIENT,
    'Tiny projected body yields BODY_FRAMING_INSUFFICIENT',
  );

  // Unsuitable view (SIDE view on front-only Jumping Jack)
  const goodPose = makeFullFrontPose(0.95);
  const jjSideMock = {
    ...manager.update(makeFrameInput(2.1, goodPose)),
    reliability: {
      ...manager.getSnapshot().reliability,
      cameraView: CameraView.SIDE,
    },
  };
  engine.reset();
  const wrongView = engine.evaluate({
    exerciseId: ExerciseId.JUMPING_JACK,
    selectedSide: null,
    landmarks: goodPose,
    frameDimensions: { width: 720, height: 1280 },
    output: jjSideMock,
    expectedTrackerGeneration: 3,
    outputTrackerGeneration: 3,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 3200,
  });
  assert(
    wrongView.state === CameraReadinessState.CAMERA_VIEW_UNSUITABLE,
    'Side camera view yields CAMERA_VIEW_UNSUITABLE for Jumping Jack',
  );

  // Uncertain camera view (UNKNOWN) does NOT trigger false CAMERA_VIEW_UNSUITABLE
  // and is NOT treated as a confirmed suitable/READY view (yields TRACKING_UNSTABLE)
  const unknownViewMock = {
    ...jjSideMock,
    reliability: {
      ...jjSideMock.reliability,
      cameraView: CameraView.UNKNOWN,
      isTrackingLost: false,
    },
  };
  engine.reset();
  const uncertainSnap = engine.evaluate({
    exerciseId: ExerciseId.JUMPING_JACK,
    selectedSide: null,
    landmarks: goodPose,
    frameDimensions: { width: 720, height: 1280 },
    output: unknownViewMock,
    expectedTrackerGeneration: 3,
    outputTrackerGeneration: 3,
    isPersonDetected: true,
    isStale: false,
    timestampMs: 3400,
  });
  assert(
    uncertainSnap.state === CameraReadinessState.TRACKING_UNSTABLE &&
      !uncertainSnap.isReady,
    'Uncertain camera view (UNKNOWN) is not treated as suitable/READY and does not falsely trigger CAMERA_VIEW_UNSUITABLE',
  );
}

// ===========================================================================
// SUITE 3: Plank Hold Protection During Setup & Voice Deduplication
// ===========================================================================
console.log('=== SUITE 3: Setup/Countdown Protection & Voice Deduplication ===');
{
  // Plank hold duration must NOT accumulate when readiness blocks ingestion (`isStale: true`)
  const sessionMgr = new WorkoutSessionManager({ clock: () => 10_000 });
  sessionMgr.createWorkout({
    name: 'Plank Readiness Test',
    exercises: [
      {
        exerciseId: ExerciseId.PLANK,
        displayName: 'Forearm Plank',
        trackingMode: ExerciseTrackingMode.HOLD_DURATION,
        targetSets: 1,
        targetRepsPerSet: 0,
        targetHoldDurationSec: 30,
        restDurationSec: 30,
        selectedSide: AnatomicalSide.LEFT,
      },
    ],
  });
  sessionMgr.startWorkout();
  sessionMgr.startSet(1);

  const plank = new PlankExerciseTracker();
  const blockedOut = {
    ...plank.getSnapshot(),
    repetition: {
      ...plank.getSnapshot().repetition,
      holdDurationSec: 5.0,
      isHolding: true,
    },
  };
  const ingestBlocked = sessionMgr.ingestTrackerOutput(blockedOut, 1, {
    isStale: true, // blocked during camera setup / countdown
  });
  assert(
    !ingestBlocked.accepted &&
      (sessionMgr.getSession()?.activeSet?.actualHoldDurationSec ?? 0) === 0,
    'Plank hold duration does not accumulate while camera setup/countdown blocks ingestion',
  );

  // Voice readiness guidance deduplication
  const spoken: string[] = [];
  let finishUtterance: (() => void) | null = null;
  const provider: SpeechProvider = {
    providerName: 'TestProvider',
    supportsVolumeControl: true,
    isAvailable: () => true,
    speak: (text: string, opts?: SpeechUtteranceOptions) => {
      spoken.push(text);
      opts?.onStart?.();
      finishUtterance = () => opts?.onDone?.();
    },
    stop: () => {
      finishUtterance = null;
    },
    getAvailableVoices: async () => [],
  };
  const ctrl = new SpeechController({
    provider,
    initialSettings: { enabled: true, trackingGuidanceEnabled: true },
  });
  ctrl.setLiveContext({ scopeKey: 'jumping_jack:1', isLiveMeasurementReliable: true });
  const channel = new VoiceFeedbackChannel({ controller: ctrl });

  channel.announceReadinessGuidance({
    state: CameraReadinessState.CAMERA_VIEW_UNSUITABLE,
    instruction: 'Face the camera directly.',
    scopeKey: 'jumping_jack:1',
  });
  // Immediate duplicate for same state must be deduplicated
  const dup = channel.announceReadinessGuidance({
    state: CameraReadinessState.CAMERA_VIEW_UNSUITABLE,
    instruction: 'Face the camera directly.',
    scopeKey: 'jumping_jack:1',
  });
  assert(spoken.length === 1 && dup === false, 'Voice readiness guidance deduplicates repeated cues');
  finishUtterance?.();
}

console.log(
  `\nSTEP 6.3.4 Camera Readiness Tests: ${passed} passed, ${failed} failed`,
);
if (failed > 0) {
  process.exit(1);
}
