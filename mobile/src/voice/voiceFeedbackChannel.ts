/**
 * VoiceFeedbackChannel implementing `FeedbackDeliveryChannel` (STEP 6.1.7, Tasks 4, 7–10).
 *
 * Bridges the STEP 6.1.6 `FeedbackEngine` + repetition counting + deadline-based
 * rest timer announcements into `SpeechController`.
 *
 * Defense-in-depth:
 * - Rejects voice-ineligible messages.
 * - Rejects unapproved `TECHNIQUE_CORRECTION` messages even if misconfigured.
 * - Supports `OFF`, `EVERY_REP`, and `EVERY_FIVE_REPS` (default) repetition modes.
 * - Never replays missed rest countdown ticks after foregrounding or delays.
 */

import {
  FeedbackCategory,
  FeedbackChannel,
  FeedbackPriority,
  FeedbackValidationStatus,
  type FeedbackDeliveryChannel,
  type FeedbackMessage,
} from '../types/feedback.ts';
import {
  DEFAULT_VOICE_TIMING_CONFIG,
  RepetitionAnnouncementMode,
  type VoiceControllerTimingConfig,
} from '../types/voice.ts';
import { RestTimerStatus, WorkoutSessionStatus } from '../types/workout.ts';
import { SpeechController, type SpeechClock } from './speechController.ts';
import { formatSpokenFeedbackText } from './voiceLocalization.ts';

export interface VoiceFeedbackChannelOptions {
  controller: SpeechController;
  clock?: SpeechClock;
  timing?: Partial<VoiceControllerTimingConfig>;
}

export interface RepetitionVoiceInput {
  repCount: number;
  exerciseId: string;
  trackerGeneration: number;
  isWorkoutActive: boolean;
  workoutId: string | null;
  setId: string | null;
  workoutStatus: WorkoutSessionStatus | null;
  scopeKey: string;
}

export interface RestTimerVoiceInput {
  restSessionKey: string;
  status: RestTimerStatus;
  remainingSec: number;
  configuredDurationSec: number;
  scopeKey: string;
  /** True on immediate foreground reconciliation so missed countdown ticks are skipped. */
  isForegroundReconcile?: boolean;
}

export class VoiceFeedbackChannel implements FeedbackDeliveryChannel {
  public readonly channelId = 'voice-tts';
  public readonly channelType = FeedbackChannel.VOICE;

  private readonly controller: SpeechController;
  private readonly clock: SpeechClock;
  private readonly timing: VoiceControllerTimingConfig;

  private lastAnnouncedRepByScope = new Map<string, number>();
  private lastRestKey: string | null = null;
  private lastRestRemainingSec: number | null = null;

  constructor(options: VoiceFeedbackChannelOptions) {
    this.controller = options.controller;
    this.clock = options.clock ?? (() => Date.now());
    this.timing = {
      ...DEFAULT_VOICE_TIMING_CONFIG,
      ...(options.timing ?? {}),
    };
  }

  public isAvailable(): boolean {
    return this.controller.getSettings().enabled;
  }

  public canDeliver(message: FeedbackMessage): boolean {
    const settings = this.controller.getSettings();
    if (!settings.enabled) return false;
    if (!message.voiceEligible) return false;

    // Defense-in-depth: never speak unapproved corrective technique advice
    if (
      message.category === FeedbackCategory.TECHNIQUE_CORRECTION &&
      message.validationStatus !== FeedbackValidationStatus.APPROVED
    ) {
      return false;
    }

    // Skip generic cycle_completed from FeedbackEngine here because dedicated
    // repetition counting mode (OFF / EVERY_REP / EVERY_FIVE_REPS) handles reps
    if (
      message.semanticId.endsWith('.cycle_completed') ||
      message.semanticId === 'workout.rep_milestone'
    ) {
      return false;
    }

    if (
      (message.category === FeedbackCategory.TRACKING_STATUS ||
        message.category === FeedbackCategory.MEASUREMENT_AVAILABILITY ||
        message.category === FeedbackCategory.CAMERA_GUIDANCE) &&
      !settings.trackingGuidanceEnabled
    ) {
      return false;
    }

    if (message.category === FeedbackCategory.WORKOUT_EVENT) {
      const isRestEvent =
        message.semanticId === 'workout.rest_started' ||
        message.semanticId === 'workout.rest_completed';
      if (isRestEvent && !settings.restAnnouncementsEnabled) {
        return false;
      }
      if (!isRestEvent && !settings.workoutAnnouncementsEnabled) {
        return false;
      }
    }

    return true;
  }

