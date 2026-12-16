/**
 * Framework-independent Real-Time Exercise Feedback Engine (STEP 6.1.6).
 *
 * Responsibilities:
 * - Evaluates applicable global and exercise-specific rules from FeedbackRuleRegistry.
 * - Enforces measurement reliability, camera-view, stage, exercise-identity,
 *   tracker-generation, and corrective-approval gates.
 * - Applies temporal stabilization: entry debounce, exit debounce, cooldowns,
 *   min/max display duration, deterministic one-time event deduplication, and
 *   immediate invalidation of obsolete measurement-dependent messages.
 * - Arbitrates deterministic priority without displaying contradictory advice.
 * - Maintains a bounded in-memory diagnostic history.
 * - Strictly read-only with respect to pose, stage, rep counts, and workout state.
 */

import {
  FeedbackAvailabilityStatus,
  MeasurementAvailabilityStatus,
  TrackerLifecycleStatus,
} from '../types/exercise.ts';
import {
  FeedbackCategory,
  type FeedbackDiagnosticEntry,
  type FeedbackEvaluationContext,
  type FeedbackEvaluationResult,
  type FeedbackMessage,
  type FeedbackRuleId,
  type SuppressedFeedbackRecord,
} from '../types/feedback.ts';
import {
  checkCorrectiveRuleApproval,
  type FeedbackRuleRegistry,
  type RegisteredFeedbackRule,
} from './feedbackRuleRegistry.ts';

export interface FeedbackEngineOptions {
  registry: FeedbackRuleRegistry;
  /** Must be explicitly enabled AND rules must carry APPROVED validation metadata. Defaults to false. */
  allowApprovedCorrectiveRules?: boolean;
  /** Maximum retained diagnostic entries in memory. Defaults to 50. */
  maxDiagnosticHistory?: number;
  /** Maximum tracked one-time event keys for deduplication. Defaults to 200. */
  maxDeduplicatedEventKeys?: number;
}

interface RuleRuntimeState {
  conditionFirstSeenAtMs: number | null;
  conditionClearedAtMs: number | null;
  lastEmittedAtMs: number | null;
  activeMessage: FeedbackMessage | null;
}

export class FeedbackEngine {
  private readonly registry: FeedbackRuleRegistry;
  private readonly allowApprovedCorrectiveRules: boolean;
  private readonly maxDiagnosticHistory: number;
  private readonly maxDeduplicatedEventKeys: number;

  private readonly ruleStates = new Map<FeedbackRuleId, RuleRuntimeState>();
  private readonly emittedEventKeys = new Set<string>();
  private readonly diagnosticHistory: FeedbackDiagnosticEntry[] = [];

  private lastTimestampMs: number | null = null;
  private lastExerciseId: string | null = null;
  private lastTrackerGeneration: number | null = null;
  private lastSelectedSide: string | null = null;
  private eventCounter = 0;

  constructor(options: FeedbackEngineOptions) {
    this.registry = options.registry;
    this.allowApprovedCorrectiveRules =
      options.allowApprovedCorrectiveRules ?? false;
    this.maxDiagnosticHistory = Math.max(10, options.maxDiagnosticHistory ?? 50);
    this.maxDeduplicatedEventKeys = Math.max(
      20,
      options.maxDeduplicatedEventKeys ?? 200,
    );
  }

  /**
   * Resets all active feedback, debounce timers, cooldowns, and one-time event
   * deduplication (e.g. full session reset or workout completion).
   */
  public reset(): void {
    this.ruleStates.clear();
    this.emittedEventKeys.clear();
    this.lastTimestampMs = null;
    this.lastExerciseId = null;
    this.lastTrackerGeneration = null;
    this.lastSelectedSide = null;
  }

  /**
   * Invalidates live measurement-dependent feedback and clears debounce timers
   * on context transitions (exercise switch, side switch, camera switch, pause,
   * or app backgrounding) while preserving workout-scoped event deduplication.
   */
  public resetLiveFeedback(reason = 'context_reset', timestampMs = 0): void {
    for (const [ruleId, state] of this.ruleStates.entries()) {
      if (state.activeMessage && state.activeMessage.dependsOnLiveMeasurement) {
        this.pushDiagnostic({
          timestampMs,
          kind: 'INVALIDATED',
          ruleId,
          semanticId: state.activeMessage.semanticId,
          reason,
        });
        state.activeMessage = null;
      }
      state.conditionFirstSeenAtMs = null;
      state.conditionClearedAtMs = null;
    }
  }

