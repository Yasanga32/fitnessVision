/**
 * Deadline-based rest timer with injectable clock (STEP 6.1.5).
 *
 * Uses absolute epoch timestamps (`deadlineMs`) rather than naive 1-second
 * decrement counters so app backgrounding, foregrounding, and delayed JS
 * timer callbacks compute accurate remaining time.
 *
 * Includes backward device-clock jump protection and guarantees at-most-once
 * completion notification.
 */

import { RestTimerStatus } from '../types/workout.ts';
import type { RestTimerState } from '../types/workout.ts';

export type RestTimerClock = () => number;

export interface RestTimerOptions {
  clock?: RestTimerClock;
  onComplete?: (state: RestTimerState) => void;
}

export interface RestTimerTickResult {
  state: RestTimerState;
  completedJustNow: boolean;
}

export function createIdleRestTimerState(configuredDurationSec = 0): RestTimerState {
  const safeDuration = normalizeNonNegativeSeconds(configuredDurationSec);
  return {
    status: RestTimerStatus.IDLE,
    configuredDurationSec: safeDuration,
    remainingSec: 0,
    elapsedMs: 0,
    startedAtMs: null,
    deadlineMs: null,
    pausedAtMs: null,
    totalAddedSec: 0,
  };
}

function normalizeNonNegativeSeconds(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

export class RestTimer {
  private readonly clock: RestTimerClock;
  private onComplete?: (state: RestTimerState) => void;

  private state: RestTimerState;
  private pausedRemainingMs = 0;
  private lastTickMs: number | null = null;
  private lastRemainingMs = 0;
  private completionNotified = false;

  constructor(options: RestTimerOptions = {}) {
    this.clock = options.clock ?? (() => Date.now());
    this.onComplete = options.onComplete;
    this.state = createIdleRestTimerState(0);
  }

  public setOnComplete(callback?: (state: RestTimerState) => void): void {
    this.onComplete = callback;
  }

  public getState(): RestTimerState {
    return { ...this.state };
  }

  public start(durationSec: number): RestTimerTickResult {
    const safeDurationSec = normalizeNonNegativeSeconds(durationSec);
    const now = this.clock();

    if (safeDurationSec === 0) {
      this.state = {
        status: RestTimerStatus.COMPLETED,
        configuredDurationSec: 0,
        remainingSec: 0,
        elapsedMs: 0,
        startedAtMs: now,
        deadlineMs: null,
        pausedAtMs: null,
        totalAddedSec: 0,
      };
      this.pausedRemainingMs = 0;
      this.lastTickMs = now;
      this.lastRemainingMs = 0;
      this.completionNotified = true;
      const snapshot = this.getState();
      this.onComplete?.(snapshot);
      return { state: snapshot, completedJustNow: true };
    }

    const durationMs = safeDurationSec * 1000;
    this.state = {
      status: RestTimerStatus.RUNNING,
      configuredDurationSec: safeDurationSec,
      remainingSec: safeDurationSec,
      elapsedMs: 0,
      startedAtMs: now,
      deadlineMs: now + durationMs,
      pausedAtMs: null,
      totalAddedSec: 0,
    };
    this.pausedRemainingMs = 0;
    this.lastTickMs = now;
    this.lastRemainingMs = durationMs;
    this.completionNotified = false;

    return { state: this.getState(), completedJustNow: false };
  }

  public tick(): RestTimerTickResult {
    if (this.state.status !== RestTimerStatus.RUNNING || this.state.deadlineMs === null) {
      return { state: this.getState(), completedJustNow: false };
    }

    const now = this.clock();

    // Detect backward device clock jump: preserve monotonic remaining time
    // instead of letting remaining time artificially grow.
    if (this.lastTickMs !== null && now < this.lastTickMs) {
      this.state = {
        ...this.state,
        deadlineMs: now + this.lastRemainingMs,
      };
      this.lastTickMs = now;
      return { state: this.getState(), completedJustNow: false };
    }

    const rawRemainingMs = this.state.deadlineMs - now;
    const stepMs = this.lastTickMs !== null ? Math.max(0, now - this.lastTickMs) : 0;
    this.lastTickMs = now;

    if (rawRemainingMs <= 0) {
      const totalPlannedMs =
        (this.state.configuredDurationSec + this.state.totalAddedSec) * 1000;
      const finalElapsedMs = Math.max(
        this.state.elapsedMs + Math.min(stepMs, this.lastRemainingMs),
        totalPlannedMs,
      );
      this.state = {
        ...this.state,
        status: RestTimerStatus.COMPLETED,
        remainingSec: 0,
        elapsedMs: finalElapsedMs,
        deadlineMs: null,
        pausedAtMs: null,
      };
      this.lastRemainingMs = 0;

      const shouldNotify = !this.completionNotified;
      this.completionNotified = true;
      const snapshot = this.getState();
      if (shouldNotify) {
        this.onComplete?.(snapshot);
      }
      return { state: snapshot, completedJustNow: shouldNotify };
    }

    this.lastRemainingMs = rawRemainingMs;
    const remainingSec = Math.ceil(rawRemainingMs / 1000);
    this.state = {
      ...this.state,
      remainingSec,
      elapsedMs: this.state.elapsedMs + stepMs,
    };

    return { state: this.getState(), completedJustNow: false };
  }

  public pause(): RestTimerState {
    if (this.state.status !== RestTimerStatus.RUNNING) {
      return this.getState();
    }

    const tickResult = this.tick();
    if (tickResult.completedJustNow || this.state.status !== RestTimerStatus.RUNNING) {
      return this.getState();
    }

    const now = this.clock();
    this.pausedRemainingMs = Math.max(
      0,
      this.state.deadlineMs !== null ? this.state.deadlineMs - now : this.lastRemainingMs,
    );
    this.lastRemainingMs = this.pausedRemainingMs;
    this.state = {
      ...this.state,
      status: RestTimerStatus.PAUSED,
      remainingSec: Math.ceil(this.pausedRemainingMs / 1000),
      deadlineMs: null,
      pausedAtMs: now,
    };
    return this.getState();
  }

  public resume(): RestTimerState {
    if (this.state.status !== RestTimerStatus.PAUSED) {
      return this.getState();
    }

    const now = this.clock();
    if (this.pausedRemainingMs <= 0) {
      this.state = {
        ...this.state,
        status: RestTimerStatus.COMPLETED,
        remainingSec: 0,
        deadlineMs: null,
        pausedAtMs: null,
      };
      const shouldNotify = !this.completionNotified;
      this.completionNotified = true;
      const snapshot = this.getState();
      if (shouldNotify) {
        this.onComplete?.(snapshot);
      }
      return snapshot;
    }

    this.lastTickMs = now;
    this.lastRemainingMs = this.pausedRemainingMs;
    this.state = {
      ...this.state,
      status: RestTimerStatus.RUNNING,
      remainingSec: Math.ceil(this.pausedRemainingMs / 1000),
      deadlineMs: now + this.pausedRemainingMs,
      pausedAtMs: null,
    };
    return this.getState();
  }

  public skip(): RestTimerState {
    if (
      this.state.status !== RestTimerStatus.RUNNING &&
      this.state.status !== RestTimerStatus.PAUSED
    ) {
      return this.getState();
    }

    if (this.state.status === RestTimerStatus.RUNNING) {
      const tickResult = this.tick();
      if (tickResult.completedJustNow) {
        return this.getState();
      }
    }

    this.completionNotified = true;
    this.pausedRemainingMs = 0;
    this.lastRemainingMs = 0;
    this.state = {
      ...this.state,
      status: RestTimerStatus.SKIPPED,
      remainingSec: 0,
      deadlineMs: null,
      pausedAtMs: null,
    };
    return this.getState();
  }

  public addTime(deltaSec: number): RestTimerState {
    const safeDeltaSec = normalizeNonNegativeSeconds(deltaSec);
    if (safeDeltaSec === 0) {
      return this.getState();
    }

    if (this.state.status === RestTimerStatus.RUNNING) {
      const tickResult = this.tick();
      if (tickResult.completedJustNow || this.state.deadlineMs === null) {
        return this.getState();
      }
      const deltaMs = safeDeltaSec * 1000;
      const nextDeadlineMs = this.state.deadlineMs + deltaMs;
      const now = this.clock();
      const nextRemainingMs = Math.max(0, nextDeadlineMs - now);
      this.lastRemainingMs = nextRemainingMs;
      this.state = {
        ...this.state,
        deadlineMs: nextDeadlineMs,
        remainingSec: Math.ceil(nextRemainingMs / 1000),
        totalAddedSec: this.state.totalAddedSec + safeDeltaSec,
      };
      return this.getState();
    }

    if (this.state.status === RestTimerStatus.PAUSED) {
      const deltaMs = safeDeltaSec * 1000;
      this.pausedRemainingMs += deltaMs;
      this.lastRemainingMs = this.pausedRemainingMs;
      this.state = {
        ...this.state,
        remainingSec: Math.ceil(this.pausedRemainingMs / 1000),
        totalAddedSec: this.state.totalAddedSec + safeDeltaSec,
      };
      return this.getState();
    }

    return this.getState();
  }

  public reset(configuredDurationSec = 0): RestTimerState {
    this.state = createIdleRestTimerState(configuredDurationSec);
    this.pausedRemainingMs = 0;
    this.lastTickMs = null;
    this.lastRemainingMs = 0;
    this.completionNotified = false;
    return this.getState();
  }

  /**
   * Restores a persisted rest timer snapshot (e.g., after app restart).
   * If a running deadline already passed while the app was closed, marks the
   * timer COMPLETED immediately and reports `completedJustNow: true`.
   */
  public restoreFromSnapshot(snapshot: RestTimerState): RestTimerTickResult {
    const now = this.clock();
    const safeConfigured = normalizeNonNegativeSeconds(snapshot.configuredDurationSec);
    const safeAdded = normalizeNonNegativeSeconds(snapshot.totalAddedSec);
    const safeElapsed = Number.isFinite(snapshot.elapsedMs) && snapshot.elapsedMs > 0
      ? snapshot.elapsedMs
      : 0;

    if (snapshot.status === RestTimerStatus.RUNNING && snapshot.deadlineMs !== null) {
      const remainingMs = snapshot.deadlineMs - now;
      if (remainingMs <= 0) {
        const totalPlannedMs = (safeConfigured + safeAdded) * 1000;
        this.state = {
          status: RestTimerStatus.COMPLETED,
          configuredDurationSec: safeConfigured,
          remainingSec: 0,
          elapsedMs: Math.max(safeElapsed, totalPlannedMs),
          startedAtMs: snapshot.startedAtMs,
          deadlineMs: null,
          pausedAtMs: null,
          totalAddedSec: safeAdded,
        };
        this.pausedRemainingMs = 0;
        this.lastTickMs = now;
        this.lastRemainingMs = 0;
        this.completionNotified = true;
        const restored = this.getState();
        this.onComplete?.(restored);
        return { state: restored, completedJustNow: true };
      }

      this.state = {
        status: RestTimerStatus.RUNNING,
        configuredDurationSec: safeConfigured,
        remainingSec: Math.ceil(remainingMs / 1000),
        elapsedMs: safeElapsed,
        startedAtMs: snapshot.startedAtMs,
        deadlineMs: snapshot.deadlineMs,
        pausedAtMs: null,
        totalAddedSec: safeAdded,
      };
      this.pausedRemainingMs = 0;
      this.lastTickMs = now;
      this.lastRemainingMs = remainingMs;
      this.completionNotified = false;
      return { state: this.getState(), completedJustNow: false };
    }

    if (snapshot.status === RestTimerStatus.PAUSED) {
      const remainingMs = normalizeNonNegativeSeconds(snapshot.remainingSec) * 1000;
      this.state = {
        status: RestTimerStatus.PAUSED,
        configuredDurationSec: safeConfigured,
        remainingSec: Math.ceil(remainingMs / 1000),
        elapsedMs: safeElapsed,
        startedAtMs: snapshot.startedAtMs,
        deadlineMs: null,
        pausedAtMs: snapshot.pausedAtMs ?? now,
        totalAddedSec: safeAdded,
      };
      this.pausedRemainingMs = remainingMs;
      this.lastTickMs = now;
      this.lastRemainingMs = remainingMs;
      this.completionNotified = false;
      return { state: this.getState(), completedJustNow: false };
    }

    this.state = {
      status: snapshot.status,
      configuredDurationSec: safeConfigured,
      remainingSec: 0,
      elapsedMs: safeElapsed,
      startedAtMs: snapshot.startedAtMs,
      deadlineMs: null,
      pausedAtMs: null,
      totalAddedSec: safeAdded,
    };
    this.pausedRemainingMs = 0;
    this.lastTickMs = now;
    this.lastRemainingMs = 0;
    this.completionNotified =
      snapshot.status === RestTimerStatus.COMPLETED ||
      snapshot.status === RestTimerStatus.SKIPPED;
    return { state: this.getState(), completedJustNow: false };
  }
}
