import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  AppState,
  AppStateStatus,
  BackHandler,
  LayoutChangeEvent,
  Share,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
} from 'react-native-vision-camera';
import { usePoseTracker } from './src/hooks/usePoseTracker';
import { useJointAngles } from './src/hooks/useJointAngles';
import { useExerciseTracker } from './src/hooks/useExerciseTracker';
import { useExerciseFeedback } from './src/hooks/useExerciseFeedback';
import { useVoiceFeedback } from './src/hooks/useVoiceFeedback';
import { useVoiceStartCommand } from './src/hooks/useVoiceStartCommand';
import { useDatasetCollector } from './src/hooks/useDatasetCollector';
import { useCameraReadiness } from './src/hooks/useCameraReadiness';
import { getCameraSetupProfile } from './src/camera/cameraProfiles';
import { useUserProfile } from './src/hooks/useUserProfile';
import { useAuth } from './src/hooks/useAuth';
import { useCloudSync } from './src/hooks/useCloudSync';
import { useRecommendations } from './src/hooks/useRecommendations';
import { useFitnessCoach } from './src/hooks/useFitnessCoach';
import { useGamification } from './src/hooks/useGamification';
import { useNotifications } from './src/hooks/useNotifications';
import { useSubscription } from './src/hooks/useSubscription';
import { useTrainingPrograms } from './src/hooks/useTrainingPrograms';
import { DailyWorkoutPreviewModal } from './src/components/DailyWorkoutPreviewModal';
import { ProgramDetailModal } from './src/components/ProgramDetailModal';
import { ExerciseDetailModal } from './src/components/ExerciseDetailModal';
import { FitnessVisionIcon } from './src/components/ui/FitnessVisionIcon';
import type {
  DailyWorkoutPreview,
  MultiWeekTrainingProgram,
} from './src/programs/programTypes';
import { useWorkoutSession } from './src/hooks/useWorkoutSession';
import { initializeNativeWorkoutStorage } from './src/workouts/registerNativeWorkoutStorage';
import { initializeNativeDatasetStorage } from './src/dataset/registerNativeDatasetStorage';
import { initializeNativeSecureStorage } from './src/cloud/registerNativeSecureStorage';
import {
  ExerciseId,
  type AnatomicalSide,
  type ExerciseTypeId,
} from './src/types/exercise';

// Idempotent guards ensuring native AsyncStorage, FileSystem & SecureStore are registered before hydration
initializeNativeWorkoutStorage();
initializeNativeDatasetStorage();
initializeNativeSecureStorage();
import {
  createEmptySquatMeasurements,
  isSquatExerciseOutput,
} from './src/exercises/squatTrackerAdapter';
import { PoseSkeletonOverlay, Dims } from './src/components/PoseSkeletonOverlay';
import { PoseAngleLabelsOverlay } from './src/components/PoseAngleLabelsOverlay';
import { ExerciseSelector } from './src/components/ExerciseSelector';
import { ExerciseDashboardOverlay } from './src/components/ExerciseDashboardOverlay';
import { ExerciseReadinessOverlay } from './src/components/ExerciseReadinessOverlay';
import { ExerciseFeedbackBanner } from './src/components/ExerciseFeedbackBanner';
import { UnfinishedWorkoutBanner } from './src/components/UnfinishedWorkoutBanner';
import { WorkoutActiveBanner } from './src/components/WorkoutActiveBanner';
import { WorkoutSetupModal } from './src/components/WorkoutSetupModal';
import { WorkoutProgramModal } from './src/components/WorkoutProgramModal';
import { ExerciseLibraryModal } from './src/components/ExerciseLibraryModal';
import { WorkoutSummaryModal } from './src/components/WorkoutSummaryModal';
import { WorkoutHistoryModal } from './src/components/WorkoutHistoryModal';
import { VoiceSettingsModal } from './src/components/VoiceSettingsModal';
import { DatasetCollectionModal } from './src/components/DatasetCollectionModal';
import { AuthModal, type AuthModalView } from './src/components/AuthModal';
import { PremiumCoachOnboardingModal } from './src/components/PremiumCoachOnboardingModal';
import { CoachPreferencesModal } from './src/components/CoachPreferencesModal';
import { usePersonalizedCoach } from './src/hooks/usePersonalizedCoach';
import { buildBetweenSetSummaryPayload } from './src/coach/cloudCoachClient';
import { CoachModal } from './src/components/CoachModal';
import { LiveCoachingCueBanner } from './src/components/LiveCoachingCueBanner';
import { MilestoneCelebrationBanner } from './src/components/MilestoneCelebrationBanner';
import {
  CoachActionType,
  type CoachAction,
} from './src/coach/coachTypes';
import {
  INITIAL_WORKOUT_PROGRAMS,
  programToExerciseConfigurations,
} from './src/workouts/workoutPrograms';
import { getExerciseLibraryEntry } from './src/exercises/exerciseLibraryCatalog';
import { BottomTabBar } from './src/components/BottomTabBar';
import { HomeScreen } from './src/screens/HomeScreen';
import { WorkoutsScreen } from './src/screens/WorkoutsScreen';
import { ProgressScreen } from './src/screens/ProgressScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import {
  AppTab,
  evaluateTabTransition,
  resolveAndroidBackAction,
  shouldActivateCamera,
} from './src/navigation/appNavigation';
import type { CreateWorkoutOptions } from './src/workouts/workoutSessionManager';
import {
  buildExerciseSelectorOptions,
  prepareTelemetryForExerciseSwitch,
} from './src/utils/exerciseDashboardPresentation';
import { TorsoObservationRecorder } from './src/utils/torsoValidation';

