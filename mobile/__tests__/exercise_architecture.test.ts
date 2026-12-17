/**
 * Automated Tests for STEP 6.1.1 — Modular Multi-Exercise Tracking Architecture.
 *
 * Covers:
 * 1. Exercise registry behavior & validation
 * 2. Exercise selection & unsupported/placeholder handling
 * 3. Exercise switching & strict state isolation
 * 4. Tracking loss & reset behavior
 * 5. Future feedback evaluator compatibility (observational only)
 * 6. Full Python/TypeScript squat & torso parity through the modular pipeline
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  CommonMovementStage,
  ExerciseId,
  ExerciseMeasurementKey,
  ExerciseResetPolicy,
  ExerciseSelectionReason,
  FeedbackAvailabilityStatus,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
  TrackingReliabilityLevel,
} from '../src/types/exercise.ts';
import type {
  ExerciseDefinition,
  ExerciseFeedbackEvaluator,
  ExerciseFrameInput,
  ExerciseFrameOutput,
  ExerciseTracker,
} from '../src/types/exercise.ts';
import {
  BICEP_CURL_EXERCISE_DEFINITION,
  ExerciseRegistry,
  ExerciseTrackerManager,
  PUSH_UP_EXERCISE_DEFINITION,
  SQUAT_EXERCISE_DEFINITION,
  SquatExerciseTracker,
  createDefaultExerciseRegistry,
  defaultExerciseRegistry,
  isSquatExerciseOutput,
} from '../src/exercises/index.ts';
import type { SquatExerciseMeasurements } from '../src/exercises/index.ts';
import type { JointAngleMeasurement, JointKey } from '../src/utils/angles.ts';
import {
  LEFT_HIP,
  LEFT_SHOULDER,
  RIGHT_HIP,
  RIGHT_SHOULDER,
} from '../src/utils/angles.ts';
import { SquatStage } from '../src/utils/squatStage.ts';
import { CameraView } from '../src/utils/torsoInclination.ts';
import type { Landmark } from '../src/types/pose.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

function assertClose(
  actual: number | null,
  expected: number | null,
  tolerance: number,
  msg: string
): void {
  if (actual === null && expected === null) {
    passed++;
    return;
  }
  if (actual === null || expected === null) {
    failed++;
    console.error(
      `  ✗ FAIL [${msg}]: Null mismatch (got ${actual}, expected ${expected})`
    );
    return;
  }
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    passed++;
  } else {
    failed++;
    console.error(
      `  ✗ FAIL [${msg}]: got ${actual}, expected ${expected}, diff ${diff}`
    );
  }
}

function makeJoint(
  key: JointKey,
  angle: number | null
): JointAngleMeasurement | null {
  if (angle === null) return null;
  return {
    key,
    label: key,
    rawAngle: angle,
    smoothedAngle: angle,
    vertexPx: [360, 640],
    vertexNormalized: [0.5, 0.5],
    reliability: {
      isReliable: true,
      reasons: [],
      proximalDistPx: 120,
      vertexDistPx: 120,
      upperSegPx: 180,
      lowerSegPx: 180,
    },
    alignRight: true,
  };
}

function makeSideTorsoPose(leanDeg: number = 0): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 });
  }
  const rad = (leanDeg * Math.PI) / 180;
  const hipX = 0.5;
  const hipY = 0.6;
  const torsoLenPx = 300;
  const frameW = 720;
  const frameH = 1280;
  const shX = hipX + (torsoLenPx * Math.sin(rad)) / frameW;
  const shY = hipY - (torsoLenPx * Math.cos(rad)) / frameH;

  pose[LEFT_HIP] = { x: hipX, y: hipY, z: 0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: hipX + 0.01, y: hipY, z: 0.05, visibility: 0.95, presence: 0.95 };
  pose[LEFT_SHOULDER] = { x: shX, y: shY, z: 0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: shX + 0.01, y: shY, z: 0.05, visibility: 0.95, presence: 0.95 };
  return pose;
}

function makeFrontTorsoPose(): Landmark[] {
  const pose: Landmark[] = [];
  for (let i = 0; i < 33; i++) {
    pose.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 });
  }
  // Wide horizontal separation => ratio >= 0.65 => FRONT view
  pose[LEFT_SHOULDER] = { x: 0.68, y: 0.35, z: 0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_SHOULDER] = { x: 0.32, y: 0.35, z: 0, visibility: 0.95, presence: 0.95 };
  pose[LEFT_HIP] = { x: 0.58, y: 0.55, z: 0, visibility: 0.95, presence: 0.95 };
  pose[RIGHT_HIP] = { x: 0.42, y: 0.55, z: 0, visibility: 0.95, presence: 0.95 };
  return pose;
}

function makeSquatFrame(
  knee: number | null,
  hip: number | null,
  timestampSec: number,
  landmarks: Landmark[] | null = makeSideTorsoPose(0)
): ExerciseFrameInput {
  const jointAngles: JointAngleMeasurement[] = [];
  for (const [k, v] of [
    ['L-Knee', knee],
    ['R-Knee', knee],
    ['L-Hip', hip],
    ['R-Hip', hip],
  ] as [JointKey, number | null][]) {
    const m = makeJoint(k, v);
    if (m) jointAngles.push(m);
  }
  return {
    landmarks,
    frameDimensions: landmarks ? { width: 720, height: 1280 } : null,
    jointAngles,
    timestampSec,
    isTracking: landmarks !== null,
  };
}

function runSquatRep(
  manager: ExerciseTrackerManager,
  startTime: number,
  bottomLeanDeg: number = 30
): number {
  let t = startTime;
  const dt = 0.05;
  const pose = makeSideTorsoPose(0);
  const bottomPose = makeSideTorsoPose(bottomLeanDeg);

  // Standing hold (>= 0.10s debounce)
  for (let i = 0; i < 4; i++) {
    manager.update(makeSquatFrame(175, 172, t, pose));
    t += dt;
  }
  // Descending
  for (let i = 0; i < 6; i++) {
    const frac = (i + 1) / 6;
    const k = 175 - frac * 70;
    const h = 172 - frac * 62;
    manager.update(makeSquatFrame(k, h, t, makeSideTorsoPose(frac * bottomLeanDeg)));
    t += dt;
  }
  // Bottom hold
  for (let i = 0; i < 4; i++) {
    manager.update(makeSquatFrame(100, 105, t, bottomPose));
    t += dt;
  }
  // Ascending
  for (let i = 0; i < 6; i++) {
    const frac = (i + 1) / 6;
    const k = 100 + frac * 75;
    const h = 105 + frac * 67;
    manager.update(makeSquatFrame(k, h, t, makeSideTorsoPose((1 - frac) * bottomLeanDeg)));
    t += dt;
  }
  // Return to Standing
  for (let i = 0; i < 4; i++) {
    manager.update(makeSquatFrame(175, 172, t, pose));
    t += dt;
  }
  return t;
}

// ---------------------------------------------------------------------------
// Mock Second Exercise Tracker for Isolation & Multi-Exercise Switching Tests
// ---------------------------------------------------------------------------
type MockCurlStage = 'EXTENDED' | 'CURLING' | 'PEAK' | 'LOWERING';

class MockCurlTracker implements ExerciseTracker<MockCurlStage, { elbowAngle: number | null }> {
  public readonly exerciseId = 'mock_curl';
  private _lifecycleStatus: TrackerLifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
  private _reps = 0;
  private _stage: MockCurlStage | 'UNKNOWN' = 'UNKNOWN';
  private _lastOutput: ExerciseFrameOutput<MockCurlStage, { elbowAngle: number | null }>;

  constructor() {
    this._lastOutput = this.buildOutput(null, 0, false);
  }

  get lifecycleStatus(): TrackerLifecycleStatus {
    return this._lifecycleStatus;
  }

  private buildOutput(
    elbowAngle: number | null,
    timestampSec: number,
    repJustCompleted: boolean
  ): ExerciseFrameOutput<MockCurlStage, { elbowAngle: number | null }> {
    return {
      exerciseId: this.exerciseId,
      lifecycleStatus: this._lifecycleStatus,
      stage: {
        stage: this._stage,
        previousStage: null,
        stageChanged: false,
        source: elbowAngle !== null ? 'left' : 'none',
      },
      repetition: {
        reps: this._reps,
        isInProgress: this._stage === 'CURLING' || this._stage === 'PEAK' || this._stage === 'LOWERING',
        isReady: this._stage === 'EXTENDED',
        repJustCompleted,
      },
      reliability: {
        level: elbowAngle !== null ? TrackingReliabilityLevel.RELIABLE : TrackingReliabilityLevel.LOST,
        isReliableForStaging: elbowAngle !== null,
        isTrackingLost: elbowAngle === null,
        cameraView: CameraView.SIDE,
        isSupportedView: true,
        activeSide: elbowAngle !== null ? 'left' : 'none',
        reasons: elbowAngle !== null ? [] : ['tracking loss'],
      },
      measurements: { elbowAngle },
      measurementAvailability: {},
      feedback: [],
      diagnostics: {
        exerciseId: this.exerciseId,
        timestampSec,
        hasPoseLandmarks: elbowAngle !== null,
        hasValidFrameDimensions: elbowAngle !== null,
        reliableJointKeys: elbowAngle !== null ? ['L-Elb'] : [],
        unreliableJointKeys: [],
        activeSource: elbowAngle !== null ? 'left' : 'none',
        cameraView: CameraView.SIDE,
        notes: [],
      },
    };
  }

  update(input: ExerciseFrameInput) {
    const elb = input.jointAngles.find((m) => m.key === 'L-Elb' && m.reliability.isReliable);
    if (input.isTracking === false || !elb || elb.smoothedAngle === null) {
      this._stage = CommonMovementStage.UNKNOWN;
      this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;
      this._lastOutput = this.buildOutput(null, input.timestampSec, false);
      return this._lastOutput;
    }

    const angle = elb.smoothedAngle;
    this._lifecycleStatus = TrackerLifecycleStatus.ACTIVE;
    let repCompleted = false;

    if (angle >= 150) {
      if (this._stage === 'LOWERING') {
        this._reps += 1;
        repCompleted = true;
      }
      this._stage = 'EXTENDED';
    } else if (angle <= 50) {
      this._stage = 'PEAK';
    } else if (this._stage === 'EXTENDED' || this._stage === 'CURLING') {
      this._stage = 'CURLING';
    } else if (this._stage === 'PEAK' || this._stage === 'LOWERING') {
      this._stage = 'LOWERING';
    }

    this._lastOutput = this.buildOutput(angle, input.timestampSec, repCompleted);
    return this._lastOutput;
  }

  handleTrackingLoss(timestampSec: number = 0) {
    return this.update({
      landmarks: null,
      frameDimensions: null,
      jointAngles: [],
      timestampSec,
      isTracking: false,
    });
  }

  resetInProgressRep(): void {
    this._stage = CommonMovementStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.TRACKING_LOST;
    this._lastOutput = this.buildOutput(null, 0, false);
  }

  resetReps(): void {
    this._reps = 0;
    this._lastOutput = this.buildOutput(this._lastOutput.measurements.elbowAngle, 0, false);
  }

  resetSession(): void {
    this._reps = 0;
    this._stage = CommonMovementStage.UNKNOWN;
    this._lifecycleStatus = TrackerLifecycleStatus.UNINITIALIZED;
    this._lastOutput = this.buildOutput(null, 0, false);
  }

  getSnapshot() {
    return this._lastOutput;
  }
}

// ===========================================================================
// TEST SUITE 1: Exercise Registry Behavior
// ===========================================================================
console.log('=== TEST SUITE 1: Exercise Registry Behavior ===');
{
  const all = defaultExerciseRegistry.listAll();
  const available = defaultExerciseRegistry.listAvailable();

  assert(all.length === 10, 'Default registry contains 10 registered exercises');
  assert(
    available.length === 10,
    'Default registry has 10 implemented exercises (squat, bicep_curl, push_up, plank, glute_bridge, lunge, calf_raise, jumping_jack, shoulder_press, lateral_raise)'
  );
  assert(defaultExerciseRegistry.has(ExerciseId.SQUAT), 'Squat is registered');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.SQUAT), 'Squat is available/implemented');
  assert(defaultExerciseRegistry.has(ExerciseId.BICEP_CURL), 'Bicep curl is registered');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.BICEP_CURL), 'Bicep curl is available/implemented');
  assert(defaultExerciseRegistry.has(ExerciseId.PUSH_UP), 'Push-up is registered');
  assert(defaultExerciseRegistry.isAvailable(ExerciseId.PUSH_UP), 'Push-up is available/implemented');

  const squatDef = defaultExerciseRegistry.get(ExerciseId.SQUAT)!;
  assert(squatDef.displayName === 'Squat', 'Squat displayName matches');
  assert(squatDef.requiredMeasurements.includes(ExerciseMeasurementKey.LEFT_KNEE_ANGLE), 'Squat requires L-Knee');
  assert(squatDef.requiredMeasurements.includes(ExerciseMeasurementKey.RIGHT_HIP_ANGLE), 'Squat requires R-Hip');
  assert(
    squatDef.resetBehavior.onExerciseSwitch === ExerciseResetPolicy.FULL_SESSION_RESET,
    'Squat exercise switch policy resets session'
  );
  assert(
    typeof SQUAT_EXERCISE_DEFINITION.createTracker === 'function' &&
      typeof BICEP_CURL_EXERCISE_DEFINITION.createTracker === 'function' &&
      typeof PUSH_UP_EXERCISE_DEFINITION.createTracker === 'function',
    'All three production exercises provide createTracker factories'
  );

  // Custom registry tests
  const customReg = createDefaultExerciseRegistry();
  const mockCurlDef: ExerciseDefinition<MockCurlStage, { elbowAngle: number | null }> = {
    id: 'mock_curl',
    displayName: 'Mock Curl',
    requiredLandmarks: [11, 13, 15],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_ELBOW_ANGLE],
    supportedCameraViews: [CameraView.SIDE],
    isImplemented: true,
    createTracker: () => new MockCurlTracker(),
    resetBehavior: {
      onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
    },
    stages: ['EXTENDED', 'CURLING', 'PEAK', 'LOWERING'],
  };

  customReg.register(mockCurlDef);
  assert(customReg.isAvailable('mock_curl'), 'Custom exercise registered and available');

  let duplicateThrew = false;
  try {
    customReg.register(mockCurlDef);
  } catch {
    duplicateThrew = true;
  }
  assert(duplicateThrew, 'Duplicate registration without overwrite throws');

  customReg.register({ ...mockCurlDef, displayName: 'Mock Curl v2' }, { overwrite: true });
  assert(customReg.get('mock_curl')?.displayName === 'Mock Curl v2', 'Overwrite updates definition');

  let missingFactoryThrew = false;
  try {
    customReg.register({
      ...mockCurlDef,
      id: 'broken_ex',
      isImplemented: true,
      createTracker: null,
    });
  } catch {
    missingFactoryThrew = true;
  }
  assert(missingFactoryThrew, 'Implemented exercise without factory is rejected');

  assert(customReg.unregister('mock_curl'), 'Unregister removes registered exercise');
  assert(!customReg.has('mock_curl'), 'Unregistered exercise is no longer present');

  const notRegRes = customReg.tryCreateTracker('non_existent');
  assert(!notRegRes.ok && notRegRes.reason === ExerciseSelectionReason.NOT_REGISTERED, 'Unregistered tracker creation reports NOT_REGISTERED');

  // Register an isolated test-only unimplemented placeholder definition
  const testPlaceholderDef: ExerciseDefinition = {
    id: 'test_unimplemented_placeholder',
    displayName: 'Test Unimplemented Exercise',
    requiredLandmarks: [11, 12],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_ELBOW_ANGLE],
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
  customReg.register(testPlaceholderDef);

  const notImplRes = customReg.tryCreateTracker('test_unimplemented_placeholder');
  assert(!notImplRes.ok && notImplRes.reason === ExerciseSelectionReason.NOT_IMPLEMENTED, 'Placeholder tracker creation reports NOT_IMPLEMENTED');

  let createThrew = false;
  try {
    customReg.createTracker('test_unimplemented_placeholder');
  } catch {
    createThrew = true;
  }
  assert(createThrew, 'createTracker throws descriptive error for unimplemented placeholder');
}

// ===========================================================================
// TEST SUITE 2: Exercise Selection & Unsupported Handling
// ===========================================================================
console.log('\n=== TEST SUITE 2: Exercise Selection & Unsupported Handling ===');
{
  const testRegWithPlaceholder = createDefaultExerciseRegistry();
  testRegWithPlaceholder.register({
    id: 'test_unimplemented_placeholder',
    displayName: 'Test Unimplemented Exercise',
    requiredLandmarks: [11, 12],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_ELBOW_ANGLE],
    supportedCameraViews: [CameraView.SIDE],
    isImplemented: false,
    createTracker: null,
    resetBehavior: {
      onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
    },
    stages: [],
  });
  const manager = new ExerciseTrackerManager({ registry: testRegWithPlaceholder });
  assert(manager.getActiveExerciseId() === ExerciseId.SQUAT, 'Manager defaults to squat');
  const initStatus = manager.getSelectionStatus();
  assert(initStatus.isSupported && initStatus.isImplemented && initStatus.reason === null, 'Default squat selection status is valid');
  assert(
    manager.getSnapshot().lifecycleStatus === TrackerLifecycleStatus.UNINITIALIZED,
    'Fresh squat tracker starts UNINITIALIZED before first frame'
  );

  // Run 1 rep
  const tNext = runSquatRep(manager, 0.0, 28);
  assert(manager.getSnapshot().repetition.reps === 1, 'Squat rep counted through manager');

  // Idempotent re-selection preserves reps
  const reselectStatus = manager.selectExercise(ExerciseId.SQUAT);
  assert(reselectStatus.isImplemented, 'Idempotent re-selection keeps implemented status');
  assert(manager.getSnapshot().repetition.reps === 1, 'Idempotent re-selection preserves reps');

  // Force reinitialize resets session
  manager.selectExercise(ExerciseId.SQUAT, { forceReinitialize: true });
  assert(manager.getSnapshot().repetition.reps === 0, 'forceReinitialize resets squat session');

  // Select test-only unimplemented placeholder
  const placeholderSel = manager.selectExercise('test_unimplemented_placeholder');
  assert(
    placeholderSel.isSupported && !placeholderSel.isImplemented && placeholderSel.reason === ExerciseSelectionReason.NOT_IMPLEMENTED,
    'Selecting placeholder reports supported=true, implemented=false, NOT_IMPLEMENTED'
  );
  const placeholderOut = manager.update(makeSquatFrame(175, 172, tNext));
  assert(placeholderOut.lifecycleStatus === TrackerLifecycleStatus.UNSUPPORTED, 'Placeholder update yields UNSUPPORTED lifecycle');
  assert(placeholderOut.stage.stage === CommonMovementStage.UNSUPPORTED, 'Placeholder update yields UNSUPPORTED stage');
  assert(placeholderOut.repetition.reps === 0, 'Placeholder update has 0 reps');

  // Select unregistered exercise
  const unknownSel = manager.selectExercise('burpee');
  assert(
    !unknownSel.isSupported && !unknownSel.isImplemented && unknownSel.reason === ExerciseSelectionReason.NOT_REGISTERED,
    'Selecting unregistered exercise reports NOT_REGISTERED'
  );
  const unknownOut = manager.update(makeSquatFrame(175, 172, tNext + 0.1));
  assert(unknownOut.lifecycleStatus === TrackerLifecycleStatus.UNSUPPORTED, 'Unregistered exercise update yields UNSUPPORTED');
  assert(unknownOut.stage.stage === CommonMovementStage.UNSUPPORTED, 'Unregistered exercise stage is UNSUPPORTED');
}

// ===========================================================================
// TEST SUITE 3: Exercise Switching & State Isolation
// ===========================================================================
console.log('\n=== TEST SUITE 3: Exercise Switching & State Isolation ===');
{
  const reg = createDefaultExerciseRegistry();
  reg.register({
    id: 'mock_curl',
    displayName: 'Mock Curl',
    requiredLandmarks: [11, 13, 15],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_ELBOW_ANGLE],
    supportedCameraViews: [CameraView.SIDE],
    isImplemented: true,
    createTracker: () => new MockCurlTracker(),
    resetBehavior: {
      onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
    },
    stages: ['EXTENDED', 'CURLING', 'PEAK', 'LOWERING'],
  });

  const manager = new ExerciseTrackerManager({ registry: reg });
  let t = runSquatRep(manager, 0.0, 35);
  t = runSquatRep(manager, t, 38);
  assert(manager.getSnapshot().repetition.reps === 2, 'Completed 2 squat reps prior to switch');

  // Enter mid-descent on rep 3 so in-progress state is active
  for (let i = 0; i < 5; i++) {
    manager.update(makeSquatFrame(140 - i * 4, 135 - i * 4, t, makeSideTorsoPose(25)));
    t += 0.05;
  }
  assert(manager.getSnapshot().stage.stage === SquatStage.DESCENDING, 'Squat is actively DESCENDING before switch');
  assert(manager.getSnapshot().repetition.isInProgress, 'Squat has in-progress rep before switch');

  // Switch to mock_curl -> must not inherit squat reps, stage, or measurements
  const curlSel = manager.selectExercise('mock_curl');
  assert(curlSel.isImplemented, 'Switched to mock_curl');
  assert(manager.getSnapshot().exerciseId === 'mock_curl', 'Active exerciseId is mock_curl');
  assert(manager.getSnapshot().repetition.reps === 0, 'Mock curl starts with 0 reps (no state leak)');
  assert(!manager.getSnapshot().repetition.isInProgress, 'Mock curl has no in-progress state leak');

  // Execute 1 mock curl rep using exercise-specific stages
  const curlSeq = [165, 100, 40, 100, 165];
  for (const ang of curlSeq) {
    manager.update({
      landmarks: makeSideTorsoPose(0),
      frameDimensions: { width: 720, height: 1280 },
      jointAngles: [makeJoint('L-Elb', ang)!],
      timestampSec: t,
      isTracking: true,
    });
    t += 0.05;
  }
  assert(manager.getSnapshot().repetition.reps === 1, 'Mock curl independently counted 1 rep');
  assert(manager.getSnapshot().stage.stage === 'EXTENDED', 'Mock curl uses its own EXTENDED stage');

  // Switch back to squat -> must start fresh (0 reps, null bottomTorsoAngle, fresh smoother)
  manager.selectExercise(ExerciseId.SQUAT);
  const freshSquatSnap = manager.getSnapshot();
  assert(freshSquatSnap.exerciseId === ExerciseId.SQUAT, 'Switched back to squat');
  assert(freshSquatSnap.repetition.reps === 0, 'Squat reps start fresh at 0 after switching back');
  assert(!freshSquatSnap.repetition.isInProgress, 'Squat in-progress state cleared');
  assert(
    isSquatExerciseOutput(freshSquatSnap) && freshSquatSnap.measurements.bottomTorsoAngle === null,
    'Squat bottomTorsoAngle starts null'
  );

  // Verify torso EMA smoother starts un-lagged (first reading = exact rawAngle = 20 deg)
  const firstAfterSwitch = manager.update(makeSquatFrame(175, 172, t, makeSideTorsoPose(20)));
  if (isSquatExerciseOutput(firstAfterSwitch)) {
    assertClose(firstAfterSwitch.measurements.torsoResult.smoothedAngle, 20.0, 0.05, 'Fresh torso smoother initializes directly to 20° without stale lag');
  } else {
    assert(false, 'Expected squat output');
  }

  // Switch squat -> test-only unavailable placeholder -> squat clears in-progress state
  reg.register({
    id: 'test_unimplemented_placeholder',
    displayName: 'Test Unimplemented Exercise',
    requiredLandmarks: [11, 12],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_ELBOW_ANGLE],
    supportedCameraViews: [CameraView.SIDE],
    isImplemented: false,
    createTracker: null,
    resetBehavior: {
      onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
    },
    stages: [],
  });
  manager.selectExercise('test_unimplemented_placeholder');
  manager.selectExercise(ExerciseId.SQUAT);
  assert(manager.getSnapshot().repetition.reps === 0, 'Switching via placeholder isolates squat session');
}

// ===========================================================================
// TEST SUITE 4: Tracking Loss & Reset Behavior
// ===========================================================================
console.log('\n=== TEST SUITE 4: Tracking Loss & Reset Behavior ===');
{
  const testRegWithPlaceholder = createDefaultExerciseRegistry();
  testRegWithPlaceholder.register({
    id: 'test_unimplemented_placeholder',
    displayName: 'Test Unimplemented Exercise',
    requiredLandmarks: [11, 12],
    requiredMeasurements: [ExerciseMeasurementKey.LEFT_ELBOW_ANGLE],
    supportedCameraViews: [CameraView.SIDE],
    isImplemented: false,
    createTracker: null,
    resetBehavior: {
      onTrackingLoss: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onCameraSwitch: ExerciseResetPolicy.ABORT_IN_PROGRESS_PRESERVE_REPS,
      onExerciseSwitch: ExerciseResetPolicy.FULL_SESSION_RESET,
    },
    stages: [],
  });
  const manager = new ExerciseTrackerManager({ registry: testRegWithPlaceholder });
  let t = runSquatRep(manager, 0.0, 32);
  assert(manager.getSnapshot().repetition.reps === 1, '1 squat rep completed');

  // Start rep 2 (DESCENDING)
  for (let i = 0; i < 5; i++) {
    manager.update(makeSquatFrame(140 - i * 4, 135 - i * 4, t, makeSideTorsoPose(18)));
    t += 0.05;
  }
  assert(manager.getSnapshot().stage.stage === SquatStage.DESCENDING, 'Rep 2 is DESCENDING');
  assert(manager.getSnapshot().repetition.isInProgress, 'Rep 2 is in progress');

  // Frame-level tracking loss aborts in-progress rep but preserves completed rep count
  const lostOut = manager.update({
    landmarks: null,
    frameDimensions: null,
    jointAngles: [],
    timestampSec: t,
    isTracking: false,
  });
  assert(lostOut.stage.stage === SquatStage.UNKNOWN, 'Tracking loss drops stage to UNKNOWN');
  assert(lostOut.lifecycleStatus === TrackerLifecycleStatus.TRACKING_LOST, 'Lifecycle status becomes TRACKING_LOST');
  assert(lostOut.reliability.isTrackingLost, 'Reliability flags isTrackingLost=true');
  assert(!lostOut.repetition.isInProgress, 'In-progress rep aborted on tracking loss');
  assert(lostOut.repetition.reps === 1, 'Completed reps (1) preserved across tracking loss');

  // Explicit handleTrackingLoss() + resetInProgressRep() preserve completed reps
  const lostMethodOut = manager.handleTrackingLoss(t + 0.1);
  assert(lostMethodOut.repetition.reps === 1 && lostMethodOut.stage.stage === SquatStage.UNKNOWN, 'handleTrackingLoss preserves reps and sets UNKNOWN');

  // Re-establish standing -> start descending -> resetInProgressRep()
  t += 0.2;
  for (let i = 0; i < 4; i++) {
    manager.update(makeSquatFrame(175, 172, t, makeSideTorsoPose(0)));
    t += 0.05;
  }
  for (let i = 0; i < 5; i++) {
    manager.update(makeSquatFrame(140 - i * 4, 135 - i * 4, t, makeSideTorsoPose(15)));
    t += 0.05;
  }
  assert(manager.getSnapshot().repetition.isInProgress, 'Rep 2 descending before resetInProgressRep');
  manager.resetInProgressRep();
  assert(manager.getSnapshot().stage.stage === SquatStage.UNKNOWN, 'resetInProgressRep clears stage to UNKNOWN');
  assert(!manager.getSnapshot().repetition.isInProgress, 'resetInProgressRep aborts active rep');
  assert(manager.getSnapshot().repetition.reps === 1, 'resetInProgressRep preserves completed reps (1)');

  // resetReps() clears reps and bottomTorsoAngle
  manager.resetReps();
  const afterResetReps = manager.getSnapshot();
  assert(afterResetReps.repetition.reps === 0, 'resetReps resets count to 0');
  if (isSquatExerciseOutput(afterResetReps)) {
    assert(afterResetReps.measurements.bottomTorsoAngle === null, 'resetReps clears bottomTorsoAngle');
  }

  // resetSession() restores UNINITIALIZED clean state
  t = runSquatRep(manager, t + 0.1, 30);
  assert(manager.getSnapshot().repetition.reps === 1, 'Rep counted before resetSession');
  manager.resetSession();
  const afterResetSession = manager.getSnapshot();
  assert(afterResetSession.lifecycleStatus === TrackerLifecycleStatus.UNINITIALIZED, 'resetSession sets UNINITIALIZED');
  assert(afterResetSession.repetition.reps === 0, 'resetSession resets reps to 0');
  assert(afterResetSession.stage.stage === SquatStage.UNKNOWN, 'resetSession resets stage to UNKNOWN');
}

// ===========================================================================
// TEST SUITE 5: Future Feedback Evaluator Compatibility
// ===========================================================================
console.log('\n=== TEST SUITE 5: Future Feedback Compatibility ===');
{
  // Default has empty feedback array
  const plainTracker = new SquatExerciseTracker();
  const plainOut = plainTracker.update(makeSquatFrame(175, 172, 0.0, makeSideTorsoPose(5)));
  assert(Array.isArray(plainOut.feedback) && plainOut.feedback.length === 0, 'Default squat tracker emits empty feedback array');

  // Optional observational feedback evaluator
  const mockEvaluator: ExerciseFeedbackEvaluator<SquatStage, SquatExerciseMeasurements> = {
    id: 'observational-torso-demo',
    evaluate(_input, stage, measurements, reliability) {
      if (reliability.isTrackingLost) {
        return [
          {
            ruleId: 'torso_inclination_observation',
            availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
            isMeasurable: false,
            measurementReliable: false,
            cameraView: reliability.cameraView,
            observation: null,
            reasons: ['tracking loss'],
          },
        ];
      }
      if (reliability.cameraView === CameraView.FRONT) {
        return [
          {
            ruleId: 'torso_inclination_observation',
            availability: FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW,
            isMeasurable: false,
            measurementReliable: false,
            cameraView: CameraView.FRONT,
            observation: null,
            reasons: [...measurements.torsoResult.reasons],
          },
        ];
      }
      const angle = measurements.torsoResult.smoothedAngle ?? measurements.torsoResult.rawAngle;
      return [
        {
          ruleId: 'torso_inclination_observation',
          availability: FeedbackAvailabilityStatus.AVAILABLE,
          isMeasurable: true,
          measurementReliable: measurements.torsoResult.isReliable,
          cameraView: reliability.cameraView,
          observation: `Observed torso angle ${Math.round(angle ?? 0)}° in ${stage.stage}`,
          reasons: [],
        },
      ];
    },
  };

  const feedbackTracker = new SquatExerciseTracker({ feedbackEvaluator: mockEvaluator });

  const sideOut = feedbackTracker.update(makeSquatFrame(175, 172, 0.1, makeSideTorsoPose(12)));
  assert(sideOut.feedback.length === 1, 'Feedback evaluator emits 1 item');
  assert(sideOut.feedback[0].availability === FeedbackAvailabilityStatus.AVAILABLE, 'Side view emits AVAILABLE observation');
  assert(sideOut.measurementAvailability[ExerciseMeasurementKey.TORSO_INCLINATION].status === MeasurementAvailabilityStatus.AVAILABLE, 'Side view torso availability is AVAILABLE');

  const frontOut = feedbackTracker.update(makeSquatFrame(175, 172, 0.2, makeFrontTorsoPose()));
  assert(frontOut.feedback[0].availability === FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW, 'Front view emits UNSUPPORTED_CAMERA_VIEW');
  assert(frontOut.measurementAvailability[ExerciseMeasurementKey.TORSO_INCLINATION].status === MeasurementAvailabilityStatus.UNSUPPORTED_VIEW, 'Front view torso availability is UNSUPPORTED_VIEW');

  const lostOut = feedbackTracker.handleTrackingLoss(0.3);
  assert(lostOut.feedback[0].availability === FeedbackAvailabilityStatus.CANNOT_ASSESS, 'Tracking loss emits CANNOT_ASSESS');
}

// ===========================================================================
// TEST SUITE 6: 100% Existing Squat & Torso Parity via Modular Architecture
// ===========================================================================
console.log('\n=== TEST SUITE 6: Squat & Torso Parity via Modular Pipeline ===');
{
  const squatJsonPath = path.join(__dirname, 'expected_squat_results.json');
  const squatFrames = JSON.parse(fs.readFileSync(squatJsonPath, 'utf-8'));

  const manager = new ExerciseTrackerManager({ initialExerciseId: ExerciseId.SQUAT });
  let parityChecks = 0;

  for (let idx = 0; idx < squatFrames.length; idx++) {
    const { input, expected } = squatFrames[idx];
    const jointAngles: JointAngleMeasurement[] = [];
    for (const [key, val] of [
      ['L-Knee', input.left_knee],
      ['R-Knee', input.right_knee],
      ['L-Hip', input.left_hip],
      ['R-Hip', input.right_hip],
    ] as [JointKey, number | null][]) {
      const m = makeJoint(key, val);
      if (m) jointAngles.push(m);
    }

    const out = manager.update({
      landmarks: null,
      frameDimensions: { width: 720, height: 1280 },
      jointAngles,
      timestampSec: input.timestamp_sec,
      isTracking: true,
    });

    if (!isSquatExerciseOutput(out)) {
      failed++;
      console.error(`  ✗ FAIL [Frame ${idx}]: Expected squat output`);
      continue;
    }

    const sr = out.measurements.stageResult;
    const cr = out.measurements.counterResult;

    const checks: [boolean, string] = [
      sr.stage === expected.stage &&
        sr.source === expected.source &&
        cr.reps === expected.reps &&
        cr.isCounting === expected.is_counting &&
        cr.repCompleted === expected.rep_completed &&
        out.repetition.reps === expected.reps &&
        out.repetition.isInProgress === expected.is_counting &&
        out.repetition.repJustCompleted === expected.rep_completed,
      `Frame ${idx} state/rep parity`,
    ];

    if (checks[0]) {
      passed++;
    } else {
      failed++;
      console.error(`  ✗ FAIL [${checks[1]}]: stage=${sr.stage}/${expected.stage}, reps=${cr.reps}/${expected.reps}`);
    }

    assertClose(sr.kneeAngle, expected.knee_angle, 1e-3, `Frame ${idx} kneeAngle`);
    assertClose(sr.hipAngle, expected.hip_angle, 1e-3, `Frame ${idx} hipAngle`);
    assertClose(sr.kneeVelocity, expected.knee_velocity, 1e-3, `Frame ${idx} kneeVelocity`);
    assertClose(sr.hipVelocity, expected.hip_velocity, 1e-3, `Frame ${idx} hipVelocity`);
    parityChecks++;
  }
  console.log(`  ✓ Verified 1:1 squat stage & rep parity across ${parityChecks} Python reference frames`);

  // Torso dynamic sequence parity through SquatExerciseTracker
  const torsoJsonPath = path.join(__dirname, 'expected_python_torso_results.json');
  const torsoData = JSON.parse(fs.readFileSync(torsoJsonPath, 'utf-8'));
  const torsoTracker = new SquatExerciseTracker();

  for (const frame of torsoData.sequence) {
    const out = torsoTracker.update({
      landmarks: frame.landmarks,
      frameDimensions: {
        width: torsoData.frame_width,
        height: torsoData.frame_height,
      },
      jointAngles: [],
      timestampSec: frame.frame_idx * 0.033,
      isTracking: true,
    });

    const tr = out.measurements.torsoResult;
    assertClose(tr.rawAngle, frame.expected.raw_angle, 1e-4, `Torso frame ${frame.frame_idx} rawAngle`);
    assertClose(tr.smoothedAngle, frame.expected.smoothed_angle, 1e-4, `Torso frame ${frame.frame_idx} smoothedAngle`);
    assert(tr.cameraView === frame.expected.camera_view, `Torso frame ${frame.frame_idx} cameraView`);
    assert(tr.isReliable === frame.expected.is_reliable, `Torso frame ${frame.frame_idx} isReliable`);
  }
}

console.log('\n========================================');
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}
