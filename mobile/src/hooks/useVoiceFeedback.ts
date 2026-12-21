/**
 * React hook integrating SpeechController, VoiceFeedbackChannel, ExpoSpeechProvider,
 * VoiceSettingsRepository, repetition announcements, rest timer announcements, and
 * AppState background cancellation (STEP 6.1.7, Task 14).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';

import {
  ExerciseTrackingMode,
  type AnatomicalSide,
  type ExerciseFrameOutput,
  type ExerciseTypeId,
} from '../types/exercise';
import type { FeedbackDeliveryChannel } from '../types/feedback';
import {
  DEFAULT_VOICE_FEEDBACK_SETTINGS,
  VOICE_PREVIEW_PHRASE,
  type DeviceVoiceInfo,
  type VoiceFeedbackSettings,
} from '../types/voice';
import { WorkoutSessionStatus, type WorkoutSession } from '../types/workout';
import { createExpoSpeechProvider } from '../voice/expoSpeechProvider';
import { SpeechController } from '../voice/speechController';
import type { SpeechProvider } from '../voice/speechProvider';
import { VoiceFeedbackChannel } from '../voice/voiceFeedbackChannel';
import { VoiceSettingsRepository } from '../voice/voiceSettingsRepository';

export interface UseVoiceFeedbackParams {
  exerciseId: ExerciseTypeId;
  trackerGeneration: number;
  selectedSide: AnatomicalSide | null;
  exerciseOutput: ExerciseFrameOutput<any, any> | null;
  isPersonDetected: boolean;
  isStale: boolean;
  workoutSession: WorkoutSession | null;
  provider?: SpeechProvider;
  settingsRepository?: VoiceSettingsRepository;
}

export interface UseVoiceFeedbackResult {
  deliveryChannels: readonly FeedbackDeliveryChannel[];
  settings: VoiceFeedbackSettings;
  availableVoices: readonly DeviceVoiceInfo[];
  isSpeechAvailable: boolean;
  supportsVolumeControl: boolean;
  lastError: string | null;
  updateSettings: (patch: Partial<VoiceFeedbackSettings>) => void;
  toggleVoiceEnabled: () => void;
  testVoice: () => boolean;
  speakGuidance: (text: string) => boolean;
  cancelForCameraSwitch: () => void;
}

export function useVoiceFeedback(
  params: UseVoiceFeedbackParams,
): UseVoiceFeedbackResult {
  const {
    exerciseId,
    trackerGeneration,
    selectedSide,
    exerciseOutput,
    isPersonDetected,
    isStale,
    workoutSession,
    provider: injectedProvider,
    settingsRepository: injectedRepo,
  } = params;

  const providerRef = useRef<SpeechProvider | null>(null);
  if (providerRef.current === null) {
    providerRef.current = injectedProvider ?? createExpoSpeechProvider();
  }

  const repoRef = useRef<VoiceSettingsRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current = injectedRepo ?? new VoiceSettingsRepository();
  }

  const [lastError, setLastError] = useState<string | null>(null);
  const [settings, setSettings] = useState<VoiceFeedbackSettings>(
    DEFAULT_VOICE_FEEDBACK_SETTINGS,
  );
  const [availableVoices, setAvailableVoices] = useState<DeviceVoiceInfo[]>([]);

  const controllerRef = useRef<SpeechController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new SpeechController({
      provider: providerRef.current,
      initialSettings: DEFAULT_VOICE_FEEDBACK_SETTINGS,
      onError: (err) => {
        setLastError(err.message);
      },
    });
  }

  const channelRef = useRef<VoiceFeedbackChannel | null>(null);
  if (channelRef.current === null) {
    channelRef.current = new VoiceFeedbackChannel({
      controller: controllerRef.current,
    });
  }

  const deliveryChannels = useMemo<readonly FeedbackDeliveryChannel[]>(
    () => [channelRef.current!],
    [],
  );

  const justForegroundedRef = useRef<boolean>(false);

  // Hydrate device voices & persisted voice settings on mount
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const voices = await providerRef.current!.getAvailableVoices();
      if (!mounted) return;
      controllerRef.current!.setAvailableVoices(voices);
      setAvailableVoices(voices);

      const loaded = await repoRef.current!.load(voices);
      if (!mounted) return;
      const applied = controllerRef.current!.updateSettings(loaded.settings);
      setSettings(applied);
      if (!loaded.ok && loaded.error) {
        setLastError(loaded.error);
      }
    };
    void init();
    return () => {
      mounted = false;
      controllerRef.current!.cancelAll();
    };
  }, []);

  // Sync live exercise scope & reliability (cancels stale/unreliable speech)
  const scopeKey = `${exerciseId}:${trackerGeneration}`;
  const isLiveReliable =
    isPersonDetected &&
    !isStale &&
    exerciseOutput !== null &&
    exerciseOutput.reliability.isReliableForStaging;

  useEffect(() => {
    controllerRef.current!.setLiveContext({
      scopeKey,
      isLiveMeasurementReliable: isLiveReliable,
    });
  }, [scopeKey, isLiveReliable]);

  // Cancel queued/active speech when anatomical side changes
  const prevSideRef = useRef<AnatomicalSide | null>(selectedSide);
  useEffect(() => {
    if (prevSideRef.current !== selectedSide) {
      prevSideRef.current = selectedSide;
      controllerRef.current!.cancelAll();
    }
  }, [selectedSide]);

  // Repetition announcements (managed workout set count vs free-tracking count)
  const isWorkoutActive =
    workoutSession !== null &&
    workoutSession.status !== WorkoutSessionStatus.COMPLETED &&
    workoutSession.status !== WorkoutSessionStatus.CANCELLED;

  const activeRepCount = isWorkoutActive
    ? (workoutSession?.activeSet?.actualReps ?? 0)
    : (exerciseOutput?.repetition.reps ?? 0);

  useEffect(() => {
    if (activeRepCount <= 0) return;
    channelRef.current!.announceRepetition({
      repCount: activeRepCount,
      exerciseId,
      trackerGeneration,
      isWorkoutActive,
      workoutId: workoutSession?.id ?? null,
      setId: workoutSession?.activeSet?.id ?? null,
      workoutStatus: workoutSession?.status ?? null,
      scopeKey,
    });
  }, [
    activeRepCount,
    exerciseId,
    trackerGeneration,
    isWorkoutActive,
    workoutSession?.id,
    workoutSession?.activeSet?.id,
    workoutSession?.status,
    scopeKey,
  ]);

  // Hold duration announcements (10s milestones & target hold reached)
  const isHoldMode =
    exerciseOutput?.repetition.trackingMode === ExerciseTrackingMode.HOLD_DURATION ||
    workoutSession?.activeSet?.trackingMode === ExerciseTrackingMode.HOLD_DURATION;

  const activeHoldDurationSec = isHoldMode
    ? isWorkoutActive
      ? (workoutSession?.activeSet?.actualHoldDurationSec ?? 0)
      : (exerciseOutput?.repetition.holdDurationSec ?? 0)
    : 0;

  const activeTargetHoldSec =
    isHoldMode && isWorkoutActive
      ? (workoutSession?.activeSet?.targetHoldDurationSec ?? null)
      : null;

  const activeHoldWholeSec = Math.floor(activeHoldDurationSec);

  const holdSessionKey = isWorkoutActive
    ? `${workoutSession?.id ?? 'w'}:${workoutSession?.activeSet?.id ?? 's'}`
    : `${exerciseId}:${trackerGeneration}`;

  useEffect(() => {
    if (!isHoldMode || activeHoldWholeSec <= 0) return;
    channelRef.current!.announceHoldDuration({
      holdDurationSec: activeHoldDurationSec,
      targetHoldDurationSec: activeTargetHoldSec ?? 0,
      scopeKey,
      holdSessionKey,
    });
  }, [
    isHoldMode,
    activeHoldWholeSec,
    activeTargetHoldSec,
    scopeKey,
    holdSessionKey,
  ]);

  // Rest timer announcements (10s remaining, optional 3-2-1 countdown, completion)
  const restTimer = workoutSession?.restTimer ?? null;
  const restSessionKey =
    workoutSession && restTimer?.startedAtMs
      ? `${workoutSession.id}:${restTimer.startedAtMs}`
      : null;

  useEffect(() => {
    if (!restTimer || !restSessionKey) return;
    const isFg = justForegroundedRef.current;
    justForegroundedRef.current = false;
    channelRef.current!.announceRestTimer({
      restSessionKey,
      status: restTimer.status,
      remainingSec: restTimer.remainingSec,
      configuredDurationSec: restTimer.configuredDurationSec,
      scopeKey,
      isForegroundReconcile: isFg,
    });
  }, [
    restSessionKey,
    restTimer?.status,
    restTimer?.remainingSec,
    restTimer?.configuredDurationSec,
    scopeKey,
  ]);

  // Stop speech immediately on app backgrounding; prevent replaying missed ticks
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        controllerRef.current!.cancelAll();
      } else {
        justForegroundedRef.current = true;
      }
    });
    return () => sub.remove();
  }, []);

  // Periodic watchdog check only when voice is enabled
  useEffect(() => {
    if (!settings.enabled) return undefined;
    const id = setInterval(() => {
      controllerRef.current!.checkWatchdog();
    }, 2000);
    return () => clearInterval(id);
  }, [settings.enabled]);

  const updateSettings = useCallback((patch: Partial<VoiceFeedbackSettings>) => {
    const next = controllerRef.current!.updateSettings(patch);
    setSettings(next);
    setLastError(null);
    void repoRef.current!.save(next, controllerRef.current!.getAvailableVoices());
  }, []);

  const toggleVoiceEnabled = useCallback(() => {
    const current = controllerRef.current!.getSettings();
    updateSettings({ enabled: !current.enabled });
  }, [updateSettings]);

  const testVoice = useCallback((): boolean => {
    setLastError(null);
    return controllerRef.current!.speakPreview(VOICE_PREVIEW_PHRASE);
  }, []);

  const speakGuidance = useCallback((text: string): boolean => {
    if (!controllerRef.current!.getSettings().enabled) {
      return false;
    }
    return controllerRef.current!.speakPreview(text);
  }, []);

  const cancelForCameraSwitch = useCallback(() => {
    controllerRef.current!.cancelAll();
  }, []);

  return {
    deliveryChannels,
    settings,
    availableVoices,
    isSpeechAvailable: providerRef.current!.isAvailable(),
    supportsVolumeControl: providerRef.current!.supportsVolumeControl,
    lastError,
    updateSettings,
    toggleVoiceEnabled,
    testVoice,
    speakGuidance,
    cancelForCameraSwitch,
  };
}