  public async deliver(message: FeedbackMessage): Promise<boolean> {
    if (!this.canDeliver(message)) {
      return false;
    }

    const now = this.clock();
    const maxAgeMs =
      message.category === FeedbackCategory.WORKOUT_EVENT
        ? this.timing.maxMilestonePendingAgeMs
        : this.timing.maxTrackingPendingAgeMs;

    const spokenText = formatSpokenFeedbackText(message);
    const activeScopeKey = this.controller.getCurrentScopeKey();
    const messageScopeKey =
      message.exerciseId !== null
        ? `${message.exerciseId}:${message.trackerGeneration}`
        : activeScopeKey;

    return this.controller.enqueue({
      eventId: message.eventId,
      semanticId: message.semanticId,
      text: spokenText,
      category: message.category,
      priority: message.priority,
      enqueuedAtMs: now,
      expiresAtMs: now + maxAgeMs,
      dependsOnLiveMeasurement: message.dependsOnLiveMeasurement,
      scopeKey: messageScopeKey,
      dedupeKey:
        message.category === FeedbackCategory.WORKOUT_EVENT
          ? message.eventId
          : undefined,
    });
  }

  public cancel(eventId?: string): void {
    if (eventId) {
      this.controller.cancelByEventId(eventId);
    } else {
      this.controller.cancelAll();
    }
  }

  public cancelAll(): void {
    this.controller.cancelAll();
  }

  /**
   * Handles repetition voice counting in both free-tracking and managed workout
   * modes, honoring `OFF` / `EVERY_REP` / `EVERY_FIVE_REPS` and never speaking
   * during rest/pause or after reset.
   */
  public announceRepetition(input: RepetitionVoiceInput): boolean {
    const settings = this.controller.getSettings();
    if (!settings.enabled) return false;
    if (settings.repetitionAnnouncementMode === RepetitionAnnouncementMode.OFF) {
      return false;
    }

    // During managed workouts, only announce repetitions during ACTIVE_SET
    if (
      input.isWorkoutActive &&
      input.workoutStatus !== WorkoutSessionStatus.ACTIVE_SET
    ) {
      return false;
    }

    if (!Number.isFinite(input.repCount) || input.repCount <= 0) {
      return false;
    }

    const repScope = input.isWorkoutActive
      ? `workout:${input.workoutId ?? 'none'}:${input.setId ?? 'none'}`
      : `free:${input.exerciseId}:${input.trackerGeneration}`;

    const prev = this.lastAnnouncedRepByScope.get(repScope) ?? 0;
    if (input.repCount <= prev) {
      return false;
    }

    this.lastAnnouncedRepByScope.set(repScope, input.repCount);

    const shouldSpeak =
      settings.repetitionAnnouncementMode === RepetitionAnnouncementMode.EVERY_REP ||
      (settings.repetitionAnnouncementMode ===
        RepetitionAnnouncementMode.EVERY_FIVE_REPS &&
        input.repCount % 5 === 0);

    if (!shouldSpeak) {
      return false;
    }

    const now = this.clock();
    const dedupeKey = `rep:${repScope}:${input.repCount}`;
    return this.controller.enqueue({
      eventId: dedupeKey,
      semanticId: 'rep.count',
      text: `${input.repCount}`,
      category: FeedbackCategory.MOVEMENT_EVENT,
      priority: FeedbackPriority.NEUTRAL_OBSERVATION,
      enqueuedAtMs: now,
      expiresAtMs: now + this.timing.maxRepPendingAgeMs,
      dependsOnLiveMeasurement: false,
      isRepetitionCount: true,
      scopeKey: input.scopeKey,
      dedupeKey,
    });
  }