export default function App() {
  const { hasPermission, requestPermission } = useCameraPermission();
  const [cameraPosition, setCameraPosition] = useState<'front' | 'back'>('front');
  const [isCameraInitialized, setIsCameraInitialized] = useState<boolean>(false);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [viewDimensions, setViewDimensions] = useState<Dims>({ width: 0, height: 0 });
  const [activeTab, setActiveTab] = useState<AppTab>(AppTab.HOME);
  const [navNotice, setNavNotice] = useState<string | null>(null);
  const [showSkeletonOverlay, setShowSkeletonOverlay] = useState<boolean>(true);
  const [showAngleLabels, setShowAngleLabels] = useState<boolean>(true);
  const [showWorkoutPrograms, setShowWorkoutPrograms] = useState<boolean>(false);
  const [showExerciseLibrary, setShowExerciseLibrary] = useState<boolean>(false);
  const [showWorkoutSetup, setShowWorkoutSetup] = useState<boolean>(false);
  const [showWorkoutHistory, setShowWorkoutHistory] = useState<boolean>(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState<boolean>(false);
  const [showDatasetModal, setShowDatasetModal] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [authModalView, setAuthModalView] = useState<AuthModalView>('SIGN_IN');
  const [showCoachModal, setShowCoachModal] = useState<boolean>(false);
  const [showSubscriptionModal, setShowSubscriptionModal] = useState<boolean>(false);
  const [showCoachPreferencesModal, setShowCoachPreferencesModal] =
    useState<boolean>(false);
  const [activeWorkoutPreview, setActiveWorkoutPreview] =
    useState<DailyWorkoutPreview | null>(null);
  const [selectedProgramDetail, setSelectedProgramDetail] =
    useState<MultiWeekTrainingProgram | null>(null);
  const [selectedExerciseDetailId, setSelectedExerciseDetailId] =
    useState<ExerciseTypeId | null>(null);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);

  // Select camera device based on active position ('front' | 'back')
  const device = useCameraDevice(cameraPosition);

  // Initialize on-device MediaPipe Pose Detection Hook
  const {
    landmarks,
    frameDimensions,
    inferenceTimeMs,
    poseFps,
    diagnostics,
    isTracking,
    error: poseError,
    frameProcessor,
    cameraViewLayoutChangeHandler,
    cameraDeviceChangeHandler,
    cameraOrientationChangedHandler,
    resetPose,
  } = usePoseTracker({
    modelName: 'pose_landmarker_lite.task',
    minDetectionConfidence: 0.5,
    minPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });

  // Calculate and smooth left/right elbow, knee, and hip angles
  const { measurements, resetSmoother } = useJointAngles(landmarks, frameDimensions, {
    alpha: 0.45,
    minVisibility: 0.5,
    minPresence: 0.5,
  });

  // Track active exercise (defaults to Squat) via modular exercise lifecycle hook
  const {
    exerciseId,
    activeDefinition,
    activeSide,
    availableExercises,
    allExercises,
    trackerGeneration,
    getTrackerGeneration,
    output: exerciseOutput,
    selectExercise,
    setActiveSide,
    resetReps,
    resetInProgressRep,
  } = useExerciseTracker(measurements, landmarks, frameDimensions, {
    initialExerciseId: ExerciseId.SQUAT,
    onResetSharedSmoothing: resetSmoother,
  });

  const isSquatActive = isSquatExerciseOutput(exerciseOutput);
  const {
    stageResult,
    torsoResult,
  } = isSquatActive
    ? exerciseOutput.measurements
    : createEmptySquatMeasurements();

  const selectorOptions = useMemo(
    () => buildExerciseSelectorOptions(allExercises, exerciseId),
    [allExercises, exerciseId]
  );

  // Opt-in Real-World Torso Observation Telemetry Recorder (STEP 5.3)
  const recorderRef = useRef<TorsoObservationRecorder>(new TorsoObservationRecorder());
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordedCount, setRecordedCount] = useState<number>(0);
  // Engineering Diagnostics HUD is strictly dev-only AND collapsed by default (STEP 7.10)
  const [showDevDiagnostics, setShowDevDiagnostics] = useState<boolean>(false);
  // Minimalist AI Trainer HUD toggles — keep camera preview unobstructed by default
  const [showExercisePicker, setShowExercisePicker] = useState<boolean>(false);
  const [showTrainerDetails, setShowTrainerDetails] = useState<boolean>(false);
  // Explicit user-confirmed Start state (via tap or spoken "Start")
  const [hasUserStartedTracking, setHasUserStartedTracking] = useState<boolean>(false);
  const [freeTargetReps] = useState<number>(10);
  const [freeTargetHoldSec] = useState<number>(30);
  const announcedTargetCompleteRef = useRef<boolean>(false);

  // Record squat torso telemetry frame only when Squat is the active exercise
  useEffect(() => {
    if (isRecording && isSquatActive && torsoResult) {
      recorderRef.current.recordFrame(
        stageResult.stage,
        torsoResult,
        cameraPosition
      );
      setRecordedCount(recorderRef.current.getObservationCount());
    }
  }, [isRecording, isSquatActive, stageResult, torsoResult, cameraPosition]);

  // Camera setup profile for the active exercise (Side View / Front View badge + voice)
  const activeCameraProfile = useMemo(
    () => getCameraSetupProfile(exerciseId),
    [exerciseId],
  );
  const cameraViewBadgeLabel = useMemo(() => {
    const views = activeCameraProfile?.preferredCameraViews ?? [];
    if (views.includes('FRONT') && !views.includes('SIDE')) return 'FRONT VIEW';
    if (views.includes('SIDE') && views.includes('THREE_QUARTER')) return 'SIDE / 45° VIEW';
    if (views.includes('SIDE')) return 'SIDE VIEW';
    if (views.includes('FRONT')) return 'FRONT VIEW';
    return 'FULL BODY';
  }, [activeCameraProfile]);

  const voiceSpeakGuidanceRef = useRef<(text: string) => boolean>(() => false);
  const wasPoseReadyRef = useRef<boolean>(false);
  const pendingVoiceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleVoiceGuidance = useCallback((text: string, delayMs: number = 180) => {
    if (pendingVoiceTimerRef.current) {
      clearTimeout(pendingVoiceTimerRef.current);
    }
    pendingVoiceTimerRef.current = setTimeout(() => {
      pendingVoiceTimerRef.current = null;
      voiceSpeakGuidanceRef.current(text);
    }, delayMs);
  }, []);

  useEffect(() => {
    return () => {
      if (pendingVoiceTimerRef.current) {
        clearTimeout(pendingVoiceTimerRef.current);
      }
    };
  }, []);

  const handleSelectExercise = useCallback(
    (nextExerciseId: ExerciseTypeId) => {
      const telemetryOutcome = prepareTelemetryForExerciseSwitch(
        recorderRef.current,
        isRecording,
        exerciseId,
        nextExerciseId
      );
      if (telemetryOutcome.didStopRecording) {
        setIsRecording(false);
        setRecordedCount(telemetryOutcome.recordedFrameCount);
      }
      wasPoseReadyRef.current = false;
      setHasUserStartedTracking(false);
      announcedTargetCompleteRef.current = false;
      selectExercise(nextExerciseId);
      const nextProfile = getCameraSetupProfile(nextExerciseId);
      if (nextProfile) {
        // Delay slightly so trackerGeneration/scopeKey settles before speaking
        scheduleVoiceGuidance(
          `${nextProfile.displayName} selected. ${nextProfile.viewInstruction}`,
          220,
        );
      }
    },
    [isRecording, exerciseId, selectExercise, scheduleVoiceGuidance]
  );

  // Sync tracker when WorkoutSessionManager activates or switches exercises
  const handleSyncTrackerToWorkoutExercise = useCallback(
    (
      nextExerciseId: ExerciseTypeId,
      selectedSide?: AnatomicalSide | null,
      forceReinitialize = false
    ) => {
      const telemetryOutcome = prepareTelemetryForExerciseSwitch(
        recorderRef.current,
        isRecording,
        exerciseId,
        nextExerciseId
      );
      if (telemetryOutcome.didStopRecording) {
        setIsRecording(false);
        setRecordedCount(telemetryOutcome.recordedFrameCount);
      }
      selectExercise(nextExerciseId, {
        forceReinitialize,
        trackerOptions:
          selectedSide != null
            ? { selectedArm: selectedSide, selectedSide }
            : undefined,
      });
    },
    [isRecording, exerciseId, selectExercise]
  );

  const handleResetTrackerForSet = useCallback(() => {
    resetSmoother();
    resetReps();
  }, [resetSmoother, resetReps]);

  const [isRestingForReadiness, setIsRestingForReadiness] = useState<boolean>(false);

  // Intelligent Camera Positioning & Workout Readiness (STEP 6.3.4)
  const readiness = useCameraReadiness({
    exerciseId,
    selectedSide: activeSide,
    landmarks,
    frameDimensions,
    output: exerciseOutput,
    trackerGeneration,
    isPersonDetected: isTracking,
    isStale: diagnostics.isStale,
    isResting: isRestingForReadiness,
    onResetIncompleteBeforeStart: resetInProgressRep,
  });

  // Managed Workout Session Hook (STEP 6.1.5) — free-tracking preserved when idle
  // Readiness blocks rep/hold ingestion during camera setup, countdown, or recovery
  const workout = useWorkoutSession({
    exerciseOutput,
    trackerGeneration,
    getTrackerGeneration,
    isStale: diagnostics.isStale || readiness.isCountingBlocked,
    isReadinessConfirmed: !readiness.isCountingBlocked,
    readinessRawState: readiness.isSetupOverlayVisible
      ? readiness.snapshot.rawState
      : undefined,
    onSyncTrackerToExercise: handleSyncTrackerToWorkoutExercise,
    onResetTrackerForSet: handleResetTrackerForSet,
    onSetTrackerSide: setActiveSide,
    accountId: activeAccountId,
  });

  useEffect(() => {
    setIsRestingForReadiness(workout.session?.status === 'RESTING');
  }, [workout.session?.status]);

  // Local User Profile & First-Launch Onboarding (STEP 7.2)
  const userProfile = useUserProfile({
    hasPendingWorkoutRecovery: workout.pendingRecovery !== null,
    accountId: activeAccountId,
  });

  // Authentication & Offline-First Cloud Sync (STEP 7.3 — optional, never blocks workouts)
  const isSessionProtectedForAuth =
    workout.isActiveSet || readiness.isSetupOverlayVisible;
  const auth = useAuth({
    isSessionProtected: isSessionProtectedForAuth,
  });

  // Keep local profile & workout storage namespaces synced to active account
  useEffect(() => {
    const nextId =
      auth.authState.mode === 'AUTHENTICATED' && auth.authState.user
        ? auth.authState.user.id
        : null;
    setActiveAccountId(nextId);
  }, [auth.authState.mode, auth.authState.user?.id]);
  const cloudSync = useCloudSync({
    authState: auth.authState,
    isSessionProtected: isSessionProtectedForAuth,
    getValidAccessToken: auth.getValidAccessToken,
  });

  // Offline Personalized Recommendation Engine & Weekly Plan (STEP 7.4)
  const recommendations = useRecommendations({
    profile: userProfile.profile,
    history: workout.history,
    accountId: activeAccountId,
    isSessionProtected: isSessionProtectedForAuth,
  });

  // Goal-Based Multi-Week Training Programs & Interactive Calendar (STEP 7.10.1)
  const trainingPrograms = useTrainingPrograms({
    accountId: activeAccountId,
    history: workout.history,
    recovery: recommendations.result.recovery,
  });

  // Offline Contextual Rule-Based Fitness Coach (STEP 7.6)
  const coach = useFitnessCoach({
    accountId: activeAccountId,
    profile: userProfile.profile,
    recommendation: recommendations.result,
    history: workout.history,
    feedbackHistory: recommendations.feedbackHistory,
    targetDaysPerWeek: recommendations.preferences.daysPerWeek,
  });

  // Offline Gamification, Achievements & Weekly Challenges (STEP 7.7)
  const gamification = useGamification({
    accountId: activeAccountId,
    history: workout.history,
    recommendation: recommendations.result,
    feedbackHistory: recommendations.feedbackHistory,
    targetDaysPerWeek: recommendations.preferences.daysPerWeek,
    isSessionProtected: isSessionProtectedForAuth,
  });

  // Subscription & Entitlement Architecture (STEP 7.9 — enforcement disabled by default)
  const subscription = useSubscription({
    accountId: activeAccountId,
    isSessionProtected: isSessionProtectedForAuth,
    hasPendingWorkoutRecovery: workout.pendingRecovery !== null,
  });

  // Account-Isolated Local Notifications & Reminders (STEP 7.8 — disabled by default)
  const notifications = useNotifications({
    accountId: activeAccountId,
    weeklyPlan: recommendations.result.weeklyPlan,
    completedWorkouts: workout.history,
    recovery: recommendations.result.recovery,
    currentWeekGoalMet:
      recommendations.result.weeklyPlan.completedCount >=
      recommendations.result.weeklyPlan.daysPerWeek,
    isSessionProtected: isSessionProtectedForAuth,
    hasPendingWorkoutRecovery: workout.pendingRecovery !== null,
    onNavigateFromNotification: (targetTab) => {
      if (targetTab === 'WORKOUTS') setActiveTab(AppTab.WORKOUTS);
      else if (targetTab === 'PROGRESS') setActiveTab(AppTab.PROGRESS);
      else setActiveTab(AppTab.HOME);
    },
  });

  const activeLiveCue = useMemo(
    () =>
      activeTab === AppTab.AI_TRAINER
        ? coach.evaluateLiveCue({
            nowMs: Date.now(),
            isTracking,
            isStale: diagnostics.isStale,
            reliabilityLevel: exerciseOutput.reliability.level,
            isResting: workout.session?.status === 'RESTING',
            repJustCompleted: exerciseOutput.repetition.repJustCompleted,
          })
        : null,
    [
      activeTab,
      coach.evaluateLiveCue,
      isTracking,
      diagnostics.isStale,
      exerciseOutput.reliability.level,
      exerciseOutput.repetition.repJustCompleted,
      workout.session?.status,
    ],
  );

  // Auto-open password reset modal ONLY when not in an active set or camera setup
  useEffect(() => {
    if (auth.pendingRecoveryToken && !isSessionProtectedForAuth) {
      setAuthModalView('RESET_PASSWORD');
      setShowAuthModal(true);
    }
  }, [auth.pendingRecoveryToken, isSessionProtectedForAuth]);

  // Queue newly saved completed workouts for background cloud sync (non-blocking)
  const lastSyncedWorkoutIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newest = workout.history[0];
    if (
      newest &&
      workout.saveStatus === 'saved' &&
      lastSyncedWorkoutIdRef.current !== newest.id
    ) {
      lastSyncedWorkoutIdRef.current = newest.id;
      void cloudSync.syncWorkoutCompleted(newest);
    }
  }, [workout.history, workout.saveStatus, cloudSync.syncWorkoutCompleted]);

  // Real-Time Voice Feedback Infrastructure (STEP 6.1.7)
  const voice = useVoiceFeedback({
    exerciseId,
    trackerGeneration,
    selectedSide: activeSide,
    exerciseOutput,
    isPersonDetected: isTracking,
    isStale: diagnostics.isStale,
    workoutSession: workout.session,
  });

  // Sync ref for exercise-selection voice guidance & auto-enable voice on AI Trainer
  voiceSpeakGuidanceRef.current = voice.speakGuidance;
  const userManuallyMutedVoiceRef = useRef<boolean>(false);
  const lastPositioningVoiceMsRef = useRef<number>(0);
  const lastSpokenReadinessStateRef = useRef<string | null>(null);

  // Auto-enable voice coaching when entering AI Trainer (unless user explicitly muted)
  useEffect(() => {
    if (
      activeTab === AppTab.AI_TRAINER &&
      !userManuallyMutedVoiceRef.current &&
      !voice.settings.enabled
    ) {
      voice.updateSettings({
        enabled: true,
        repetitionAnnouncementMode: 'EVERY_REP',
      });
    }
  }, [activeTab, voice.settings.enabled, voice.updateSettings]);

  // Pre-start voice positioning coach: guides the user when pose is NOT detected or
  // incomplete, and announces ONCE when pose is locked and ready to start (never
  // repeating on brief READY -> STABILIZING -> READY flickers so the mic stays clear).
  const lastReadyAnnouncedMsRef = useRef<number>(0);
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER) {
      wasPoseReadyRef.current = false;
      lastSpokenReadinessStateRef.current = null;
      lastReadyAnnouncedMsRef.current = 0;
      setHasUserStartedTracking(false);
      return undefined;
    }
    if (hasUserStartedTracking) {
      return undefined;
    }

    const rState = readiness.snapshot.state;
    const isNowReady = readiness.snapshot.isReady;

    if (isNowReady) {
      const now = Date.now();
      const cooldownDone = now - lastReadyAnnouncedMsRef.current >= 15000;
      if (!wasPoseReadyRef.current && cooldownDone) {
        wasPoseReadyRef.current = true;
        lastSpokenReadinessStateRef.current = 'READY';
        lastPositioningVoiceMsRef.current = now;
        lastReadyAnnouncedMsRef.current = now;
        scheduleVoiceGuidance('Pose ready. Tap or say Start.', 150);
      }
      return undefined;
    }

    // Ignore brief STABILIZING / TRACKING_UNSTABLE flickers once already announced ready
    // so TTS never talks over the microphone while waiting for the user to say "Start".
    if (
      wasPoseReadyRef.current &&
      (rState === 'STABILIZING' || rState === 'TRACKING_UNSTABLE')
    ) {
      return undefined;
    }

    if (!isNowReady) {
      wasPoseReadyRef.current = false;
      const timer = setTimeout(() => {
        const now = Date.now();
        const stateChanged = lastSpokenReadinessStateRef.current !== rState;
        const cooldownElapsed = now - lastPositioningVoiceMsRef.current >= 6500;
        if (!stateChanged && !cooldownElapsed) {
          return;
        }
        lastSpokenReadinessStateRef.current = rState;
        lastPositioningVoiceMsRef.current = now;

        let guidanceText =
          'Pose not identified clearly. Please keep your body clearly visible inside the screen until the green ready sign appears.';
        if (rState === 'NO_PERSON_DETECTED') {
          guidanceText =
            'Pose not detected. Please step clearly into the screen until the green ready sign appears.';
        } else if (rState === 'REQUIRED_LANDMARKS_MISSING') {
          guidanceText =
            'Pose not identified clearly. Step back so your body is clearly visible until the green ready sign appears.';
        } else if (rState === 'BODY_FRAMING_INSUFFICIENT') {
          guidanceText =
            'Move slightly further from the camera so your full body is visible until the green ready sign appears.';
        } else if (rState === 'CAMERA_VIEW_UNSUITABLE') {
          guidanceText = `${activeCameraProfile?.viewInstruction ?? 'Adjust your body angle.'} Hold until the green ready sign appears.`;
        } else if (rState === 'TRACKING_UNSTABLE') {
          guidanceText =
            'Hold steady in clear lighting until the green ready sign appears.';
        } else if (rState === 'STABILIZING') {
          guidanceText = 'Almost ready. Hold steady for the green sign.';
        }

        voice.speakGuidance(guidanceText);
      }, 1000);
      return () => clearTimeout(timer);
    }

    return undefined;
  }, [
    activeTab,
    hasUserStartedTracking,
    readiness.snapshot.state,
    readiness.snapshot.isReady,
    activeCameraProfile?.viewInstruction,
    voice.speakGuidance,
    scheduleVoiceGuidance,
  ]);

  const handleConfirmStartExercise = useCallback(() => {
    setHasUserStartedTracking(true);
    lastSpokenRepRef.current = 0;
    lastSpokenHoldMilestoneRef.current = 0;
    wasOutOfFrameRef.current = false;
    announcedTargetCompleteRef.current = false;
    resetReps();
    if (
      workout.isWorkoutActive &&
      workout.session?.status === 'READY'
    ) {
      workout.startSet();
    }
    if (!voice.settings.enabled) {
      voice.updateSettings({ enabled: true, repetitionAnnouncementMode: 'EVERY_REP' });
    }
    const libEntry = getExerciseLibraryEntry(exerciseId);
    const howTo = libEntry?.instructions?.[0] ?? '';
    const isPlank = exerciseId === ExerciseId.PLANK;
    const targetVal =
      workout.isWorkoutActive && workout.session?.activeSet
        ? isPlank
          ? workout.session.activeSet.targetHoldDurationSec ?? freeTargetHoldSec
          : workout.session.activeSet.targetReps
        : isPlank
          ? freeTargetHoldSec
          : freeTargetReps;
    const startSpeech = libEntry
      ? `Starting ${libEntry.name}. Target ${
          isPlank ? `${targetVal} seconds` : `${targetVal} reps`
        }. ${howTo} Begin now.`
      : 'Starting exercise. Begin now.';
    // Delay 450ms so Android SpeechRecognizer releases audio focus and resetReps()
    // trackerGeneration update does not cancel TTS.
    scheduleVoiceGuidance(startSpeech, 450);
  }, [
    resetReps,
    workout,
    voice,
    exerciseId,
    freeTargetHoldSec,
    freeTargetReps,
    scheduleVoiceGuidance,
  ]);

  // Announce every completed repetition (with remaining count) after user starts
  const lastSpokenRepRef = useRef<number>(0);
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER || !hasUserStartedTracking) {
      lastSpokenRepRef.current = 0;
      return;
    }
    const reps = exerciseOutput.repetition.reps;
    if (reps > lastSpokenRepRef.current) {
      lastSpokenRepRef.current = reps;
      const isPlank = exerciseId === ExerciseId.PLANK;
      const target =
        workout.isWorkoutActive && workout.session?.activeSet
          ? isPlank
            ? workout.session.activeSet.targetHoldDurationSec ?? freeTargetHoldSec
            : workout.session.activeSet.targetReps
          : isPlank
            ? freeTargetHoldSec
            : freeTargetReps;
      const remaining = Math.max(0, target - reps);
      if (remaining === 0) {
        // Target completion effect will announce completion
        return;
      }
      if (remaining === 1) {
        voice.speakGuidance(`${reps}. One more to go!`);
      } else if (target >= 6 && reps === Math.floor(target / 2)) {
        voice.speakGuidance(`${reps}. Halfway there, ${remaining} left.`);
      } else {
        voice.speakGuidance(`${reps}. ${remaining} left.`);
      }
    } else if (reps < lastSpokenRepRef.current) {
      lastSpokenRepRef.current = reps;
    }
  }, [
    activeTab,
    hasUserStartedTracking,
    exerciseId,
    exerciseOutput.repetition.reps,
    workout.isWorkoutActive,
    workout.session?.activeSet,
    freeTargetHoldSec,
    freeTargetReps,
    voice.speakGuidance,
  ]);

  // Active-exercise live voice coaching for reliability issues (e.g. L/R overlap)
  // and incomplete repetitions (e.g. CURLING -> LOWERING without reaching peak).
  const prevActiveStageRef = useRef<string>('UNKNOWN');
  const lastActiveCoachVoiceMsRef = useRef<number>(0);
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER || !hasUserStartedTracking) {
      prevActiveStageRef.current = 'UNKNOWN';
      return;
    }

    const currStage = String(exerciseOutput.stage.stage);
    const prevStage = prevActiveStageRef.current;
    prevActiveStageRef.current = currStage;

    const now = Date.now();
    const canSpeak = now - lastActiveCoachVoiceMsRef.current >= 6000;

    // 1. Detect incomplete rep (reversed before reaching peak contraction / bottom)
    if (canSpeak) {
      if (
        exerciseId === ExerciseId.BICEP_CURL &&
        prevStage === 'CURLING' &&
        currStage === 'LOWERING'
      ) {
        lastActiveCoachVoiceMsRef.current = now;
        voice.speakGuidance(
          'Curl all the way up toward your shoulder for the rep to count.',
        );
        return;
      }
      if (
        exerciseId === ExerciseId.SQUAT &&
        prevStage === 'DESCENDING' &&
        currStage === 'ASCENDING'
      ) {
        lastActiveCoachVoiceMsRef.current = now;
        voice.speakGuidance(
          'Lower slightly deeper before standing up for the rep to count.',
        );
        return;
      }
      if (
        exerciseId === ExerciseId.PUSH_UP &&
        prevStage === 'DESCENDING' &&
        currStage === 'ASCENDING'
      ) {
        lastActiveCoachVoiceMsRef.current = now;
        voice.speakGuidance(
          'Lower your chest closer to the floor for the rep to count.',
        );
        return;
      }
    }

    // 2. Guide user immediately when joint reliability drops mid-rep
    if (
      canSpeak &&
      isTracking &&
      !diagnostics.isStale &&
      exerciseOutput.reliability.level === 'UNRELIABLE'
    ) {
      const reasonsJoined = exerciseOutput.reliability.reasons.join(' ').toLowerCase();
      lastActiveCoachVoiceMsRef.current = now;
      if (reasonsJoined.includes('overlap') || reasonsJoined.includes('occluded')) {
        voice.speakGuidance(
          'Turn slightly to a 45 degree angle so your arms do not overlap.',
        );
      } else if (reasonsJoined.includes('foreshortened')) {
        voice.speakGuidance(
          'Turn slightly sideways so your arm moves clearly across the screen.',
        );
      } else {
        voice.speakGuidance(
          'Keep your selected side clearly visible so every rep counts.',
        );
      }
    }
  }, [
    activeTab,
    hasUserStartedTracking,
    exerciseId,
    exerciseOutput.stage.stage,
    exerciseOutput.reliability.level,
    exerciseOutput.reliability.reasons,
    isTracking,
    diagnostics.isStale,
    voice.speakGuidance,
  ]);

  // Announce Plank hold duration every 10 seconds while active
  const lastSpokenHoldMilestoneRef = useRef<number>(0);
  useEffect(() => {
    if (
      activeTab !== AppTab.AI_TRAINER ||
      !hasUserStartedTracking ||
      exerciseId !== ExerciseId.PLANK
    ) {
      lastSpokenHoldMilestoneRef.current = 0;
      return;
    }
    const holdSec =
      (exerciseOutput.measurements as { holdDurationSec?: number })
        ?.holdDurationSec ?? 0;
    const milestone = Math.floor(holdSec / 10) * 10;
    if (milestone >= 10 && milestone > lastSpokenHoldMilestoneRef.current) {
      lastSpokenHoldMilestoneRef.current = milestone;
      voice.speakGuidance(`${milestone} seconds. Keep holding.`);
    }
  }, [activeTab, hasUserStartedTracking, exerciseId, exerciseOutput.measurements, voice.speakGuidance]);

  // Voice alerts when user goes out of camera frame or returns during active exercise
  const wasOutOfFrameRef = useRef<boolean>(false);
  const lastOutOfFrameAlertMsRef = useRef<number>(0);
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER || !hasUserStartedTracking) {
      wasOutOfFrameRef.current = false;
      return undefined;
    }

    const rState = readiness.snapshot.state;
    const completelyOut =
      !isTracking || diagnostics.isStale || rState === 'NO_PERSON_DETECTED';
    const partiallyOut =
      rState === 'REQUIRED_LANDMARKS_MISSING' ||
      rState === 'BODY_FRAMING_INSUFFICIENT';

    if (completelyOut || partiallyOut) {
      const timer = setTimeout(() => {
        const now = Date.now();
        wasOutOfFrameRef.current = true;
        if (now - lastOutOfFrameAlertMsRef.current >= 6000) {
          lastOutOfFrameAlertMsRef.current = now;
          voice.speakGuidance(
            completelyOut
              ? 'You are out of the camera frame. Please step back into view.'
              : 'Part of your body is out of frame. Please adjust your position.',
          );
        }
      }, 800);
      return () => clearTimeout(timer);
    }

    if (readiness.snapshot.isReady && wasOutOfFrameRef.current) {
      wasOutOfFrameRef.current = false;
      voice.speakGuidance('Pose detected again. Continue your exercise.');
    }

    return undefined;
  }, [
    activeTab,
    hasUserStartedTracking,
    isTracking,
    diagnostics.isStale,
    readiness.snapshot.state,
    readiness.snapshot.isReady,
    voice.speakGuidance,
  ]);

  // Compute active target & completion state (works in both guided workouts and free AI Trainer)
  const isPlankExercise = exerciseId === ExerciseId.PLANK;
  const activeTargetValue = workout.isWorkoutActive && workout.session?.activeSet
    ? isPlankExercise
      ? workout.session.activeSet.targetHoldDurationSec ?? freeTargetHoldSec
      : workout.session.activeSet.targetReps
    : isPlankExercise
      ? freeTargetHoldSec
      : freeTargetReps;
  const activeCurrentValue =
    !hasUserStartedTracking && !workout.isWorkoutActive
      ? 0
      : isPlankExercise
        ? (exerciseOutput.measurements as { holdDurationSec?: number })
            ?.holdDurationSec ?? 0
        : exerciseOutput.repetition.reps;
  const isTargetCompleted =
    (hasUserStartedTracking || workout.isActiveSet) &&
    activeTargetValue > 0 &&
    activeCurrentValue >= activeTargetValue;

  const activeRemainingValue = Math.max(0, activeTargetValue - activeCurrentValue);
  const activeStageStr = String(exerciseOutput.stage.stage);
  const activeLibraryEntry = useMemo(
    () => getExerciseLibraryEntry(exerciseId),
    [exerciseId],
  );
  const activePrimaryAngleDeg = useMemo<number | null>(() => {
    const m = exerciseOutput.measurements as Record<string, unknown> | null | undefined;
    if (m) {
      for (const key of [
        'activeElbowAngle',
        'activeKneeAngle',
        'kneeAngle',
        'elbowAngle',
        'hipAngle',
        'shoulderAngle',
        'armElevationAngle',
      ]) {
        const v = m[key];
        if (typeof v === 'number' && Number.isFinite(v)) {
          return Math.round(v);
        }
      }
    }
    const firstValid = measurements.find((item) => item.smoothedAngle !== null);
    return firstValid && firstValid.smoothedAngle !== null
      ? Math.round(firstValid.smoothedAngle)
      : null;
  }, [exerciseOutput.measurements, measurements]);

  const activeStepGuideText = useMemo<string>(() => {
    if (exerciseOutput.reliability.level === 'UNRELIABLE') {
      const reasonsJoined = exerciseOutput.reliability.reasons.join(' ').toLowerCase();
      if (reasonsJoined.includes('overlap') || reasonsJoined.includes('occluded')) {
        return 'Arms overlapping — turn slightly to a 45° angle so your arm stays visible.';
      }
      if (reasonsJoined.includes('foreshortened')) {
        return 'Turn slightly sideways so your joint angle stays clearly visible.';
      }
      return 'Keep your selected side clearly visible in good lighting.';
    }
    if (exerciseId === ExerciseId.BICEP_CURL) {
      if (activeStageStr === 'EXTENDED') return 'Arm straight — curl all the way up toward your shoulder.';
      if (activeStageStr === 'CURLING') return 'Keep curling up until fully bent.';
      if (activeStageStr === 'CONTRACTED') return 'Top reached! Now lower your arm all the way down.';
      if (activeStageStr === 'LOWERING') return 'Keep lowering until your arm is fully straight.';
      return `Keep your ${activeSide === 'RIGHT' ? 'right' : 'left'} arm sideways and clearly visible.`;
    }
    if (exerciseId === ExerciseId.SQUAT) {
      if (activeStageStr === 'STANDING') return 'Stand tall — bend knees and lower into a squat.';
      if (activeStageStr === 'DESCENDING') return 'Keep lowering smoothly.';
      if (activeStageStr === 'BOTTOM') return 'Good depth! Push back up to standing.';
      if (activeStageStr === 'ASCENDING') return 'Stand all the way back up to count the rep.';
      return 'Keep your full body visible in frame.';
    }
    if (exerciseId === ExerciseId.PUSH_UP) {
      if (activeStageStr === 'TOP') return 'Plank straight — lower your chest toward the floor.';
      if (activeStageStr === 'DESCENDING') return 'Keep lowering with control.';
      if (activeStageStr === 'BOTTOM') return 'Push all the way back up.';
      if (activeStageStr === 'ASCENDING') return 'Extend your arms fully to count the rep.';
      return 'Keep your full side profile visible on the floor.';
    }
    if (exerciseId === ExerciseId.PLANK) {
      if (activeStageStr === 'HOLDING') return 'Great hold — keep your body straight and steady.';
      return 'Get into forearm plank position with full side profile visible.';
    }
    return activeLibraryEntry?.instructions?.[0] ?? 'Follow smooth full range of motion for each rep.';
  }, [
    exerciseId,
    activeStageStr,
    activeSide,
    activeLibraryEntry,
    exerciseOutput.reliability.level,
    exerciseOutput.reliability.reasons,
  ]);

  // Announce once when user finishes all target reps / hold duration
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER) {
      announcedTargetCompleteRef.current = false;
      return;
    }
    if (isTargetCompleted && !announcedTargetCompleteRef.current) {
      announcedTargetCompleteRef.current = true;
      scheduleVoiceGuidance(
        'Target completed! Great job. Tap Completed or Next to continue.',
        300,
      );
    } else if (!isTargetCompleted) {
      announcedTargetCompleteRef.current = false;
    }
  }, [activeTab, isTargetCompleted, scheduleVoiceGuidance]);

  const handleCompleteCurrentExercise = useCallback(() => {
    if (workout.isWorkoutActive && workout.isActiveSet) {
      workout.completeSet();
    }
    setHasUserStartedTracking(false);
    announcedTargetCompleteRef.current = false;
    resetReps();
    voice.speakGuidance('Exercise completed.');
  }, [workout, resetReps, voice]);

  const handleNextExerciseFromTrainer = useCallback(() => {
    if (workout.isWorkoutActive) {
      if (workout.isActiveSet) {
        workout.completeSet();
      }
      workout.moveToNextExercise();
      setHasUserStartedTracking(false);
      announcedTargetCompleteRef.current = false;
      return;
    }
    const idx = availableExercises.findIndex((e) => e.id === exerciseId);
    const nextDef =
      availableExercises.length > 0
        ? availableExercises[(idx + 1) % availableExercises.length]
        : null;
    if (nextDef) {
      handleSelectExercise(nextDef.id);
    }
  }, [workout, availableExercises, exerciseId, handleSelectExercise]);

  // Keep READY sticky for 2.5s before Start so brief 1-frame STABILIZING flickers
  // never hide the START button or abort Android SpeechRecognizer mid-sentence.
  const [isReadySticky, setIsReadySticky] = useState<boolean>(false);
  const readyStickyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER || hasUserStartedTracking) {
      if (readyStickyTimerRef.current) {
        clearTimeout(readyStickyTimerRef.current);
        readyStickyTimerRef.current = null;
      }
      setIsReadySticky(false);
      return undefined;
    }
    if (readiness.snapshot.isReady) {
      if (readyStickyTimerRef.current) {
        clearTimeout(readyStickyTimerRef.current);
        readyStickyTimerRef.current = null;
      }
      setIsReadySticky(true);
      return undefined;
    }
    if (isReadySticky && !readyStickyTimerRef.current) {
      readyStickyTimerRef.current = setTimeout(() => {
        readyStickyTimerRef.current = null;
        setIsReadySticky(false);
      }, 2500);
    }
    return undefined;
  }, [activeTab, hasUserStartedTracking, readiness.snapshot.isReady, isReadySticky]);

  useEffect(() => {
    return () => {
      if (readyStickyTimerRef.current) {
        clearTimeout(readyStickyTimerRef.current);
      }
    };
  }, []);

  const canStartNow = readiness.snapshot.isReady || isReadySticky;

  // Listen for spoken "start" / "begin" / "go" / "ready" once green READY sign is active
  const voiceStart = useVoiceStartCommand({
    shouldListen:
      activeTab === AppTab.AI_TRAINER &&
      canStartNow &&
      !hasUserStartedTracking &&
      !readiness.isSetupOverlayVisible,
    // Wait briefly for "Pose ready. Tap or say Start." TTS to finish so speaker audio
    // does not trigger speechstart and drown out the user's voice.
    startDelayMs: 1400,
    onStartCommand: handleConfirmStartExercise,
  });

  // Dev-only Metro terminal diagnostics for live tracking/readiness/voice-start debugging
  const lastDebugLogMsRef = useRef<number>(0);
  const lastDebugSignatureRef = useRef<string>('');
  useEffect(() => {
    if (!__DEV__ || activeTab !== AppTab.AI_TRAINER) return;
    const sig = [
      exerciseId,
      isTracking,
      diagnostics.isStale,
      readiness.snapshot.state,
      readiness.snapshot.isReady,
      exerciseOutput.reliability.level,
      exerciseOutput.stage.stage,
      exerciseOutput.repetition.reps,
      hasUserStartedTracking,
      voiceStart.isSupported,
      voiceStart.isListening,
      voiceStart.permissionDenied,
    ].join('|');
    const now = Date.now();
    if (
      sig !== lastDebugSignatureRef.current ||
      now - lastDebugLogMsRef.current >= 2500
    ) {
      lastDebugSignatureRef.current = sig;
      lastDebugLogMsRef.current = now;
      console.log(
        `[AI_TRAINER] ex=${exerciseId} tracking=${isTracking} stale=${diagnostics.isStale} ` +
          `readiness=${readiness.snapshot.state}(ready=${readiness.snapshot.isReady}) ` +
          `trackerRel=${exerciseOutput.reliability.level}(${exerciseOutput.reliability.reasons.join(',')}) ` +
          `stage=${exerciseOutput.stage.stage} angle=${activePrimaryAngleDeg ?? '--'}deg ` +
          `reps=${exerciseOutput.repetition.reps} started=${hasUserStartedTracking} ` +
          `voiceStart(supported=${voiceStart.isSupported},listening=${voiceStart.isListening},denied=${voiceStart.permissionDenied})`,
      );
    }
  }, [
    activeTab,
    exerciseId,
    isTracking,
    diagnostics.isStale,
    readiness.snapshot.state,
    readiness.snapshot.isReady,
    readiness.snapshot.instruction,
    exerciseOutput.reliability.level,
    exerciseOutput.stage.stage,
    exerciseOutput.repetition.reps,
    hasUserStartedTracking,
    voiceStart.isSupported,
    voiceStart.isListening,
    voiceStart.permissionDenied,
  ]);

  // Opt-in Research Dataset Collector (STEP 6.2.1 — disabled by default)
  const dataset = useDatasetCollector({
    landmarks,
    frameDimensions,
    measurements,
    isPersonDetected: isTracking,
    isStale: diagnostics.isStale,
    cameraPosition,
    isWorkoutActive: workout.isWorkoutActive,
    diagnosticTrackerStage: exerciseOutput.stage.stage,
  });

  const personalizedCoach = usePersonalizedCoach({
    accountId: auth.authState.user?.id ?? null,
    entitlement: subscription.entitlement,
    monetizationEnforcementEnabled:
      subscription.config.monetizationEnforcementEnabled,
  });

  // Trigger non-blocking between-set AI coaching when a set completes
  const lastCoachedSetEventIdRef = useRef<string | null>(null);
  useEffect(() => {
    const evt = workout.lastWorkoutEvent;
    if (!evt || evt.type !== 'SET_COMPLETED') return;
    const eventKey = `${evt.timestampMs}_${evt.setId}`;
    if (lastCoachedSetEventIdRef.current === eventKey) return;
    lastCoachedSetEventIdRef.current = eventKey;

    const completedSetNumber =
      (workout.session?.exercises.find((e) => e.exerciseId === exerciseId)
        ?.completedSets.length ?? 1);
    const payload = buildBetweenSetSummaryPayload({
      exercise: exerciseId,
      setNumber: completedSetNumber,
      targetReps: evt.targetReps,
      completedReps: evt.actualReps,
      trackingConfidence:
        isTracking && !diagnostics.isStale ? 'high' : 'moderate',
      coachId: personalizedCoach.preferences.coachId,
      style: personalizedCoach.preferences.coachingStyle,
      language: personalizedCoach.preferences.language,
    });
    void personalizedCoach.requestBetweenSetCoaching(
      payload,
      workout.session?.id ?? null,
      true,
    );
  }, [
    workout.lastWorkoutEvent,
    workout.session?.id,
    workout.session?.exercises,
    exerciseId,
    isTracking,
    diagnostics.isStale,
    personalizedCoach,
  ]);

  // Real-Time Generic Exercise Feedback Engine Hook (STEP 6.1.6)
  const feedback = useExerciseFeedback({
    exerciseId,
    trackerGeneration,
    output: exerciseOutput,
    isPersonDetected: isTracking,
    isStale: diagnostics.isStale,
    selectedSide: activeSide,
    workoutSession: workout.session,
    lastWorkoutEvent: workout.lastWorkoutEvent,
    deliveryChannels: voice.deliveryChannels,
  });

  const handleSideSelection = useCallback(
    (side: AnatomicalSide) => {
      if (workout.isWorkoutActive) {
        workout.updateActiveExerciseSide(side);
      } else {
        setActiveSide(side);
      }
    },
    [workout, setActiveSide]
  );

  const handleStartRecording = useCallback(() => {
    const actualView =
      torsoResult?.cameraView === 'FRONT'
        ? 'FRONT'
        : torsoResult?.cameraView === 'THREE_QUARTER'
        ? 'THREE_QUARTER'
        : 'SIDE';
    recorderRef.current.startRecording(`session_${Date.now()}`, actualView);
    setIsRecording(true);
    setRecordedCount(0);
  }, [torsoResult?.cameraView]);

  const handleStopRecording = useCallback(() => {
    recorderRef.current.stopRecording();
    setIsRecording(false);
    const count = recorderRef.current.getObservationCount();
    setRecordedCount(count);
  }, []);

  const handleExportCSV = useCallback(async () => {
    const csv = recorderRef.current.exportAsCSV();
    console.log('[TORSO_OBSERVATION_EXPORT_CSV]\n' + csv);
    try {
      await Share.share({
        title: 'Torso Validation Observations (CSV)',
        message: csv,
      });
    } catch (e) {
      console.warn('Share error:', e);
    }
  }, []);

  const handleExportJSON = useCallback(async () => {
    const json = recorderRef.current.exportAsJSON();
    console.log('[TORSO_OBSERVATION_EXPORT_JSON]\n' + json);
    try {
      await Share.share({
        title: 'Torso Validation Observations (JSON)',
        message: json,
      });
    } catch (e) {
      console.warn('Share error:', e);
    }
  }, []);

  // Sync camera device updates with MediaPipe frame processor ONLY when device actually changes
  const cameraDeviceChangeRef = useRef(cameraDeviceChangeHandler);
  cameraDeviceChangeRef.current = cameraDeviceChangeHandler;
  useEffect(() => {
    if (device) {
      cameraDeviceChangeRef.current(device);
    }
  }, [device]);

  // Reset camera-initialized flag whenever leaving AI Trainer or switching camera
  useEffect(() => {
    if (activeTab !== AppTab.AI_TRAINER) {
      setIsCameraInitialized(false);
    }
  }, [activeTab]);

  // Pause camera preview and reset active tracking sequence when app is backgrounded
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
      const active = status === 'active';
      setIsActive(active);
      if (!active) {
        resetPose();
        resetSmoother();
        resetInProgressRep();
      }
    });
    return () => subscription.remove();
  }, [resetPose, resetSmoother, resetInProgressRep]);

  // Request camera permission ONLY when the user enters AI Trainer (never during onboarding)
  useEffect(() => {
    if (!userProfile.showOnboarding && activeTab === AppTab.AI_TRAINER && !hasPermission) {
      requestPermission();
    }
  }, [userProfile.showOnboarding, activeTab, hasPermission, requestPermission]);

  const isSessionProtected =
    workout.isActiveSet || readiness.isSetupOverlayVisible;

  const handleSelectTab = useCallback(
    (targetTab: AppTab) => {
      const transition = evaluateTabTransition(
        activeTab,
        targetTab,
        isSessionProtected,
      );
      if (!transition.allowed) {
        setNavNotice(transition.blockedReason ?? null);
        return;
      }
      setNavNotice(null);
      if (activeTab === AppTab.AI_TRAINER && targetTab !== AppTab.AI_TRAINER) {
        resetPose();
        resetSmoother();
        resetInProgressRep();
      }
      setActiveTab(transition.nextTab);
    },
    [
      activeTab,
      isSessionProtected,
      resetPose,
      resetSmoother,
      resetInProgressRep,
    ],
  );

  // Android hardware back-button handling with active-set & readiness protection
  useEffect(() => {
    if (userProfile.showOnboarding) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const back = resolveAndroidBackAction(activeTab, isSessionProtected);
      if (back.blockedReason) {
        setNavNotice(back.blockedReason);
      } else {
        setNavNotice(null);
        if (back.nextTab !== activeTab) {
          setActiveTab(back.nextTab);
        }
      }
      return back.handled;
    });
    return () => sub.remove();
  }, [userProfile.showOnboarding, activeTab, isSessionProtected]);

  const handleLaunchProgramToTrainer = useCallback(
    (options: CreateWorkoutOptions) => {
      workout.startNewWorkout({
        ...options,
        exercises: options.exercises
          ? recommendations.applyAcceptedProgressions(options.exercises)
          : undefined,
      });
      setNavNotice(null);
      setActiveTab(AppTab.AI_TRAINER);
    },
    [workout, recommendations.applyAcceptedProgressions],
  );

  const handleTrackExerciseFromLibrary = useCallback(
    (targetExerciseId: ExerciseTypeId) => {
      handleSelectExercise(targetExerciseId);
      setNavNotice(null);
      setActiveTab(AppTab.AI_TRAINER);
    },
    [handleSelectExercise],
  );

  const handleExecuteCoachAction = useCallback(
    (action: CoachAction) => {
      if (isSessionProtectedForAuth) return;
      setShowCoachModal(false);
      if (
        action.type === CoachActionType.OPEN_RECOMMENDED_WORKOUT &&
        action.programId
      ) {
        const prog = INITIAL_WORKOUT_PROGRAMS.find(
          (p) => p.id === action.programId,
        );
        if (prog) {
          handleLaunchProgramToTrainer({
            name: prog.name,
            programId: prog.id,
            programName: prog.name,
            exercises: programToExerciseConfigurations(prog),
          });
        }
      } else if (action.type === CoachActionType.OPEN_WEEKLY_PLAN) {
        handleSelectTab(AppTab.WORKOUTS);
      } else if (action.type === CoachActionType.OPEN_PROGRESS) {
        handleSelectTab(AppTab.PROGRESS);
      } else if (action.type === CoachActionType.OPEN_PROFILE_PREFERENCES) {
        handleSelectTab(AppTab.PROFILE);
      } else if (
        action.type === CoachActionType.OPEN_EXERCISE_GUIDANCE &&
        action.exerciseId
      ) {
        handleTrackExerciseFromLibrary(action.exerciseId);
      } else if (
        action.type === CoachActionType.REVIEW_PROGRESSION_SUGGESTION &&
        action.progressionId
      ) {
        void recommendations.acceptProgression(action.progressionId);
      } else if (
        action.type === CoachActionType.REQUEST_ALTERNATIVE_WORKOUT &&
        recommendations.result.todayRecommendation
      ) {
        void recommendations.dismissProgram(
          recommendations.result.todayRecommendation.program.id,
        );
      }
    },
    [
      isSessionProtectedForAuth,
      handleLaunchProgramToTrainer,
      handleSelectTab,
      handleTrackExerciseFromLibrary,
      recommendations,
    ],
  );

  const cameraIsActive =
    !userProfile.showOnboarding &&
    shouldActivateCamera({
      activeTab,
      isAppForeground: isActive,
      hasCameraPermission: hasPermission,
    });

  // Switch between front and back camera and reset active tracking state
  const toggleCameraPosition = useCallback(() => {
    resetPose();
    resetSmoother();
    resetInProgressRep();
    feedback.resetForCameraSwitch();
    voice.cancelForCameraSwitch();
    setCameraPosition((prev) => (prev === 'front' ? 'back' : 'front'));
  }, [
    resetPose,
    resetSmoother,
    resetInProgressRep,
    feedback.resetForCameraSwitch,
    voice.cancelForCameraSwitch,
  ]);

  // Capture preview layout dimensions for coordinate transformation
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      setViewDimensions({ width, height });
      cameraViewLayoutChangeHandler(event);
    },
    [cameraViewLayoutChangeHandler]
  );

  const activeAnglesCount = measurements.filter((m) => m.smoothedAngle !== null).length;

  const renderAITrainerContent = () => {
    if (!hasPermission) {
      return (
        <SafeAreaView style={styles.fallbackContainer}>
          <StatusBar barStyle="light-content" backgroundColor="#0D0F12" />
          <View style={styles.fallbackCard}>
            <Text style={styles.fallbackIcon}>📷</Text>
            <Text style={styles.fallbackTitle}>Camera Permission Required</Text>
            <Text style={styles.fallbackDescription}>
              fitnessVision requires camera access only when using AI Trainer to track workout movements on-device.
            </Text>

            <TouchableOpacity
              style={styles.actionButton}
              onPress={requestPermission}
              activeOpacity={0.8}
            >
              <Text style={styles.actionButtonText}>Grant Camera Permission</Text>
            </TouchableOpacity>

            <Text style={styles.hintText}>
              If previously denied with "Don't ask again", enable camera access in:
              {'\n'}Settings &gt; Apps &gt; fitnessVision &gt; Permissions
            </Text>
          </View>
        </SafeAreaView>
      );
    }

    if (device == null) {
      return (
        <SafeAreaView style={styles.fallbackContainer}>
          <StatusBar barStyle="light-content" backgroundColor="#0D0F12" />
          <View style={styles.fallbackCard}>
            <Text style={styles.fallbackIcon}>⚠️</Text>
            <Text style={styles.fallbackTitle}>Camera Unavailable</Text>
            <Text style={styles.fallbackDescription}>
              No {cameraPosition} camera was detected on this device.
            </Text>

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={toggleCameraPosition}
              activeOpacity={0.8}
            >
              <Text style={styles.secondaryButtonText}>
                Try {cameraPosition === 'front' ? 'Back' : 'Front'} Camera
              </Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      );
    }

    return (
      <View style={styles.container} onLayout={handleLayout}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

        {/* Fullscreen Camera Preview — mounted & active ONLY on AI Trainer tab */}
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          pixelFormat="rgb"
          isActive={cameraIsActive}
          frameProcessor={
            cameraIsActive && isCameraInitialized ? frameProcessor : undefined
          }
          onInitialized={() => setIsCameraInitialized(true)}
          onOutputOrientationChanged={cameraOrientationChangedHandler}
          onError={(err) => {
            console.warn('[Camera] Native camera error:', err.message);
          }}
          resizeMode="cover"
        />

        {/* Toggleable MediaPipe Skeleton SVG Overlay */}
        {showSkeletonOverlay ? (
          <PoseSkeletonOverlay
            landmarks={landmarks}
            viewDimensions={viewDimensions}
            frameDimensions={frameDimensions}
            isMirrored={cameraPosition === 'front'}
            minVisibility={0.5}
            minPresence={0.5}
          />
        ) : null}

        {/* Toggleable 2D Joint Angles Overlay */}
        {showAngleLabels ? (
          <PoseAngleLabelsOverlay
            measurements={measurements}
            viewDimensions={viewDimensions}
            frameDimensions={frameDimensions}
            isMirrored={cameraPosition === 'front'}
          />
        ) : null}

        {/* Pre-Exercise Camera Setup & Readiness Overlay (STEP 6.3.4) */}
        <ExerciseReadinessOverlay
          visible={readiness.isSetupOverlayVisible}
          snapshot={readiness.snapshot}
          phase={readiness.phase}
          countdownRemainingSec={readiness.countdownRemainingSec}
          onStartNow={readiness.startExerciseNow}
          onStartCountdown={() => readiness.startWithCountdown(3)}
          onRetry={readiness.retrySetup}
          onCancel={readiness.cancelSetup}
        />

        {/* Minimalist Floating HUD — keeps ~80% of camera preview unobstructed */}
        <SafeAreaView style={styles.overlayContainer} pointerEvents="box-none">
          {/* Top Bar: Slim single row */}
          <View style={styles.topStack} pointerEvents="box-none">
            <View style={styles.header}>
              <TouchableOpacity
                style={styles.exerciseTriggerPill}
                onPress={() => {
                  if (!workout.isWorkoutActive) {
                    setShowExercisePicker((prev) => !prev);
                  }
                }}
                activeOpacity={workout.isWorkoutActive ? 1 : 0.8}
                accessibilityRole="button"
                accessibilityLabel={`Active exercise: ${activeDefinition?.displayName ?? 'Exercise'}. Tap to switch exercise.`}
              >
                <View
                  style={[
                    styles.statusDotSmall,
                    isTracking && !diagnostics.isStale
                      ? styles.statusTracking
                      : styles.statusSearching,
                  ]}
                />
                <Text style={styles.exerciseTriggerText} numberOfLines={1}>
                  {activeDefinition?.displayName ?? 'Exercise'}
                  {!workout.isWorkoutActive
                    ? showExercisePicker
                      ? ' ▴'
                      : ' ▾'
                    : ''}
                </Text>
              </TouchableOpacity>

              <View style={styles.headerActions}>
                <TouchableOpacity
                  style={styles.headerActionBtn}
                  onPress={readiness.beginSetup}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Camera positioning setup"
                >
                  <FitnessVisionIcon name="setup" size="sm" color="#F5F7FA" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.headerActionBtn,
                    showSkeletonOverlay && styles.headerActionBtnActive,
                  ]}
                  onPress={() => setShowSkeletonOverlay((prev) => !prev)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showSkeletonOverlay
                      ? 'Hide pose skeleton overlay'
                      : 'Show pose skeleton overlay'
                  }
                >
                  <FitnessVisionIcon
                    name="skeleton"
                    size="sm"
                    color={showSkeletonOverlay ? '#C4FF2E' : '#A8B3C2'}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.headerActionBtn,
                    voice.settings.enabled && styles.headerActionBtnActive,
                  ]}
                  onPress={() => {
                    userManuallyMutedVoiceRef.current = voice.settings.enabled;
                    voice.toggleVoiceEnabled();
                  }}
                  onLongPress={() => setShowVoiceSettings(true)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={
                    voice.settings.enabled
                      ? 'Mute voice coaching'
                      : 'Enable voice coaching'
                  }
                >
                  <FitnessVisionIcon
                    name={voice.settings.enabled ? 'volume_on' : 'volume_off'}
                    size="sm"
                    color={voice.settings.enabled ? '#C4FF2E' : '#A8B3C2'}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerActionBtn}
                  onPress={toggleCameraPosition}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Switch to ${cameraPosition === 'front' ? 'back' : 'front'} camera`}
                >
                  <FitnessVisionIcon name="camera_flip" size="sm" color="#F5F7FA" />
                </TouchableOpacity>
                {typeof __DEV__ !== 'undefined' && __DEV__ ? (
                  <TouchableOpacity
                    style={styles.headerActionBtn}
                    onPress={() => setShowDevDiagnostics((prev) => !prev)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Toggle developer diagnostics"
                  >
                    <Text style={styles.headerActionText}>HUD</Text>
                  </TouchableOpacity>
                ) : null}
                {dataset.researchMode.enabled && !workout.isWorkoutActive ? (
                  <TouchableOpacity
                    style={styles.headerActionBtn}
                    onPress={() => setShowDatasetModal(true)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.headerActionText}>Data</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Collapsible Exercise Picker (only visible when tapped) */}
            {showExercisePicker && !workout.isWorkoutActive ? (
              <View style={styles.pickerDrawer}>
                <ExerciseSelector
                  options={selectorOptions}
                  onSelectExercise={(id) => {
                    handleSelectExercise(id);
                    setShowExercisePicker(false);
                  }}
                />
              </View>
            ) : null}

            {navNotice ? (
              <Text style={styles.errorText}>{navNotice}</Text>
            ) : null}

            {/* Slim Camera View + Pose Ready + Tap/Say Start Pill */}
            <View
              style={[
                styles.viewGuidePill,
                canStartNow && styles.viewGuidePillReady,
              ]}
            >
              <Text
                style={[
                  styles.viewGuideTag,
                  canStartNow && styles.viewGuideTagReady,
                ]}
              >
                {canStartNow
                  ? hasUserStartedTracking
                    ? 'ACTIVE'
                    : 'READY'
                  : hasUserStartedTracking
                    ? 'OUT OF FRAME'
                    : cameraViewBadgeLabel}
              </Text>
              {voiceStart.isListening && !hasUserStartedTracking ? (
                <FitnessVisionIcon name="mic" size="xs" color="#C4FF2E" />
              ) : null}
              <Text style={styles.viewGuideText} numberOfLines={1}>
                {canStartNow
                  ? hasUserStartedTracking
                    ? 'Pose clear — counting reps'
                    : voiceStart.isListening
                      ? 'Say "Start" or tap Start'
                      : 'Pose clear — tap Start to begin'
                  : hasUserStartedTracking
                    ? !isTracking || diagnostics.isStale
                      ? 'Out of camera frame — step back into view'
                      : 'Part of body out of frame — adjust position'
                    : voiceStart.isListening
                      ? `Listening · ${activeCameraProfile?.viewInstruction ?? 'Position in frame'}`
                      : activeCameraProfile?.viewInstruction ??
                        'Position yourself clearly in frame.'}
              </Text>
              {canStartNow && !hasUserStartedTracking ? (
                <TouchableOpacity
                  style={styles.readyStartBtn}
                  onPress={handleConfirmStartExercise}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Start exercise tracking"
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <FitnessVisionIcon name="play" size="xs" color="#0C1204" />
                    <Text style={styles.readyStartBtnText}>START</Text>
                  </View>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Single slim live status pill (never stack Coach + Feedback together) */}
            {!readiness.snapshot.isReady && feedback.result.activeMessages.length > 0 ? (
              <ExerciseFeedbackBanner evaluation={feedback.result} />
            ) : !readiness.snapshot.isReady && activeLiveCue ? (
              <LiveCoachingCueBanner cue={activeLiveCue} />
            ) : null}
          </View>

          {/* Engineering Diagnostics HUD — development builds only & opt-in toggle */}
          {typeof __DEV__ !== 'undefined' && __DEV__ && showDevDiagnostics ? (
            <View style={styles.hudCard} pointerEvents="none">
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusIndicator,
                    isTracking && !diagnostics.isStale
                      ? styles.statusTracking
                      : styles.statusSearching,
                  ]}
                />
                <Text style={styles.statusText}>
                  {isTracking
                    ? diagnostics.isStale
                      ? 'TRACKING PAUSED (STALE)'
                      : `TRACKING ACTIVE (${activeAnglesCount}/6 ANGLES)`
                    : 'SEARCHING FOR PERSON...'}
                </Text>
              </View>
              <View style={styles.metricsRow}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>POSE FPS</Text>
                  <Text style={styles.metricValue}>
                    {poseFps > 0 ? `${poseFps}` : '--'}
                  </Text>
                </View>
                <View style={styles.metricDivider} />
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>INFERENCE</Text>
                  <Text style={styles.metricValue}>
                    {inferenceTimeMs > 0 ? `${inferenceTimeMs}ms` : '--'}
                  </Text>
                </View>
                <View style={styles.metricDivider} />
                <View style={styles.metricItem}>
                  <Text style={styles.metricLabel}>DROPS</Text>
                  <Text style={styles.metricValue}>
                    {diagnostics.droppedFramesCount}
                  </Text>
                </View>
              </View>
              {poseError ? (
                <Text style={styles.errorText}>⚠️ {poseError}</Text>
              ) : null}
            </View>
          ) : null}

          {/* Bottom Dock: Active Workout Controls + Compact Rep/Hold Strip */}
          <View style={styles.bottomStack} pointerEvents="box-none">
            {workout.isWorkoutActive && workout.session ? (
              <WorkoutActiveBanner
                session={workout.session}
                liveDurations={workout.liveDurations}
                onStartSet={workout.startSet}
                onCompleteSet={() => workout.completeSet()}
                onCompleteSetManually={() => workout.completeSetManually()}
                onCancelSet={workout.cancelActiveSet}
                onSkipRest={workout.skipRest}
                onAddRestTime={workout.addRestTime}
                onPause={workout.pauseWorkout}
                onResume={workout.resumeWorkout}
                onNextExercise={workout.moveToNextExercise}
                onSkipExercise={workout.skipCurrentExercise}
                onFinishWorkout={() => {
                  void workout.finishWorkout();
                }}
                onDiscardWorkout={() => {
                  void workout.discardWorkout();
                }}
              />
            ) : null}

            {/* Optional Expanded Dashboard (hidden by default so user sees their body clearly) */}
            {showTrainerDetails ? (
              <ExerciseDashboardOverlay
                output={exerciseOutput}
                activeDefinition={activeDefinition}
                isPersonDetected={isTracking}
                isStale={diagnostics.isStale}
                cameraPosition={cameraPosition}
                disableSideSelection={workout.isActiveSet}
                onSelectSide={handleSideSelection}
                onResetReps={resetReps}
                isRecording={isRecording}
                recordedFrameCount={recordedCount}
                onStartRecording={handleStartRecording}
                onStopRecording={handleStopRecording}
                onExportCSV={handleExportCSV}
                onExportJSON={handleExportJSON}
              />
            ) : null}

            {/* Active Exercise Live Guide + Rep Progress Pill (visible after Start) */}
            {hasUserStartedTracking && !isTargetCompleted ? (
              <View style={styles.activeGuideCard}>
                <View style={styles.activeGuideHeader}>
                  <Text style={styles.activeGuideCounter}>
                    {isPlankExercise
                      ? `${activeCurrentValue.toFixed(1)}s / ${activeTargetValue}s`
                      : `${activeCurrentValue} / ${activeTargetValue} REPS`}
                  </Text>
                  <Text style={styles.activeGuideRemaining}>
                    {isPlankExercise
                      ? `${activeRemainingValue.toFixed(0)}s left`
                      : `${activeRemainingValue} left`}
                  </Text>
                </View>
                <Text style={styles.activeGuideText} numberOfLines={2}>
                  {activeStepGuideText}
                </Text>
              </View>
            ) : null}

            {/* Exercise Target Completed Banner with Completed & Next buttons */}
            {isTargetCompleted ? (
              <View style={styles.completedBanner}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.completedTitle}>
                    Target Completed ({isPlankExercise
                      ? `${activeCurrentValue.toFixed(0)}s / ${activeTargetValue}s`
                      : `${activeCurrentValue} / ${activeTargetValue} reps`})
                  </Text>
                  <Text style={styles.completedSub}>
                    Great job! Mark completed or move to the next exercise.
                  </Text>
                </View>
                <View style={styles.completedActions}>
                  <TouchableOpacity
                    style={styles.completedPrimaryBtn}
                    onPress={handleCompleteCurrentExercise}
                    accessibilityRole="button"
                    accessibilityLabel="Mark exercise completed"
                  >
                    <Text style={styles.completedPrimaryText}>Completed</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.completedNextBtn}
                    onPress={handleNextExerciseFromTrainer}
                    accessibilityRole="button"
                    accessibilityLabel="Go to next exercise"
                  >
                    <Text style={styles.completedNextText}>Next →</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {/* Compact Live Counter Dock (always visible, ~56px tall) */}
            <View style={styles.compactDock}>
              <View style={styles.dockMetric}>
                <Text style={styles.dockCount}>
                  {isPlankExercise
                    ? `${activeCurrentValue.toFixed(1)}s`
                    : `${activeCurrentValue}`}
                </Text>
                <View>
                  <Text style={styles.dockUnit}>
                    {isPlankExercise
                      ? `/ ${activeTargetValue}s HOLD`
                      : `/ ${activeTargetValue} REPS`}
                  </Text>
                  <Text style={styles.dockStage} numberOfLines={1}>
                    {activeStageStr.replace(/_/g, ' ')}
                    {activePrimaryAngleDeg !== null
                      ? ` · ${activePrimaryAngleDeg}°`
                      : ''}
                  </Text>
                </View>
              </View>

              <View style={styles.dockActions}>
                {activeSide && !workout.isActiveSet ? (
                  <TouchableOpacity
                    style={styles.dockMiniBtn}
                    onPress={() =>
                      handleSideSelection(
                        activeSide === 'LEFT' ? 'RIGHT' : 'LEFT',
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Switch active side, currently ${activeSide}`}
                  >
                    <Text style={styles.dockMiniText}>
                      {activeSide === 'LEFT' ? 'L' : 'R'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={styles.dockMiniBtn}
                  onPress={resetReps}
                  accessibilityRole="button"
                  accessibilityLabel="Reset counter"
                >
                  <Text style={styles.dockMiniText}>Reset</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.dockMiniBtn,
                    showTrainerDetails && styles.headerActionBtnActive,
                  ]}
                  onPress={() => setShowTrainerDetails((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showTrainerDetails ? 'Hide exercise details' : 'Show exercise details'
                  }
                >
                  <Text style={styles.dockMiniText}>
                    {showTrainerDetails ? 'Less' : 'More'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </SafeAreaView>
      </View>
    );
  };

  if (userProfile.showOnboarding) {
    return (
      <OnboardingScreen
        initialProfile={userProfile.profile}
        onSaveStep={userProfile.saveOnboardingStep}
        onFinish={userProfile.completeOnboarding}
        onSkip={userProfile.skipOnboarding}
      />
    );
  }

  return (
    <SafeAreaView style={styles.appShell}>
      <StatusBar barStyle="light-content" backgroundColor="#0D0F12" />
      {activeTab !== AppTab.AI_TRAINER ? (
        <MilestoneCelebrationBanner
          milestone={gamification.activeCelebration}
          onDismiss={(id) => {
            void gamification.dismissCelebration(id);
          }}
        />
      ) : null}
      <View style={styles.screenArea}>
        {activeTab === AppTab.HOME ? (
          <HomeScreen
            profile={userProfile.profile}
            history={workout.history}
            pendingRecovery={workout.pendingRecovery}
            recommendation={recommendations.result}
            dailyBrief={coach.dailyBrief}
            gamification={gamification.summary}
            feedbackHistory={recommendations.feedbackHistory}
            weeklyCalendar={trainingPrograms.weeklyCalendar}
            activeTrainingProgram={trainingPrograms.activeProgram}
            activeProgramProgress={trainingPrograms.progress}
            onPreviewCalendarDay={(cell) => {
              if (
                trainingPrograms.activeProgram &&
                cell.programDayNumber !== null
              ) {
                const preview = trainingPrograms.getDailyPreview(
                  trainingPrograms.activeProgram.id,
                  cell.programDayNumber,
                  cell.dateIso,
                );
                if (preview) setActiveWorkoutPreview(preview);
              }
            }}
            onPreviewNextProgramDay={() => {
              if (
                trainingPrograms.activeProgram &&
                trainingPrograms.progress?.nextScheduledDay &&
                trainingPrograms.progress.nextScheduledDateIso
              ) {
                const preview = trainingPrograms.getDailyPreview(
                  trainingPrograms.activeProgram.id,
                  trainingPrograms.progress.nextScheduledDay.dayNumber,
                  trainingPrograms.progress.nextScheduledDateIso,
                );
                if (preview) setActiveWorkoutPreview(preview);
              }
            }}
            onOpenActiveProgramDetails={() => {
              if (trainingPrograms.activeProgram) {
                setSelectedProgramDetail(trainingPrograms.activeProgram);
              }
            }}
            onRescheduleProgramDay={(dayNum, targetIso) => {
              void trainingPrograms.rescheduleDay(dayNum, targetIso);
            }}
            onQuickStartTrainer={() => handleSelectTab(AppTab.AI_TRAINER)}
            onOpenCoach={() => setShowCoachModal(true)}
            onStartProgram={handleLaunchProgramToTrainer}
            onResumeRecovery={() => {
              workout.resumeRecoveredWorkout();
              setActiveTab(AppTab.AI_TRAINER);
            }}
            onDiscardRecovery={() => {
              void workout.discardRecoveredWorkout();
            }}
            onOpenWorkoutsTab={() => handleSelectTab(AppTab.WORKOUTS)}
            onOpenProgressTab={() => handleSelectTab(AppTab.PROGRESS)}
            onDismissRecommendation={(programId) => {
              void recommendations.dismissProgram(programId);
            }}
            onAcceptProgression={(progressionId) => {
              void recommendations.acceptProgression(progressionId);
            }}
            onRecordFeedback={(fb) => {
              void recommendations.recordFeedback(fb);
            }}
            onRegeneratePlan={() => {
              void recommendations.regenerateWeeklyPlan();
            }}
            onSubstitutePlanDay={(day, programId) => {
              void recommendations.substitutePlanDay(day, programId);
            }}
          />
        ) : activeTab === AppTab.WORKOUTS ? (
          <WorkoutsScreen
            profile={userProfile.profile}
            recommendation={recommendations.result}
            activeEnrollment={trainingPrograms.activeEnrollment}
            onEnrollProgram={(programId) => {
              void trainingPrograms.enroll(programId);
            }}
            onPreviewMultiWeekProgram={(mp) => {
              setSelectedProgramDetail(mp);
            }}
            onStartProgram={handleLaunchProgramToTrainer}
            onOpenCustomWorkout={() => setShowWorkoutSetup(true)}
            onOpenExerciseLibrary={() => setShowExerciseLibrary(true)}
            onRegeneratePlan={() => {
              void recommendations.regenerateWeeklyPlan();
            }}
            onSubstitutePlanDay={(day, programId) => {
              void recommendations.substitutePlanDay(day, programId);
            }}
          />
        ) : activeTab === AppTab.AI_TRAINER ? (
          renderAITrainerContent()
        ) : activeTab === AppTab.PROGRESS ? (
          <ProgressScreen
            history={workout.history}
            feedbackHistory={recommendations.feedbackHistory}
            activePlan={recommendations.result.weeklyPlan}
            weeklyCoachingReport={coach.weeklyReport}
            gamification={gamification.summary}
            targetDaysPerWeek={recommendations.preferences.daysPerWeek}
            accountId={activeAccountId}
            isLoading={workout.isLoadingHistory}
            error={workout.historyError}
            onOpenFullHistory={() => setShowWorkoutHistory(true)}
            onAskCoachAboutProgress={() => setShowCoachModal(true)}
          />
        ) : (
          <ProfileScreen
            profile={userProfile.profile}
            authState={auth.authState}
            syncSnapshot={cloudSync.syncSnapshot}
            subscriptionEntitlement={subscription.entitlement}
            recommendationPreferences={recommendations.preferences}
            coachPreferences={coach.preferences}
            gamificationPreferences={gamification.preferences}
            notificationPreferences={notifications.preferences}
            notificationPermission={notifications.permissionStatus}
            nextScheduledReminder={notifications.nextScheduledPreview}
            notificationNotice={notifications.lastNotice}
            voiceEnabled={voice.settings.enabled}
            showSkeletonOverlay={showSkeletonOverlay}
            showAngleLabels={showAngleLabels}
            storageBackendName={workout.storageInfo.backendName}
            isPersistentStorage={workout.storageInfo.isPersistent}
            historyCount={workout.history.length}
            onUpdateProfile={async (patch) => {
              const ok = await userProfile.updateProfile(patch);
              if (ok && userProfile.profile) {
                void cloudSync.syncProfileUpdate({
                  ...userProfile.profile,
                  ...patch,
                  preferences: patch.preferences
                    ? { ...userProfile.profile.preferences, ...patch.preferences }
                    : userProfile.profile.preferences,
                });
              }
              return ok;
            }}
            onResetPreferences={userProfile.resetPreferences}
            onRestartOnboarding={userProfile.restartOnboarding}
            onUpdateRecommendationPreferences={recommendations.updatePreferences}
            onResetRecommendationPlan={recommendations.resetRecommendationPlan}
            onToggleLiveCoaching={coach.setLiveCoachingEnabled}
            onClearCoachHistory={coach.clearConversation}
            onToggleGamification={gamification.setGamificationEnabled}
            onToggleCelebrations={gamification.setCelebrationsEnabled}
            onToggleNotifications={notifications.setNotificationsEnabled}
            onUpdateNotificationPreferences={notifications.updatePreferences}
            onSendTestNotification={notifications.sendTestNotification}
            onOpenSubscriptionModal={() => {
              if (subscription.canShowPaywall) {
                setShowSubscriptionModal(true);
              }
            }}
            onRestorePurchases={async () => {
              await subscription.restorePurchases();
            }}
            personalizedCoachName={personalizedCoach.activeCoachName}
            personalizedCoachStyle={personalizedCoach.preferences.coachingStyle}
            onOpenCoachPreferences={() => setShowCoachPreferencesModal(true)}
            onOpenAuthModal={(initialView) => {
              setAuthModalView(initialView);
              setShowAuthModal(true);
            }}
            onSignOut={async () => {
              const res = await auth.signOut();
              if (!res.ok && res.error) {
                setNavNotice(res.error);
              }
            }}
            onManualSync={async () => {
              await cloudSync.triggerManualSync();
            }}
            onToggleVoice={voice.toggleVoiceEnabled}
            onOpenVoiceSettings={() => setShowVoiceSettings(true)}
            onToggleSkeletonOverlay={setShowSkeletonOverlay}
            onToggleAngleLabels={setShowAngleLabels}
            onOpenWorkoutHistory={() => setShowWorkoutHistory(true)}
          />
        )}
      </View>

      <BottomTabBar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        hasActiveWorkout={workout.isWorkoutActive}
      />

      {/* Program Detail & 14/28-Day Multi-Week Journey Modal (STEP 7.10.2–7.10.3) */}
      <ProgramDetailModal
        program={selectedProgramDetail}
        activeEnrollment={trainingPrograms.activeEnrollment}
        onClose={() => setSelectedProgramDetail(null)}
        onEnroll={(programId) => {
          void trainingPrograms.enroll(programId);
        }}
        onSelectWorkoutDay={(prog, dayNumber, dateIso) => {
          setSelectedProgramDetail(null);
          const preview = trainingPrograms.getDailyPreview(
            prog.id,
            dayNumber,
            dateIso,
          );
          if (preview) setActiveWorkoutPreview(preview);
        }}
        onRescheduleDay={(dayNum, targetIso) => {
          void trainingPrograms.rescheduleDay(dayNum, targetIso);
        }}
      />

      {/* Daily Workout Preview Modal (STEP 7.10.1 / 7.10.3) */}
      <DailyWorkoutPreviewModal
        preview={activeWorkoutPreview}
        onClose={() => setActiveWorkoutPreview(null)}
        onInspectExercise={(exId) => {
          setSelectedExerciseDetailId(exId);
        }}
        onStartWorkout={(preview) => {
          setActiveWorkoutPreview(null);
          handleLaunchProgramToTrainer({
            name: preview.title,
            programId: preview.workoutProgram.id,
            programName: preview.workoutProgram.name,
            exercises: programToExerciseConfigurations(preview.workoutProgram),
          });
        }}
      />

      {/* Reusable Exercise Detail Modal for all 10 exercises (STEP 7.10.3) */}
      <ExerciseDetailModal
        exerciseId={selectedExerciseDetailId}
        onClose={() => setSelectedExerciseDetailId(null)}
        onStartAITracking={(exId) => {
          setSelectedExerciseDetailId(null);
          setActiveWorkoutPreview(null);
          handleTrackExerciseFromLibrary(exId);
        }}
      />

      {/* Searchable 10-Exercise Library Modal (STEP 7.1) */}
      <ExerciseLibraryModal
        visible={showExerciseLibrary}
        onClose={() => setShowExerciseLibrary(false)}
        onStartTrackingExercise={handleTrackExerciseFromLibrary}
      />

      {/* Guided Workout Program Selector Modal (STEP 6.3.5) */}
      <WorkoutProgramModal
        visible={showWorkoutPrograms}
        onClose={() => setShowWorkoutPrograms(false)}
        onStartProgram={handleLaunchProgramToTrainer}
        onOpenCustomWorkout={() => setShowWorkoutSetup(true)}
      />

      {/* Workout Setup Modal */}
      <WorkoutSetupModal
        visible={showWorkoutSetup}
        availableExercises={availableExercises}
        onClose={() => setShowWorkoutSetup(false)}
        onStartWorkout={handleLaunchProgramToTrainer}
      />

      {/* Completed Workout Summary Modal */}
      <WorkoutSummaryModal
        summary={workout.completedSummary}
        saveStatus={workout.saveStatus}
        saveError={workout.saveError}
        isPersistentStorage={workout.storageInfo.isPersistent}
        onRetrySave={() => {
          void workout.retrySaveSummary();
        }}
        onDone={workout.dismissSummary}
      />

      {/* Local Workout History Modal */}
      <WorkoutHistoryModal
        visible={showWorkoutHistory}
        entries={workout.history}
        isLoading={workout.isLoadingHistory}
        error={workout.historyError}
        storageInfo={workout.storageInfo}
        onClose={() => setShowWorkoutHistory(false)}
        onDeleteEntry={(workoutId) => {
          void workout.deleteHistoryEntry(workoutId);
          void cloudSync.syncWorkoutDeleted(workoutId);
        }}
      />

      {/* Premium Personalized AI Coach Onboarding & Checkout Modal (blocked during active workouts) */}
      <PremiumCoachOnboardingModal
        visible={showSubscriptionModal && subscription.canShowPaywall}
        isAuthenticated={auth.authState.mode === 'AUTHENTICATED'}
        config={subscription.config}
        entitlement={subscription.entitlement}
        products={subscription.products}
        isLoading={subscription.isLoading}
        lastError={subscription.lastError}
        currentPreferences={personalizedCoach.preferences}
        savedDraft={personalizedCoach.onboardingDraft}
        activePreviewCoachId={personalizedCoach.activePreviewCoachId}
        lastPreviewUsedFallback={personalizedCoach.lastPreviewUsedFallback}
        onClose={() => setShowSubscriptionModal(false)}
        onSaveDraft={personalizedCoach.saveOnboardingDraft}
        onClearDraft={personalizedCoach.clearOnboardingDraft}
        onActivateCoach={async (patch) => {
          await personalizedCoach.updatePreferences(patch);
        }}
        onPlayPreview={personalizedCoach.playCoachPreview}
        onStopPreview={personalizedCoach.stopCoachPreview}
        onPurchase={subscription.purchase}
        onRestore={subscription.restorePurchases}
        onRequireSignIn={() => {
          setShowSubscriptionModal(false);
          setAuthModalView('SIGN_IN');
          setShowAuthModal(true);
        }}
      />

      {/* Personal AI Coach Preferences Modal (switch coach/style/voice without re-checkout) */}
      <CoachPreferencesModal
        visible={showCoachPreferencesModal}
        preferences={personalizedCoach.preferences}
        hasPersonalizedCoachAccess={personalizedCoach.hasPersonalizedCoachAccess}
        activePreviewCoachId={personalizedCoach.activePreviewCoachId}
        lastPreviewUsedFallback={personalizedCoach.lastPreviewUsedFallback}
        onClose={() => setShowCoachPreferencesModal(false)}
        onUpdatePreferences={personalizedCoach.updatePreferences}
        onPlayPreview={personalizedCoach.playCoachPreview}
        onStopPreview={personalizedCoach.stopCoachPreview}
        onOpenUpgrade={() => {
          if (subscription.canShowPaywall) {
            setShowSubscriptionModal(true);
          }
        }}
      />

      {/* Offline Rule-Based Fitness Coach Modal (STEP 7.6) */}
      <CoachModal
        visible={showCoachModal}
        messages={coach.messages}
        dailyBrief={coach.dailyBrief}
        weeklyReport={coach.weeklyReport}
        isBusy={coach.isBusy}
        onClose={() => setShowCoachModal(false)}
        onAsk={async (q) => {
          await coach.askCoach(q);
        }}
        onClearHistory={coach.clearConversation}
        onExecuteAction={handleExecuteCoachAction}
      />

      {/* Authentication, Migration & Account Deletion Modal (STEP 7.3) */}
      <AuthModal
        visible={showAuthModal}
        initialView={authModalView}
        authState={auth.authState}
        localWorkoutCount={workout.history.length}
        pendingRecoveryToken={auth.pendingRecoveryToken}
        onClose={() => {
          auth.dismissRecoveryToken();
          setShowAuthModal(false);
        }}
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
        onRequestPasswordReset={auth.requestPasswordReset}
        onCompletePasswordReset={auth.completePasswordReset}
        onDeleteAccount={async (currentPassword) => {
          const prevAccountId = auth.authState.user?.id ?? null;
          const res = await auth.deleteAccount(currentPassword);
          if (res.ok && prevAccountId) {
            await cloudSync.clearDeletedAccountSyncState(prevAccountId);
            await userProfile.updateProfile({ accountId: null });
          }
          return res;
        }}
        onContinueAsGuest={auth.continueAsGuest}
        onConfirmMigration={async (includeWorkoutHistory) => {
          if (!userProfile.profile) return;
          const summary = await cloudSync.migrateGuestData({
            localProfile: userProfile.profile,
            localWorkouts: workout.history,
            includeWorkoutHistory,
          });
          if (summary) {
            await userProfile.updateProfile(summary.resolvedProfile);
          }
        }}
      />

      {/* Voice Coaching Settings Modal (STEP 6.1.7) */}
      <VoiceSettingsModal
        visible={showVoiceSettings}
        settings={voice.settings}
        availableVoices={voice.availableVoices}
        isSpeechAvailable={voice.isSpeechAvailable}
        supportsVolumeControl={voice.supportsVolumeControl}
        lastError={voice.lastError}
        onUpdateSettings={voice.updateSettings}
        onTestVoice={() => {
          voice.testVoice();
        }}
        onClose={() => setShowVoiceSettings(false)}
      />

      {/* Opt-In Research Dataset Collector Modal (STEP 6.2.1 / 6.2.3a — gated by researchMode) */}
      {dataset.researchMode.enabled ? (
        <DatasetCollectionModal
          visible={showDatasetModal}
          consent={dataset.consent}
          status={dataset.status}
          frameCount={dataset.frameCount}
          elapsedMs={dataset.elapsedMs}
          reviewSequence={dataset.reviewSequence}
          manifest={dataset.manifest}
          overview={dataset.overview}
          storageInfo={dataset.storageInfo}
          lastError={dataset.lastError}
          lastNotice={dataset.lastNotice}
          onSetConsent={dataset.setConsent}
          onStartRecording={dataset.startRecording}
          onStopRecording={dataset.stopRecording}
          onCancelRecording={dataset.cancelRecording}
          onSaveReview={() => {
            void dataset.saveReviewRecording();
          }}
          onExportDataset={(scope) => {
            void dataset.exportDataset(scope);
          }}
          onDeleteRecording={(id) => {
            void dataset.deleteRecording(id);
          }}
          onDeleteParticipant={(pid) => {
            void dataset.deleteParticipantRecordings(pid);
          }}
          onDeleteAll={() => {
            void dataset.deleteAllRecordings();
          }}
          onClose={() => setShowDatasetModal(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  appShell: {
    flex: 1,
    backgroundColor: '#0D0F12',
  },
  screenArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  overlayContainer: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: StatusBar.currentHeight ? StatusBar.currentHeight + 6 : 12,
    paddingBottom: 12,
  },
  topStack: {
    width: '100%',
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(13, 15, 18, 0.72)',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    gap: 6,
  },
  exerciseTriggerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(196, 255, 46, 0.14)',
    gap: 6,
  },
  statusDotSmall: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  exerciseTriggerText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#C4FF2E',
  },
  pickerDrawer: {
    marginTop: 2,
  },
  viewGuidePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(13, 15, 18, 0.72)',
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    gap: 8,
  },
  viewGuidePillReady: {
    borderColor: '#C4FF2E',
    backgroundColor: 'rgba(13, 15, 18, 0.82)',
  },
  viewGuideTag: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FBBF24',
    backgroundColor: 'rgba(251, 191, 36, 0.16)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  viewGuideTagReady: {
    color: '#0C1204',
    backgroundColor: '#C4FF2E',
  },
  viewGuideText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#F5F7FA',
  },
  readyStartBtn: {
    backgroundColor: '#C4FF2E',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  readyStartBtnMuted: {
    backgroundColor: 'rgba(196, 255, 46, 0.72)',
  },
  readyStartBtnText: {
    color: '#0C1204',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  bottomStack: {
    width: '100%',
    gap: 6,
  },
  compactDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(13, 15, 18, 0.78)',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  dockMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dockCount: {
    fontSize: 28,
    fontWeight: '800',
    color: '#C4FF2E',
    fontVariant: ['tabular-nums'],
  },
  dockUnit: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B3BDCB',
    letterSpacing: 0.6,
  },
  dockStage: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F5F7FA',
    maxWidth: 150,
  },
  completedBanner: {
    backgroundColor: 'rgba(13, 15, 18, 0.92)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: '#C4FF2E',
    gap: 10,
  },
  completedTitle: {
    color: '#C4FF2E',
    fontSize: 14,
    fontWeight: '800',
  },
  completedSub: {
    color: '#B3BDCB',
    fontSize: 12,
    marginTop: 2,
  },
  completedActions: {
    flexDirection: 'row',
    gap: 8,
  },
  completedPrimaryBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#C4FF2E',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedPrimaryText: {
    color: '#0C1204',
    fontSize: 13,
    fontWeight: '800',
  },
  completedNextBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#161A1F',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#C4FF2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedNextText: {
    color: '#C4FF2E',
    fontSize: 13,
    fontWeight: '800',
  },
  dockActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dockMiniBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F5F7FA',
  },
  headerActionBtnActive: {
    borderColor: '#C4FF2E',
    backgroundColor: 'rgba(196, 255, 46, 0.18)',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#A0A0A0',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerActionBtnPrimary: {
    backgroundColor: '#00E5FF',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  headerActionBtnDisabled: {
    opacity: 0.4,
  },
  headerActionPrimaryText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0D0D0D',
  },
  headerActionBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  headerActionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E0E0E0',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#00E676',
    marginRight: 6,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#00E676',
    letterSpacing: 0.5,
  },
  hudCard: {
    backgroundColor: 'rgba(18, 18, 18, 0.85)',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 380,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  statusIndicator: {
    width: 9,
    height: 9,
    borderRadius: 5,
    marginRight: 8,
  },
  statusTracking: {
    backgroundColor: '#00E676',
  },
  statusSearching: {
    backgroundColor: '#FFB300',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E0E0E0',
    letterSpacing: 0.6,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    paddingVertical: 6,
    borderRadius: 8,
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricLabel: {
    fontSize: 10,
    color: '#9E9E9E',
    fontWeight: '600',
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#00E5FF',
    fontVariant: ['tabular-nums'],
  },
  metricDivider: {
    width: 1,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  errorText: {
    fontSize: 11,
    color: '#FF5252',
    marginTop: 6,
    textAlign: 'center',
  },
  bottomControls: {
    alignItems: 'center',
    marginBottom: 12,
  },
  switchButton: {
    backgroundColor: 'rgba(18, 18, 18, 0.85)',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 30,
    borderWidth: 1.5,
    borderColor: '#00E5FF',
    elevation: 4,
    shadowColor: '#00E5FF',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  switchButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  fallbackContainer: {
    flex: 1,
    backgroundColor: '#121212',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  fallbackCard: {
    backgroundColor: '#1E1E1E',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    maxWidth: 400,
    width: '100%',
    borderWidth: 1,
    borderColor: '#2E2E2E',
  },
  fallbackIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  fallbackTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 12,
    textAlign: 'center',
  },
  fallbackDescription: {
    fontSize: 14,
    color: '#B0B0B0',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  actionButton: {
    backgroundColor: '#00E676',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 24,
    width: '100%',
    alignItems: 'center',
    marginBottom: 16,
  },
  actionButtonText: {
    color: '#121212',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: '#2E2E2E',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 24,
    width: '100%',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#3E3E3E',
  },
  secondaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  activeGuideCard: {
    backgroundColor: 'rgba(13, 15, 18, 0.86)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(196, 255, 46, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  activeGuideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  activeGuideCounter: {
    color: '#C4FF2E',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  activeGuideRemaining: {
    color: '#D4DCE7',
    fontSize: 12,
    fontWeight: '700',
  },
  activeGuideText: {
    color: '#F5F7FA',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  hintText: {
    fontSize: 12,
    color: '#707070',
    textAlign: 'center',
    lineHeight: 16,
  },
});
