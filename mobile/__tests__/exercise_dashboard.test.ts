/**
 * Automated Tests for STEP 6.1.4 — Exercise Selection and Dynamic Exercise Dashboard.
 *
 * Tests extracted presentation logic, registry-driven selector options,
 * discriminated dashboard routing, same-exercise arm/side configuration,
 * stale/missing measurement masking, reliability messaging, rapid multi-exercise
 * switching, and squat telemetry isolation.
 */

import {
  AnatomicalSide,
  CommonMovementStage,
  ExerciseId,
  ExerciseMeasurementKey,
  ExerciseResetPolicy,
  type ExerciseDefinition,
} from '../src/types/exercise.ts';
import {
  ExerciseTrackerManager,
  createDefaultExerciseRegistry,
  defaultExerciseRegistry,
  isBicepCurlExerciseOutput,
  isPushUpExerciseOutput,
  isSquatExerciseOutput,
} from '../src/exercises/index.ts';
import {
  buildExerciseDashboardViewModel,
  buildExerciseSelectorOptions,
  formatAngleDegrees,
  getPushUpEligibilityPresentation,
  prepareTelemetryForExerciseSwitch,
} from '../src/utils/exerciseDashboardPresentation.ts';
import { PushUpEligibilityStatus } from '../src/utils/pushUpPosition.ts';
import { TorsoObservationRecorder } from '../src/utils/torsoValidation.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';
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
  type JointAngleMeasurement,
  type JointKey,
} from '../src/utils/angles.ts';
import type { Landmark } from '../src/types/pose.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string): void {
  if (condition) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg}`);
  }
}

function makeJoint(
  key: JointKey,
  angle: number | null,
  isReliable: boolean = true
): JointAngleMeasurement {
  return {
    key,
    label: key,
    rawAngle: angle ?? 0,
    smoothedAngle: isReliable ? angle : null,
    vertexPx: [360, 640],
    vertexNormalized: [0.5, 0.5],
    reliability: {
      isReliable,
      reasons: isReliable ? [] : ['low visibility'],
      proximalDistPx: 100,
      vertexDistPx: 100,
      upperSegPx: 150,
      lowerSegPx: 150,
    },
    alignRight: key.startsWith('L-'),
  };
}

function makeSideStandingPose(): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.96, presence: 0.96 });
  }
  pose[LEFT_SHOULDER] = { x: 0.5, y: 0.3, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[RIGHT_SHOULDER] = { x: 0.51, y: 0.3, z: 0.1, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.5, y: 0.55, z: -0.1, visibility: 0.96, presence: 0.96 };
  pose[RIGHT_HIP] = { x: 0.51, y: 0.55, z: 0.1, visibility: 0.95, presence: 0.95 };
  return pose;
}

function makeSidePushUpPose(side: AnatomicalSide = AnatomicalSide.LEFT): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 });
  }
  const sel =
    side === AnatomicalSide.LEFT
      ? { sh: LEFT_SHOULDER, el: LEFT_ELBOW, wr: LEFT_WRIST, hip: LEFT_HIP, kn: LEFT_KNEE, ank: LEFT_ANKLE }
      : { sh: RIGHT_SHOULDER, el: RIGHT_ELBOW, wr: RIGHT_WRIST, hip: RIGHT_HIP, kn: RIGHT_KNEE, ank: RIGHT_ANKLE };
  const opp =
    side === AnatomicalSide.LEFT
      ? { sh: RIGHT_SHOULDER, el: RIGHT_ELBOW, wr: RIGHT_WRIST, hip: RIGHT_HIP, kn: RIGHT_KNEE, ank: RIGHT_ANKLE }
      : { sh: LEFT_SHOULDER, el: LEFT_ELBOW, wr: LEFT_WRIST, hip: LEFT_HIP, kn: LEFT_KNEE, ank: LEFT_ANKLE };

  pose[sel.sh] = { x: 195 / 720, y: 650 / 1280, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[sel.el] = { x: 205 / 720, y: 745 / 1280, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[sel.wr] = { x: 180 / 720, y: 838 / 1280, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[sel.hip] = { x: 390 / 720, y: 732 / 1280, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[sel.kn] = { x: 495 / 720, y: 776 / 1280, z: -0.15, visibility: 0.97, presence: 0.97 };
  pose[sel.ank] = { x: 600 / 720, y: 820 / 1280, z: -0.15, visibility: 0.97, presence: 0.97 };

  pose[opp.sh] = { x: 212 / 720, y: 642 / 1280, z: 0.18, visibility: 0.9, presence: 0.9 };
  pose[opp.hip] = { x: 430 / 720, y: 724 / 1280, z: 0.18, visibility: 0.9, presence: 0.9 };
  return pose;
}

// ===========================================================================
// SUITE 1: Registry-Driven Exercise Selector Options
// ===========================================================================
console.log('=== SUITE 1: Exercise Selector Availability Logic ===');
{
  const opts = buildExerciseSelectorOptions(
    defaultExerciseRegistry.listAll(),
    ExerciseId.SQUAT
  );
  assert(opts.length === 10, 'Selector exposes all 10 registered exercises');
  assert(opts.every((o) => !o.disabled && o.isImplemented), 'All 10 implemented exercises are enabled');
  assert(
    opts.find((o) => o.id === ExerciseId.SQUAT)?.isActive === true &&
      opts.find((o) => o.id === ExerciseId.BICEP_CURL)?.isActive === false &&
      opts.find((o) => o.id === ExerciseId.PUSH_UP)?.isActive === false,
    'Only active exercise (Squat by default) is marked active'
  );

  // Isolated registry with an unimplemented placeholder verifies disabled state
  const regWithPlaceholder = createDefaultExerciseRegistry();
  const futureDef: ExerciseDefinition = {
    id: 'lunge_placeholder',
    displayName: 'Lunge',
    requiredLandmarks: [23, 25, 27],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_KNEE_ANGLE],
    supportedCameraViews: [CameraView.SIDE],
    isImplemented: false,
    createTracker: null,
    resetBehavior: {
      onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
    },
    stages: [],
  };
  regWithPlaceholder.register(futureDef);
  const optsWithPlaceholder = buildExerciseSelectorOptions(
    regWithPlaceholder.listAll(),
    ExerciseId.BICEP_CURL
  );
  const lungeOpt = optsWithPlaceholder.find((o) => o.id === 'lunge_placeholder')!;
  assert(lungeOpt.disabled && !lungeOpt.isImplemented, 'Unavailable placeholder exercise is disabled in selector');
  assert(lungeOpt.accessibilityLabel.includes('unavailable'), 'Disabled exercise carries accessible unavailable label');
}

// ===========================================================================
// SUITE 2: Discriminated Dashboard Routing & Same-Exercise Side Configuration
// ===========================================================================
console.log('\n=== SUITE 2: Dashboard Routing, Side Config & Idempotent Re-Selection ===');
{
  const manager = new ExerciseTrackerManager();
  assert(manager.getActiveSide() === null, 'Squat has null single-arm/side configuration');
  assert(!manager.setActiveSide(AnatomicalSide.RIGHT), 'setActiveSide on Squat is safe no-op');

  // Squat dashboard routing
  const squatVm = buildExerciseDashboardViewModel(manager.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
    activeDefinition: manager.getActiveDefinition(),
  });
  assert(squatVm.kind === 'squat', 'Squat output routes to squat dashboard view-model');

  // Switch to Bicep Curl and complete 1 LEFT arm rep
  manager.selectExercise(ExerciseId.BICEP_CURL);
  assert(manager.getActiveSide() === AnatomicalSide.LEFT, 'Bicep Curl defaults to LEFT arm');

  let t = 0;
  const sidePose = makeSideStandingPose();
  const curlAngles = [
    ...Array(6).fill(168),
    148, 125, 100, 75, 50, 46,
    ...Array(6).fill(46),
    64, 88, 114, 140, 162,
    ...Array(6).fill(168),
  ];
  for (const deg of curlAngles) {
    manager.update({
      landmarks: sidePose,
      frameDimensions: { width: 720, height: 1280 },
      jointAngles: [makeJoint('L-Elb', deg), makeJoint('R-Elb', 165)],
      timestampSec: t,
      isTracking: true,
    });
    t += 1 / 30;
  }
  assert(manager.getSnapshot().repetition.reps === 1, 'Completed 1 LEFT-arm bicep curl rep');

  // Re-selecting unchanged Bicep Curl preserves reps & active tracker
  const curlTrackerBefore = manager.getActiveTracker();
  manager.selectExercise(ExerciseId.BICEP_CURL);
  assert(
    manager.getActiveTracker() === curlTrackerBefore &&
      manager.getSnapshot().repetition.reps === 1,
    'Re-selecting unchanged Bicep Curl preserves tracker and reps=1'
  );

  // Start rep 2 mid-curl, then change arm via same-exercise selectExercise options (must NOT be silently ignored!)
  for (const deg of [145, 130, 115, 100]) {
    manager.update({
      landmarks: sidePose,
      frameDimensions: { width: 720, height: 1280 },
      jointAngles: [makeJoint('L-Elb', deg), makeJoint('R-Elb', 165)],
      timestampSec: t,
      isTracking: true,
    });
    t += 1 / 30;
  }
  assert(manager.getSnapshot().repetition.isInProgress, 'Rep 2 curling before arm switch');
  manager.selectExercise(ExerciseId.BICEP_CURL, {
    trackerOptions: { selectedArm: AnatomicalSide.RIGHT },
  });
  assert(
    manager.getActiveSide() === AnatomicalSide.RIGHT &&
      manager.getSnapshot().repetition.reps === 1 &&
      !manager.getSnapshot().repetition.isInProgress,
    'Same-exercise arm change via selectExercise switches to RIGHT, aborts rep 2, preserves reps=1'
  );

  // Also test typed setActiveSide directly
  assert(manager.setActiveSide(AnatomicalSide.LEFT), 'setActiveSide switches Bicep Curl back to LEFT');
  assert(!manager.setActiveSide(AnatomicalSide.LEFT), 'setActiveSide with same side returns false');

  const curlVm = buildExerciseDashboardViewModel(manager.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
    activeDefinition: manager.getActiveDefinition(),
  });
  assert(
    curlVm.kind === 'bicep_curl' &&
      curlVm.trackingModeLabel === 'Single-Arm' &&
      !('torsoResult' in curlVm),
    'Bicep Curl view-model displays Single-Arm mode and omits squat torso measurements'
  );

  // Switch to Push-Up and verify same-exercise side change + eligibility labels
  manager.selectExercise(ExerciseId.PUSH_UP);
  assert(manager.getActiveSide() === AnatomicalSide.LEFT, 'Push-Up defaults to LEFT side');
  manager.selectExercise(ExerciseId.PUSH_UP, {
    trackerOptions: { selectedSide: AnatomicalSide.RIGHT },
  });
  assert(manager.getActiveSide() === AnatomicalSide.RIGHT, 'Same-exercise Push-Up side change switches to RIGHT');

  const pushPose = makeSidePushUpPose(AnatomicalSide.RIGHT);
  for (let i = 0; i < 4; i++) {
    manager.update({
      landmarks: pushPose,
      frameDimensions: { width: 720, height: 1280 },
      jointAngles: [
        makeJoint('R-Elb', 166),
        makeJoint('R-Hip', 174),
        makeJoint('R-Knee', 176),
      ],
      timestampSec: t,
      isTracking: true,
    });
    t += 1 / 30;
  }
  const pushVm = buildExerciseDashboardViewModel(manager.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
    activeDefinition: manager.getActiveDefinition(),
  });
  assert(
    pushVm.kind === 'push_up' &&
      pushVm.selectedSide === AnatomicalSide.RIGHT &&
      pushVm.eligibilityBadge.label === 'Tracking available' &&
      pushVm.activeElbowText === '166°' &&
      pushVm.hipAngleText === '174°' &&
      pushVm.kneeAngleText === '176°',
    'Push-Up view-model renders selected RIGHT side, beginner-friendly eligibility, and joint angles'
  );
}

// ===========================================================================
// SUITE 3: Missing/Stale Measurements, Tracking Loss, Messaging & Unsupported
// ===========================================================================
console.log('\n=== SUITE 3: Stale Masking, Reliability Messaging & Unsupported State ===');
{
  assert(formatAngleDegrees(null) === '--', 'Null angle formats as neutral placeholder');
  assert(formatAngleDegrees(Number.NaN) === '--', 'NaN angle formats as neutral placeholder');
  assert(formatAngleDegrees(90, false) === '--', 'Unreliable angle formats as neutral placeholder');
  assert(formatAngleDegrees(89.6, true) === '90°', 'Reliable angle rounds cleanly to integer degrees');

  assert(getPushUpEligibilityPresentation(PushUpEligibilityStatus.ELIGIBLE).label === 'Tracking available', 'ELIGIBLE maps to Tracking available');
  assert(getPushUpEligibilityPresentation(PushUpEligibilityStatus.NOT_ELIGIBLE).label === 'Position not recognized', 'NOT_ELIGIBLE maps to Position not recognized');
  assert(getPushUpEligibilityPresentation(PushUpEligibilityStatus.CANNOT_ASSESS).label === 'Cannot assess position', 'CANNOT_ASSESS maps to Cannot assess position');

  const manager = new ExerciseTrackerManager({ initialExerciseId: ExerciseId.BICEP_CURL });
  manager.update({
    landmarks: makeSideStandingPose(),
    frameDimensions: { width: 720, height: 1280 },
    jointAngles: [makeJoint('L-Elb', 165)],
    timestampSec: 0.1,
    isTracking: true,
  });

  // Stale flag masks angles and stage so stale data is never shown as current
  const staleVm = buildExerciseDashboardViewModel(manager.getSnapshot(), {
    isPersonDetected: true,
    isStale: true,
  });
  assert(
    staleVm.kind === 'bicep_curl' &&
      staleVm.activeElbowText === '--' &&
      staleVm.stage === CommonMovementStage.UNKNOWN &&
      staleVm.trackingStatus.label === 'Tracking paused',
    'Stale feed masks live elbow angle and stage to neutral placeholders'
  );

  // No person detected
  const noPersonVm = buildExerciseDashboardViewModel(manager.getSnapshot(), {
    isPersonDetected: false,
    isStale: false,
  });
  assert(
    noPersonVm.trackingStatus.label === 'No person detected',
    'Missing person displays No person detected'
  );

  // Selected arm not visible
  const lostOut = manager.handleTrackingLoss(0.2);
  const lostVm = buildExerciseDashboardViewModel(lostOut, {
    isPersonDetected: true,
    isStale: false,
  });
  assert(
    lostVm.trackingStatus.label === 'Selected arm not visible',
    'Bicep curl tracking loss displays Selected arm not visible'
  );

  // Unsupported / unregistered exercise
  manager.selectExercise('unknown_exercise');
  const unsupVm = buildExerciseDashboardViewModel(manager.getSnapshot(), {
    isPersonDetected: true,
    isStale: false,
  });
  assert(
    unsupVm.kind === 'unsupported' &&
      unsupVm.reps === 0 &&
      unsupVm.trackingStatus.label === 'Exercise unavailable',
    'Unregistered exercise renders unsupported dashboard view-model safely'
  );
}

// ===========================================================================
// SUITE 4: Rapid Multi-Exercise Switching & Squat Telemetry Isolation
// ===========================================================================
console.log('\n=== SUITE 4: Rapid Switching & Squat Telemetry Isolation ===');
{
  const manager = new ExerciseTrackerManager({ initialExerciseId: ExerciseId.SQUAT });
  const recorder = new TorsoObservationRecorder();
  recorder.startRecording('squat_trial', 'SIDE');

  // Record 2 squat frames
  for (let i = 0; i < 2; i++) {
    const out = manager.update({
      landmarks: makeSideStandingPose(),
      frameDimensions: { width: 720, height: 1280 },
      jointAngles: [
        makeJoint('L-Knee', 175),
        makeJoint('R-Knee', 175),
        makeJoint('L-Hip', 172),
        makeJoint('R-Hip', 172),
      ],
      timestampSec: i * 0.05,
      isTracking: true,
    });
    if (isSquatExerciseOutput(out)) {
      recorder.recordFrame(out.measurements.stageResult.stage, out.measurements.torsoResult, 'front');
    }
  }
  assert(recorder.isRecording() && recorder.getObservationCount() === 2, 'Recorded 2 squat telemetry observations');

  // Switching Squat -> Bicep Curl during active recording stops recording and preserves the 2 squat frames
  const switchOutcome = prepareTelemetryForExerciseSwitch(
    recorder,
    true,
    ExerciseId.SQUAT,
    ExerciseId.BICEP_CURL
  );
  assert(
    switchOutcome.didStopRecording &&
      !switchOutcome.isRecording &&
      !recorder.isRecording() &&
      switchOutcome.recordedFrameCount === 2,
    'Switching away from Squat finalizes active telemetry recording and preserves 2 recorded frames'
  );

  // Rapid switching: Squat -> Bicep Curl -> Push-Up -> Squat produces clean isolated snapshots
  manager.selectExercise(ExerciseId.BICEP_CURL);
  assert(isBicepCurlExerciseOutput(manager.getSnapshot()) && manager.getSnapshot().repetition.reps === 0, 'Rapid switch to Bicep Curl yields fresh output');
  manager.selectExercise(ExerciseId.PUSH_UP);
  assert(isPushUpExerciseOutput(manager.getSnapshot()) && manager.getSnapshot().repetition.reps === 0, 'Rapid switch to Push-Up yields fresh output');
  manager.selectExercise(ExerciseId.SQUAT);
  assert(isSquatExerciseOutput(manager.getSnapshot()) && manager.getSnapshot().repetition.reps === 0, 'Rapid switch back to Squat yields fresh output');

  // Recorded squat CSV/JSON remains intact and uncontaminated after switching
  assert(
    recorder.getObservationCount() === 2 &&
      recorder.exportAsCSV().split('\n').length === 3,
    'Recorded squat telemetry remains intact and exportable without non-squat contamination'
  );
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