  /**
   * Announces optional rest-timer milestones (10s remaining, optional 3-2-1
   * countdown, and at-most-once completion) using remaining time from the
   * existing RestTimer. Skips missed countdown ticks on delayed callbacks or
   * foreground reconciliation.
   */
  public announceRestTimer(input: RestTimerVoiceInput): boolean {
    const settings = this.controller.getSettings();
    if (!settings.enabled || !settings.restAnnouncementsEnabled) {
      return false;
    }

    if (this.lastRestKey !== input.restSessionKey) {
      this.lastRestKey = input.restSessionKey;
      this.lastRestRemainingSec = null;
    }

    const now = this.clock();

    if (input.status === RestTimerStatus.COMPLETED) {
      const dedupeKey = `rest:complete:${input.restSessionKey}`;
      return this.controller.enqueue({
        eventId: dedupeKey,
        semanticId: 'rest.complete',
        text: 'Rest complete. Ready for next set.',
        category: FeedbackCategory.WORKOUT_EVENT,
        priority: FeedbackPriority.WORKOUT_MILESTONE,
        enqueuedAtMs: now,
        expiresAtMs: now + this.timing.maxMilestonePendingAgeMs,
        dependsOnLiveMeasurement: false,
        scopeKey: input.scopeKey,
        dedupeKey,
      });
    }

    if (input.status !== RestTimerStatus.RUNNING) {
      return false;
    }

    // On foreground reconciliation or large timer jump, do not replay missed ticks
    const prevSec = this.lastRestRemainingSec;
    this.lastRestRemainingSec = input.remainingSec;
    if (input.isForegroundReconcile) {
      return false;
    }
    if (prevSec !== null && input.remainingSec === prevSec) {
      return false;
    }

    if (input.remainingSec === 10 && input.configuredDurationSec > 10) {
      const dedupeKey = `rest:10s:${input.restSessionKey}`;
      return this.controller.enqueue({
        eventId: dedupeKey,
        semanticId: 'rest.ten_seconds',
        text: '10 seconds remaining.',
        category: FeedbackCategory.WORKOUT_EVENT,
        priority: FeedbackPriority.WORKOUT_MILESTONE,
        enqueuedAtMs: now,
        expiresAtMs: now + 2000,
        dependsOnLiveMeasurement: false,
        scopeKey: input.scopeKey,
        dedupeKey,
      });
    }

    if (
      settings.countdownEnabled &&
      (input.remainingSec === 3 ||
        input.remainingSec === 2 ||
        input.remainingSec === 1)
    ) {
      const dedupeKey = `rest:countdown:${input.restSessionKey}:${input.remainingSec}`;
      return this.controller.enqueue({
        eventId: dedupeKey,
        semanticId: 'rest.countdown',
        text: `${input.remainingSec}`,
        category: FeedbackCategory.WORKOUT_EVENT,
        priority: FeedbackPriority.WORKOUT_MILESTONE,
        enqueuedAtMs: now,
        expiresAtMs: now + 950,
        dependsOnLiveMeasurement: false,
        scopeKey: input.scopeKey,
        dedupeKey,
      });
    }

    return false;
  }

  public resetRepTracking(): void {
    this.lastAnnouncedRepByScope.clear();
  }

  /**
   * Announces hold-duration milestones (every 10 seconds and target reached
   * once per set) for HOLD_DURATION exercises such as Forearm Plank.
   */
  public announceHoldDuration(input: {
    holdDurationSec: number;
    targetHoldDurationSec: number;
    scopeKey: string;
    holdSessionKey: string;
  }): boolean {
    const settings = this.controller.getSettings();
    if (!settings.enabled || !settings.workoutAnnouncementsEnabled) {
      return false;
    }
    const sec = Math.floor(input.holdDurationSec);
    if (sec <= 0) return false;

    const now = this.clock();
    if (
      input.targetHoldDurationSec > 0 &&
      sec >= input.targetHoldDurationSec
    ) {
      const targetKey = `hold:target:${input.holdSessionKey}`;
      return this.controller.enqueue({
        eventId: targetKey,
        semanticId: 'hold.target_reached',
        text: `Target hold duration of ${input.targetHoldDurationSec} seconds reached.`,
        category: FeedbackCategory.WORKOUT_EVENT,
        priority: FeedbackPriority.WORKOUT_MILESTONE,
        enqueuedAtMs: now,
        expiresAtMs: now + this.timing.maxMilestonePendingAgeMs,
        dependsOnLiveMeasurement: false,
        scopeKey: input.scopeKey,
        dedupeKey: targetKey,
      });
    }

    if (sec % 10 === 0) {
      const milestoneKey = `hold:milestone:${input.holdSessionKey}:${sec}`;
      return this.controller.enqueue({
        eventId: milestoneKey,
        semanticId: 'hold.milestone',
        text: `${sec} seconds held.`,
        category: FeedbackCategory.MOVEMENT_EVENT,
        priority: FeedbackPriority.NEUTRAL_OBSERVATION,
        enqueuedAtMs: now,
        expiresAtMs: now + 2000,
        dependsOnLiveMeasurement: false,
        scopeKey: input.scopeKey,
        dedupeKey: milestoneKey,
      });
    }

    return false;
  }

