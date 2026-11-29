import { useState, useCallback, useRef, useEffect } from 'react';
import { LayoutChangeEvent } from 'react-native';
import { CameraDevice } from 'react-native-vision-camera';
import {
  usePoseDetection,
  RunningMode,
  Delegate,
  type DetectionError,
  type PoseDetectionResultBundle,
} from 'react-native-mediapipe-posedetection';
import type { Landmark, Dims } from '../types/pose';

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
  resetPose: () => void;
}

/**
 * Custom hook wrapping on-device MediaPipe Pose Detection.
 * Connects to VisionCamera frame processing pipeline, handles landmarks extraction,
 * calculates rolling inference FPS, monitors frame drops/staleness, and manages tracking loss transitions.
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

  // Performance monitoring refs
  const totalFramesRef = useRef<number>(0);
  const lastFrameTimeRef = useRef<number>(0);
  const timestampsRef = useRef<number[]>([]);
  const lossWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetPose = useCallback(() => {
    setLandmarks(null);
    setWorldLandmarks(null);
    setIsTracking(false);
    setIsStale(true);
    timestampsRef.current = [];
    if (lossWatchdogRef.current) {
      clearTimeout(lossWatchdogRef.current);
      lossWatchdogRef.current = null;
    }
  }, []);

  // Cleanup watchdog timer on unmount
  useEffect(() => {
    return () => {
      if (lossWatchdogRef.current) {
        clearTimeout(lossWatchdogRef.current);
      }
    };
  }, []);

  // Initialize MediaPipe Pose Detection Hook
  const poseDetection = usePoseDetection(
    {
      onResults: (resultBundle: PoseDetectionResultBundle) => {
        const frameStart = performance.now();
        const now = Date.now();
        totalFramesRef.current += 1;

        // 1. Detect dropped frame intervals (> 66ms indicates < 15 FPS gap)
        if (lastFrameTimeRef.current > 0) {
          const deltaMs = now - lastFrameTimeRef.current;
          if (deltaMs > 66) {
            setDroppedFramesCount((prev) => prev + 1);
          }
        }
        lastFrameTimeRef.current = now;
        setIsStale(false);

        // 2. Update rolling FPS over the last 1000ms window
        timestampsRef.current.push(now);
        const cutoff = now - 1000;
        timestampsRef.current = timestampsRef.current.filter((ts: number) => ts >= cutoff);
        setPoseFps(timestampsRef.current.length);

        // 3. Record inference latency
        if (typeof resultBundle.inferenceTime === 'number') {
          setInferenceTimeMs(Math.round(resultBundle.inferenceTime));
        }

        // 4. Update input camera frame dimensions (ensuring portrait orientation alignment)
        const rawW = resultBundle.inputImageWidth;
        const rawH = resultBundle.inputImageHeight;
        if (rawW > 0 && rawH > 0) {
          setFrameDimensions({
            width: Math.min(rawW, rawH),
            height: Math.max(rawW, rawH),
          });
        }

        // 5. Extract landmarks for the primary detected person (Person 0)
        const firstPerson = resultBundle.results?.[0];
        const detectedLandmarks =
          firstPerson?.landmarks?.[0] ??
          (resultBundle as any).landmarks?.[0] ??
          null;

        const detectedWorldLandmarks =
          firstPerson?.worldLandmarks?.[0] ??
          (resultBundle as any).worldLandmarks?.[0] ??
          null;

        if (detectedLandmarks && detectedLandmarks.length >= 33) {
          // Reset loss watchdog
          if (lossWatchdogRef.current) {
            clearTimeout(lossWatchdogRef.current);
          }

          setLandmarks(detectedLandmarks);
          setWorldLandmarks(detectedWorldLandmarks);
          setIsTracking(true);
          setError(null);

          // If no new pose frame arrives within 600ms, mark as lost
          lossWatchdogRef.current = setTimeout(() => {
            setIsTracking(false);
            setIsStale(true);
            setLandmarks(null);
          }, 600);
        } else {
          // No person found in this frame
          setIsTracking(false);
          setLandmarks(null);
        }

        // 6. Measure JS dispatch execution time
        setPipelineLatencyMs(Math.round((performance.now() - frameStart) * 10) / 10);
      },
      onError: (err: DetectionError) => {
        console.warn('[usePoseTracker] Detection error:', err.message);
        setError(err.message || 'Pose detection error');
      },
    },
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

  return {
    landmarks,
    worldLandmarks,
    frameDimensions,
    inferenceTimeMs,
    poseFps,
    diagnostics: {
      inferenceTimeMs,
      pipelineLatencyMs,
      poseFps,
      droppedFramesCount,
      isStale,
      totalFrames: totalFramesRef.current,
    },
    isTracking,
    error,
    frameProcessor: poseDetection.frameProcessor,
    cameraViewLayoutChangeHandler: poseDetection.cameraViewLayoutChangeHandler,
    cameraDeviceChangeHandler: poseDetection.cameraDeviceChangeHandler,
    resetPose,
  };
}