  public getDiagnosticHistory(): readonly FeedbackDiagnosticEntry[] {
    return [...this.diagnosticHistory];
  }

  public evaluate(context: FeedbackEvaluationContext): FeedbackEvaluationResult {
    const nowMs = context.timestampMs;
    if (!Number.isFinite(nowMs) || nowMs < 0) {
      return {
        timestampMs: this.lastTimestampMs ?? 0,
        overallAvailability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
        primaryMessage: null,
        milestoneMessage: null,
        activeMessages: [],
        newEvents: [],
        suppressed: [
          {
            ruleId: '__engine__',
            category: FeedbackCategory.TRACKING_STATUS,
            availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
            reason: 'Invalid non-finite or negative evaluation timestamp.',
            timestampMs: this.lastTimestampMs ?? 0,
          },
        ],
        diagnosticHistory: this.getDiagnosticHistory(),
      };
    }

    // Detect exercise, side, or tracker-generation changes and immediately
    // invalidate stale measurement-dependent messages.
    const exerciseChanged =
      this.lastExerciseId !== null &&
      this.lastExerciseId !== context.expectedExerciseId;
    const generationChanged =
      this.lastTrackerGeneration !== null &&
      this.lastTrackerGeneration !== context.expectedTrackerGeneration;
    const sideChanged =
      this.lastSelectedSide !== null &&
      this.lastSelectedSide !== (context.selectedSide ?? 'none');

    if (exerciseChanged || generationChanged || sideChanged) {
      this.resetLiveFeedback(
        exerciseChanged
          ? 'exercise_switched'
          : sideChanged
          ? 'side_switched'
          : 'tracker_generation_changed',
        nowMs,
      );
      if (exerciseChanged) {
        // Clear persistent messages belonging to the previous exercise
        for (const state of this.ruleStates.values()) {
          if (
            state.activeMessage &&
            state.activeMessage.exerciseId !== null &&
            state.activeMessage.exerciseId !== context.expectedExerciseId
          ) {
            state.activeMessage = null;
          }
        }
      }
    }

    this.lastExerciseId = context.expectedExerciseId;
    this.lastTrackerGeneration = context.expectedTrackerGeneration;
    this.lastSelectedSide = context.selectedSide ?? 'none';

    const effectiveNowMs =
      this.lastTimestampMs !== null && nowMs < this.lastTimestampMs
        ? this.lastTimestampMs
        : nowMs;
    this.lastTimestampMs = effectiveNowMs;

    const outputMatchesExpected =
      context.output !== null &&
      context.output.exerciseId === context.expectedExerciseId &&
      context.outputTrackerGeneration === context.expectedTrackerGeneration;

    const isLiveTrackingReliable =
      context.isPersonDetected &&
      !context.isStale &&
      outputMatchesExpected &&
      context.output !== null &&
      context.output.lifecycleStatus === TrackerLifecycleStatus.ACTIVE &&
      context.output.reliability.isReliableForStaging;

    // Immediately invalidate obsolete measurement-dependent messages when
    // tracking becomes unreliable, even if minDisplayUntilMs has not elapsed.
    if (!isLiveTrackingReliable) {
      for (const [ruleId, state] of this.ruleStates.entries()) {
        if (state.activeMessage && state.activeMessage.dependsOnLiveMeasurement) {
          this.pushDiagnostic({
            timestampMs: effectiveNowMs,
            kind: 'INVALIDATED',
            ruleId,
            semanticId: state.activeMessage.semanticId,
            reason: 'Live tracking became unreliable or mismatched.',
          });
          state.activeMessage = null;
          state.conditionFirstSeenAtMs = null;
          state.conditionClearedAtMs = null;
        }
      }
    }

    const applicableRules = this.registry.listApplicableRules(
      context.expectedExerciseId,
    );
    const suppressed: SuppressedFeedbackRecord[] = [];
    const newEvents: FeedbackMessage[] = [];

    for (const registered of applicableRules) {
      const state = this.getOrCreateRuleState(registered.rule.id);

      // 1. Expire timed messages whose maxDisplayDurationMs has elapsed
      if (
        state.activeMessage &&
        state.activeMessage.expiresAtMs !== null &&
        effectiveNowMs >= state.activeMessage.expiresAtMs
      ) {
        this.pushDiagnostic({
          timestampMs: effectiveNowMs,
          kind: 'EXPIRED',
          ruleId: registered.rule.id,
          semanticId: state.activeMessage.semanticId,
          reason: 'Message reached maxDisplayDurationMs.',
        });
        state.activeMessage = null;
      }

      // 2. Check enabled / corrective approval gate
      const gateFailure = this.checkRuleGates(
        registered,
        context,
        outputMatchesExpected,
        isLiveTrackingReliable,
      );

      if (gateFailure !== null) {
        suppressed.push({
          ruleId: registered.rule.id,
          category: registered.rule.category,
          availability: gateFailure.availability,
          reason: gateFailure.reason,
          timestampMs: effectiveNowMs,
        });

        // Clear any pending debounce and expire measurement-dependent active message
        state.conditionFirstSeenAtMs = null;
        if (state.activeMessage && state.activeMessage.dependsOnLiveMeasurement) {
          state.activeMessage = null;
        }
        continue;
      }

      // 3. Evaluate rule candidate
      const candidate = registered.rule.evaluate(context);
      const timing = registered.config.timing;

      if (candidate === null) {
        state.conditionFirstSeenAtMs = null;

        if (state.activeMessage && state.activeMessage.isPersistentStatus) {
          if (state.conditionClearedAtMs === null) {
            state.conditionClearedAtMs = effectiveNowMs;
          }
          const clearedElapsed = effectiveNowMs - state.conditionClearedAtMs;
          const pastMinDisplay =
            effectiveNowMs >= state.activeMessage.minDisplayUntilMs ||
            state.activeMessage.dependsOnLiveMeasurement;
          if (clearedElapsed >= timing.exitDebounceMs && pastMinDisplay) {
            state.activeMessage = null;
            state.conditionClearedAtMs = null;
          }
        }
        continue;
      }

      // Condition holds
      state.conditionClearedAtMs = null;

      // 4. One-time event key deduplication
      if (candidate.eventKey && this.emittedEventKeys.has(candidate.eventKey)) {
        continue;
      }

      // If this persistent rule is already active with the same semanticId,
      // refresh its message text in place without re-emitting a new event.
      if (
        state.activeMessage &&
        state.activeMessage.isPersistentStatus &&
        state.activeMessage.semanticId === candidate.semanticId
      ) {
        state.activeMessage = {
          ...state.activeMessage,
          title: candidate.title,
          message: candidate.message,
          availability: candidate.availability,
          supportingDiagnostics: candidate.supportingDiagnostics,
        };
        continue;
      }

      // 5. Entry debounce
      if (state.conditionFirstSeenAtMs === null) {
        state.conditionFirstSeenAtMs = effectiveNowMs;
      }
      if (effectiveNowMs - state.conditionFirstSeenAtMs < timing.entryDebounceMs) {
        continue;
      }

      // 6. Per-rule cooldown
      if (
        state.lastEmittedAtMs !== null &&
        timing.cooldownMs > 0 &&
        effectiveNowMs - state.lastEmittedAtMs < timing.cooldownMs
      ) {
        suppressed.push({
          ruleId: registered.rule.id,
          category: registered.rule.category,
          availability: candidate.availability,
          reason: `Suppressed by cooldown (${timing.cooldownMs}ms).`,
          timestampMs: effectiveNowMs,
        });
        continue;
      }

      // 7. Emit stabilized FeedbackMessage
      this.eventCounter += 1;
      const eventId =
        candidate.eventKey ??
        `${registered.rule.id}:${candidate.semanticId}:${context.expectedTrackerGeneration}:${this.eventCounter}`;

      const emitted: FeedbackMessage = {
        semanticId: candidate.semanticId,
        eventId,
        ruleId: registered.rule.id,
        exerciseId: registered.rule.exerciseId,
        title: candidate.title,
        message: candidate.message,
        category: registered.rule.category,
        priority: registered.config.priority,
        timestampMs: effectiveNowMs,
        expiresAtMs:
          timing.maxDisplayDurationMs !== null
            ? effectiveNowMs + timing.maxDisplayDurationMs
            : null,
        minDisplayUntilMs: effectiveNowMs + timing.minDisplayDurationMs,
        availability: candidate.availability,
        measurementAvailability: context.output
          ? { ...context.output.measurementAvailability }
          : {},
        trackerGeneration: context.expectedTrackerGeneration,
        workoutId: context.workoutSession?.id ?? null,
        setId: context.workoutSession?.activeSet?.id ?? null,
        isPersistentStatus: candidate.isPersistentStatus,
        dependsOnLiveMeasurement: candidate.dependsOnLiveMeasurement,
        visualEligible: registered.config.visualEligible,
        voiceEligible: registered.config.voiceEligible,
        validationStatus: registered.rule.validation.approvalStatus,
        supportingDiagnostics: candidate.supportingDiagnostics,
      };

      state.activeMessage = emitted;
      state.lastEmittedAtMs = effectiveNowMs;
      if (candidate.eventKey) {
        this.rememberEventKey(candidate.eventKey);
      }

      newEvents.push(emitted);
      this.pushDiagnostic({
        timestampMs: effectiveNowMs,
        kind: 'EMITTED',
        ruleId: registered.rule.id,
        semanticId: emitted.semanticId,
        reason: emitted.title,
      });
    }

    // 8. Priority arbitration (prevent contradictory instructions)
    const allActive: FeedbackMessage[] = [];
    for (const state of this.ruleStates.values()) {
      if (state.activeMessage) {
        allActive.push(state.activeMessage);
      }
    }

    allActive.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.timestampMs - a.timestampMs;
    });

    const primaryCandidates = allActive.filter(
      (m) =>
        m.visualEligible &&
        m.category !== FeedbackCategory.WORKOUT_EVENT &&
        m.category !== FeedbackCategory.MOVEMENT_EVENT,
    );
    const milestoneCandidates = allActive.filter(
      (m) =>
        m.visualEligible &&
        (m.category === FeedbackCategory.WORKOUT_EVENT ||
          m.category === FeedbackCategory.MOVEMENT_EVENT),
    );

    const primaryMessage = primaryCandidates[0] ?? null;
    const milestoneMessage = milestoneCandidates[0] ?? null;

    const overallAvailability = this.computeOverallAvailability(
      context,
      outputMatchesExpected,
      isLiveTrackingReliable,
      primaryMessage,
    );

    return {
      timestampMs: effectiveNowMs,
      overallAvailability,
      primaryMessage,
      milestoneMessage,
      activeMessages: allActive,
      newEvents,
      suppressed,
      diagnosticHistory: this.getDiagnosticHistory(),
    };
  }

  // -------------------------------------------------------------------------
  // Internal Gating & Diagnostics
  // -------------------------------------------------------------------------

  private checkRuleGates(
    registered: RegisteredFeedbackRule,
    context: FeedbackEvaluationContext,
    outputMatchesExpected: boolean,
    isLiveTrackingReliable: boolean,
  ): { availability: FeedbackAvailabilityStatus; reason: string } | null {
    const { rule, config } = registered;

    if (!config.enabled) {
      return {
        availability: FeedbackAvailabilityStatus.NOT_CONFIGURED,
        reason: `Rule '${rule.id}' is disabled.`,
      };
    }

    if (rule.category === FeedbackCategory.TECHNIQUE_CORRECTION) {
      if (!this.allowApprovedCorrectiveRules) {
        return {
          availability: FeedbackAvailabilityStatus.NOT_CONFIGURED,
          reason:
            'Corrective technique feedback is disabled by engine configuration.',
        };
      }
      const approval = checkCorrectiveRuleApproval(rule);
      if (!approval.eligible) {
        return {
          availability: FeedbackAvailabilityStatus.NOT_CONFIGURED,
          reason:
            approval.reason ??
            'Corrective technique rule lacks required validation approval.',
        };
      }
    }

    if (rule.requiresReliableTracking) {
      if (!context.isPersonDetected) {
        return {
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          reason: 'No person detected.',
        };
      }
      if (context.isStale) {
        return {
          availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
          reason: 'Pose measurements are stale.',
        };
      }
      if (!outputMatchesExpected || !context.output) {
        return {
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          reason: 'Tracker output does not match active exercise or generation.',
        };
      }
      if (!isLiveTrackingReliable) {
        return {
          availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
          reason: 'Tracking reliability gate not satisfied.',
        };
      }
    }

    // Camera view gate
    if (rule.supportedCameraViews && rule.supportedCameraViews.length > 0) {
      const view = context.output?.reliability.cameraView;
      if (!view || !rule.supportedCameraViews.includes(view)) {
        return {
          availability: FeedbackAvailabilityStatus.UNSUPPORTED_CAMERA_VIEW,
          reason: `Camera view '${String(view ?? 'UNKNOWN')}' is unsupported for rule '${rule.id}'.`,
        };
      }
    }

    // Movement stage gate
    if (rule.applicableStages && rule.applicableStages.length > 0) {
      const stage = context.output?.stage.stage;
      if (!stage || !rule.applicableStages.includes(stage)) {
        return {
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          reason: `Movement stage '${String(stage ?? 'UNKNOWN')}' is outside applicable stages.`,
        };
      }
    }

    // Required measurement availability gate
    if (rule.requiredMeasurements.length > 0) {
      if (!outputMatchesExpected || !context.output) {
        return {
          availability: FeedbackAvailabilityStatus.CANNOT_ASSESS,
          reason: 'Required measurements unavailable without matching tracker output.',
        };
      }
      for (const key of rule.requiredMeasurements) {
        const entry = context.output.measurementAvailability[key];
        if (
          !entry ||
          !entry.isAvailable ||
          entry.status !== MeasurementAvailabilityStatus.AVAILABLE
        ) {
          return {
            availability: FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT,
            reason: `Required measurement '${key}' is ${String(entry?.status ?? 'MISSING')}.`,
          };
        }
      }
    }

    return null;
  }

  private computeOverallAvailability(
    context: FeedbackEvaluationContext,
    outputMatchesExpected: boolean,
    isLiveTrackingReliable: boolean,
    primaryMessage: FeedbackMessage | null,
  ): FeedbackAvailabilityStatus {
    if (!context.isPersonDetected || !outputMatchesExpected || !context.output) {
      return FeedbackAvailabilityStatus.CANNOT_ASSESS;
    }
    if (context.isStale || !isLiveTrackingReliable) {
      return FeedbackAvailabilityStatus.UNRELIABLE_MEASUREMENT;
    }
    if (primaryMessage) {
      return primaryMessage.availability;
    }
    return FeedbackAvailabilityStatus.AVAILABLE;
  }

  private getOrCreateRuleState(ruleId: FeedbackRuleId): RuleRuntimeState {
    let state = this.ruleStates.get(ruleId);
    if (!state) {
      state = {
        conditionFirstSeenAtMs: null,
        conditionClearedAtMs: null,
        lastEmittedAtMs: null,
        activeMessage: null,
      };
      this.ruleStates.set(ruleId, state);
    }
    return state;
  }

  private rememberEventKey(key: string): void {
    this.emittedEventKeys.add(key);
    if (this.emittedEventKeys.size > this.maxDeduplicatedEventKeys) {
      const oldest = this.emittedEventKeys.values().next().value;
      if (oldest !== undefined) {
        this.emittedEventKeys.delete(oldest);
      }
    }
  }

  private pushDiagnostic(entry: FeedbackDiagnosticEntry): void {
    this.diagnosticHistory.push(entry);
    if (this.diagnosticHistory.length > this.maxDiagnosticHistory) {
      this.diagnosticHistory.shift();
    }
  }
}