  /**
   * Announces deduplicated camera positioning / readiness guidance through the
   * existing SpeechController priority & cooldown queue (STEP 6.3.4).
   */
  public announceReadinessGuidance(input: {
    state: string;
    instruction: string;
    scopeKey: string;
  }): boolean {
    const settings = this.controller.getSettings();
    if (!settings.enabled || !settings.trackingGuidanceEnabled) {
      return false;
    }
    const now = this.clock();
    const dedupeKey = `readiness:${input.scopeKey}:${input.state}`;
    return this.controller.enqueue({
      eventId: dedupeKey,
      semanticId: `readiness.${input.state.toLowerCase()}`,
      text: input.instruction,
      category: FeedbackCategory.CAMERA_GUIDANCE,
      priority: FeedbackPriority.CAMERA_GUIDANCE,
      enqueuedAtMs: now,
      expiresAtMs: now + 3000,
      dependsOnLiveMeasurement: false,
      scopeKey: input.scopeKey,
      dedupeKey,
    });
  }

  /**
   * Announces guided workout transitions (upcoming exercise, selected side,
   * countdown, set completed, rest started, next exercise, workout completed)
   * using the existing SpeechController priority, cooldown, and cancellation.
   */
  public announceGuidedTransition(input: {
    type:
      | 'UPCOMING_EXERCISE'
      | 'COUNTDOWN'
      | 'SET_COMPLETED'
      | 'REST_STARTED'
      | 'NEXT_EXERCISE'
      | 'WORKOUT_COMPLETED';
    exerciseName?: string;
    selectedSide?: string | null;
    countdownSec?: number;
    restDurationSec?: number;
    scopeKey: string;
    eventKey: string;
    cancelObsolete?: boolean;
  }): boolean {
    const settings = this.controller.getSettings();
    if (!settings.enabled || !settings.workoutAnnouncementsEnabled) {
      return false;
    }
    if (input.cancelObsolete) {
      this.controller.cancelAll();
    }
    const sideText = input.selectedSide
      ? `, ${input.selectedSide.toLowerCase()} side`
      : '';
    let text = '';
    switch (input.type) {
      case 'UPCOMING_EXERCISE':
        text = `Up next: ${input.exerciseName ?? 'exercise'}${sideText}.`;
        break;
      case 'COUNTDOWN':
        text = `${input.countdownSec ?? 3}`;
        break;
      case 'SET_COMPLETED':
        text = 'Set completed.';
        break;
      case 'REST_STARTED':
        text = input.restDurationSec
          ? `Rest started for ${input.restDurationSec} seconds.`
          : 'Rest started.';
        break;
      case 'NEXT_EXERCISE':
        text = `Next exercise: ${input.exerciseName ?? 'exercise'}${sideText}.`;
        break;
      case 'WORKOUT_COMPLETED':
        text = 'Workout completed. Great job.';
        break;
    }

    const now = this.clock();
    const dedupeKey = `guided:${input.type}:${input.eventKey}`;
    return this.controller.enqueue({
      eventId: dedupeKey,
      semanticId: `guided.${input.type.toLowerCase()}`,
      text,
      category: FeedbackCategory.WORKOUT_EVENT,
      priority: FeedbackPriority.WORKOUT_MILESTONE,
      enqueuedAtMs: now,
      expiresAtMs: now + this.timing.maxMilestonePendingAgeMs,
      dependsOnLiveMeasurement: false,
      scopeKey: input.scopeKey,
      dedupeKey,
    });
  }
}
