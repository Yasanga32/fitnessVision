import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { LayoutChangeEvent } from 'react-native';
import { CameraDevice } from 'react-native-vision-camera';
import {
  usePoseDetection,
  RunningMode,
  Delegate,
  type DetectionError,
  type PoseDetectionResultBundle,
  type ViewCoordinator,
} from 'react-native-mediapipe-posedetection';
import type { Landmark, Dims } from '../types/pose';
import { devPerformanceDiagnostics } from '../diagnostics/performanceDiagnostics';

function rotateNormalizedXY(x: number, y: number, rotation: number): { x: number; y: number } {
  const norm = ((rotation % 360) + 360) % 360;
  if (norm === 90) {
    return { x: y, y: 1 - x };
  }
  if (norm === 180) {
    return { x: 1 - x, y: 1 - y };
  }
  if (norm === 270) {
    return { x: 1 - y, y: x };
  }
  return { x, y };
}

export interface UsePoseTrackerOptions {
  modelName?: string;
  minDetectionConfidence?: number;
  minPresenceConfidence?: number;
  minTrackingConfidence?: number;
  delegate?: Delegate;
}

export interface PipelineDiagnostics {
  inferenceTimeMs: number;
  pipelineLatencyMs: number;
  poseFps: number;
  droppedFramesCount: number;
  isStale: boolean;
  totalFrames: number;
}

export interface UsePoseTrackerResult {
  landmarks: Landmark[] | null;
  worldLandmarks: Landmark[] | null;
  frameDimensions: Dims | null;
  inferenceTimeMs: number;
  poseFps: number;
  diagnostics: PipelineDiagnostics;
  isTracking: boolean;
  error: string | null;
  frameProcessor: any;
  cameraViewLayoutChangeHandler: (event: LayoutChangeEvent) => void;
  cameraDeviceChangeHandler: (device: CameraDevice | undefined) => void;
  cameraOrientationChangedHandler: (orientation: any) => void;
  resetPose: () => void;
}

const DIAGNOSTICS_UI_THROTTLE_MS = 250;

/**
 * Custom hook wrapping on-device MediaPipe Pose Detection (STEP 7.11 Optimized).
 * - Deduplicates identical frame dimensions to preserve downstream useMemo stability.
 * - Throttles non-authoritative HUD diagnostic state updates to 4 Hz while keeping
 *   authoritative landmarks and tracking-loss state immediate (zero rep loss).
 * - Uses in-place rolling FPS windowing (zero per-frame array allocations).
 * - Guards against duplicate native frame timestamps and cleans up timers on unmount.
 */
export function usePoseTracker(options: UsePoseTrackerOptions = {}): UsePoseTrackerResult {
  const {
    modelName = 'pose_landmarker_lite.task',
    minDetectionConfidence = 0.5,
    minPresenceConfidence = 0.5,
    minTrackingConfidence = 0.5,
    delegate = Delegate.GPU,
  } = options;

  const [landmarks, setLandmarks] = useState<Landmark[] | null>(null);
  const [worldLandmarks, setWorldLandmarks] = useState<Landmark[] | null>(null);
  const [frameDimensions, setFrameDimensions] = useState<Dims | null>(null);
  const [inferenceTimeMs, setInferenceTimeMs] = useState<number>(0);
  const [poseFps, setPoseFps] = useState<number>(0);
  const [pipelineLatencyMs, setPipelineLatencyMs] = useState<number>(0);
  const [droppedFramesCount, setDroppedFramesCount] = useState<number>(0);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [isTracking, setIsTracking] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Performance monitoring & deduplication refs
  const totalFramesRef = useRef<number>(0);
  const droppedFramesRef = useRef<number>(0);
  const lastFrameTimeRef = useRef<number>(0);
  const lastNativeTimestampRef = useRef<number>(-1);
  const lastDiagnosticsCommitRef = useRef<number>(0);
  const lastDimsRef = useRef<Dims | null>(null);
  const isStaleRef = useRef<boolean>(false);
  const isTrackingRef = useRef<boolean>(false);
  const consecutiveEmptyFramesRef = useRef<number>(0);
  const timestampsRef = useRef<number[]>([]);
  const lossWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetPose = useCallback(() => {
    setLandmarks(null);
    setWorldLandmarks(null);
    isTrackingRef.current = false;
    setIsTracking(false);
    isStaleRef.current = true;
    setIsStale(true);
    consecutiveEmptyFramesRef.current = 0;
    timestampsRef.current.length = 0;
    lastNativeTimestampRef.current = -1;
    if (lossWatchdogRef.current) {
      clearTimeout(lossWatchdogRef.current);
      lossWatchdogRef.current = null;
      devPerformanceDiagnostics.adjustActiveTimers(-1);
    }
  }, []);

  // Cleanup watchdog timer on unmount
  useEffect(() => {
    return () => {
      if (lossWatchdogRef.current) {
        clearTimeout(lossWatchdogRef.current);
        lossWatchdogRef.current = null;
        devPerformanceDiagnostics.adjustActiveTimers(-1);
      }
    };
  }, []);

  // Memoize callbacks so usePoseDetection never recreates frameProcessor on re-renders
  const handlePoseResults = useCallback(
    (resultBundle: PoseDetectionResultBundle, viewCoordinator?: ViewCoordinator) => {
    const frameStart = performance.now();
    const now = Date.now();

    // 0. Guard against duplicate or out-of-order native frame timestamps
    const nativeTs = (resultBundle as { timestamp?: number }).timestamp;
    if (typeof nativeTs === 'number' && nativeTs > 0) {
      if (nativeTs <= lastNativeTimestampRef.current) {
        devPerformanceDiagnostics.recordFrameArrival({ duplicate: true });
        return;
      }
      lastNativeTimestampRef.current = nativeTs;
    }

    totalFramesRef.current += 1;

    // 1. Detect dropped frame intervals (> 66ms indicates < 15 FPS gap)
    let isDropped = false;
    if (lastFrameTimeRef.current > 0) {
      const deltaMs = now - lastFrameTimeRef.current;
      if (deltaMs > 66) {
        droppedFramesRef.current += 1;
        isDropped = true;
      }
    }
    lastFrameTimeRef.current = now;
    devPerformanceDiagnostics.recordFrameArrival({ dropped: isDropped });

    if (isStaleRef.current) {
      isStaleRef.current = false;
      setIsStale(false);
    }

    // 2. Update rolling FPS over the last 1000ms window in-place (zero array allocations)
    const tsQueue = timestampsRef.current;
    tsQueue.push(now);
    const cutoff = now - 1000;
    while (tsQueue.length > 0 && tsQueue[0] < cutoff) {
      tsQueue.shift();
    }
    // Hard cap safety bound in case of clock anomalies
    if (tsQueue.length > 180) {
      tsQueue.splice(0, tsQueue.length - 180);
    }

    // 3. Update input camera frame dimensions ONLY when changed (preserves useMemo stability)
    const orientedDims = viewCoordinator?.getFrameDims?.(resultBundle);
    const rawW = orientedDims?.width ?? resultBundle.inputImageWidth;
    const rawH = orientedDims?.height ?? resultBundle.inputImageHeight;
    if (rawW > 0 && rawH > 0) {
      const nextW = orientedDims ? rawW : Math.min(rawW, rawH);
      const nextH = orientedDims ? rawH : Math.max(rawW, rawH);
      if (
        !lastDimsRef.current ||
        lastDimsRef.current.width !== nextW ||
        lastDimsRef.current.height !== nextH
      ) {
        const nextDims: Dims = { width: nextW, height: nextH };
        lastDimsRef.current = nextDims;
        setFrameDimensions(nextDims);
      }
    }

    // 4. Extract landmarks for the primary detected person (Person 0) and rotate
    //    from raw camera sensor orientation into upright portrait space [0..1, 0..1]
    const firstPerson = resultBundle.results?.[0];
    const rawLandmarks: Landmark[] | null =
      firstPerson?.landmarks?.[0] ??
      (resultBundle as any).landmarks?.[0] ??
      null;

    const rawRotation = (
      viewCoordinator as unknown as { rotation?: number } | undefined
    )?.rotation;
    const sensorRotation: number =
      typeof rawRotation === 'number' ? rawRotation : 0;

    const detectedLandmarks: Landmark[] | null =
      rawLandmarks && rawLandmarks.length >= 33
        ? sensorRotation === 0
          ? rawLandmarks
          : rawLandmarks.map((lm) => {
              const rotated = rotateNormalizedXY(lm.x, lm.y, sensorRotation);
              return { ...lm, x: rotated.x, y: rotated.y };
            })
        : null;

    const detectedWorldLandmarks =
      firstPerson?.worldLandmarks?.[0] ??
      (resultBundle as any).worldLandmarks?.[0] ??
      null;

    if (detectedLandmarks && detectedLandmarks.length >= 33) {
      consecutiveEmptyFramesRef.current = 0;

      // Reset loss watchdog
      if (lossWatchdogRef.current) {
        clearTimeout(lossWatchdogRef.current);
      } else {
        devPerformanceDiagnostics.adjustActiveTimers(1);
      }

      setLandmarks(detectedLandmarks);
      setWorldLandmarks(detectedWorldLandmarks);
      if (!isTrackingRef.current) {
        isTrackingRef.current = true;
        setIsTracking(true);
      }
      setError((prev) => (prev !== null ? null : prev));

      // If no new pose frame arrives within 1500ms, mark as lost
      // (avoids false "Tracking Lost" flashes during Android GC / TTS / mic init pauses)
      lossWatchdogRef.current = setTimeout(() => {
        lossWatchdogRef.current = null;
        devPerformanceDiagnostics.adjustActiveTimers(-1);
        devPerformanceDiagnostics.recordFrameArrival({ stale: true });
        isTrackingRef.current = false;
        isStaleRef.current = true;
        setIsTracking(false);
        setIsStale(true);
        setLandmarks(null);
      }, 1500);
    } else {
      // Require 4 consecutive empty frames before dropping tracking so a single noisy
      // MediaPipe frame never flashes "Tracking Lost" or cancels voice Start.
      consecutiveEmptyFramesRef.current += 1;
      if (consecutiveEmptyFramesRef.current >= 4) {
        if (isTrackingRef.current) {
          isTrackingRef.current = false;
          setIsTracking(false);
        }
        setLandmarks((prev) => (prev !== null ? null : prev));
      }
    }

    // 5. Measure JS dispatch execution time and throttle HUD diagnostic state commits (4 Hz)
    const dispatchMs = Math.round((performance.now() - frameStart) * 10) / 10;
    devPerformanceDiagnostics.recordPoseDurationMs(dispatchMs);

    if (now - lastDiagnosticsCommitRef.current >= DIAGNOSTICS_UI_THROTTLE_MS) {
      lastDiagnosticsCommitRef.current = now;
      setPoseFps(tsQueue.length);
      if (typeof resultBundle.inferenceTime === 'number') {
        setInferenceTimeMs(Math.round(resultBundle.inferenceTime));
      }
      setDroppedFramesCount(droppedFramesRef.current);
      setPipelineLatencyMs(dispatchMs);
    }
  }, []);

  const handlePoseError = useCallback((err: DetectionError) => {
    console.warn('[usePoseTracker] Detection error:', err.message);
    setError(err.message || 'Pose detection error');
  }, []);

  const poseCallbacks = useMemo(
    () => ({
      onResults: handlePoseResults,
      onError: handlePoseError,
    }),
    [handlePoseResults, handlePoseError],
  );

  // Initialize MediaPipe Pose Detection Hook
  const poseDetection = usePoseDetection(
    poseCallbacks,
    RunningMode.LIVE_STREAM,
    modelName,
    {
      numPoses: 1,
      minPoseDetectionConfidence: minDetectionConfidence,
      minPosePresenceConfidence: minPresenceConfidence,
      minTrackingConfidence: minTrackingConfidence,
      delegate,
      mirrorMode: 'mirror-front-only',
      fpsMode: 'none',
    }
  );

  const diagnostics = useMemo<PipelineDiagnostics>(
    () => ({
      inferenceTimeMs,
      pipelineLatencyMs,
      poseFps,
      droppedFramesCount,
      isStale,
      totalFrames: totalFramesRef.current,
    }),
    [inferenceTimeMs, pipelineLatencyMs, poseFps, droppedFramesCount, isStale],
  );

  return {
    landmarks,
    worldLandmarks,
    frameDimensions,
    inferenceTimeMs,
    poseFps,
    diagnostics,
    isTracking,
    error,
    frameProcessor: poseDetection.frameProcessor,
    cameraViewLayoutChangeHandler: poseDetection.cameraViewLayoutChangeHandler,
    cameraDeviceChangeHandler: poseDetection.cameraDeviceChangeHandler,
    cameraOrientationChangedHandler: poseDetection.cameraOrientationChangedHandler,
    resetPose,
  };
}
