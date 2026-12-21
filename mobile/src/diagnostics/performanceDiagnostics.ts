/**
 * Lightweight, Bounded, Privacy-Preserving Development Performance Diagnostics
 * (STEP 7.11, Section 9).
 *
 * - Strictly disabled (no-op) in production builds (`enabled === false`).
 * - Uses fixed-capacity ring buffers so memory usage is O(1) bounded.
 * - Never records raw camera frames, landmarks, credentials, or user PII.
 */

export interface MetricSummary {
  readonly count: number;
  readonly avgMs: number;
  readonly maxMs: number;
  readonly p95Ms: number;
  readonly lastMs: number;
}

export interface PerformanceDiagnosticsSnapshot {
  readonly enabled: boolean;
  readonly framesReceived: number;
  readonly droppedFrames: number;
  readonly staleFrames: number;
  readonly duplicateFramesRejected: number;
  readonly activeListeners: number;
  readonly activeTimers: number;
  readonly reactRenderCounts: Readonly<Record<string, number>>;
  readonly poseProcessing: MetricSummary;
  readonly trackerProcessing: MetricSummary;
  readonly analyticsComputation: MetricSummary;
  readonly storageRead: MetricSummary;
  readonly storageWrite: MetricSummary;
}

const DEFAULT_BUFFER_CAPACITY = 120;

class BoundedDurationRing {
  private readonly capacity: number;
  private readonly samples: number[] = [];
  private cursor = 0;
  private totalCount = 0;
  private lastMs = 0;

  constructor(capacity: number = DEFAULT_BUFFER_CAPACITY) {
    this.capacity = Math.max(8, capacity);
  }

  record(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    this.lastMs = durationMs;
    this.totalCount += 1;
    if (this.samples.length < this.capacity) {
      this.samples.push(durationMs);
    } else {
      this.samples[this.cursor] = durationMs;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
  }

  getSummary(): MetricSummary {
    if (this.samples.length === 0) {
      return { count: 0, avgMs: 0, maxMs: 0, p95Ms: 0, lastMs: 0 };
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    let sum = 0;
    for (let i = 0; i < sorted.length; i++) {
      sum += sorted[i];
    }
    const p95Index = Math.min(
      sorted.length - 1,
      Math.floor(sorted.length * 0.95),
    );
    return {
      count: this.totalCount,
      avgMs: Number((sum / sorted.length).toFixed(2)),
      maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
      p95Ms: Number(sorted[p95Index].toFixed(2)),
      lastMs: Number(this.lastMs.toFixed(2)),
    };
  }

  reset(): void {
    this.samples.length = 0;
    this.cursor = 0;
    this.totalCount = 0;
    this.lastMs = 0;
  }
}

function isDevRuntime(): boolean {
  try {
    const g = globalThis as unknown as { __DEV__?: unknown };
    return g.__DEV__ === true;
  } catch {
    return false;
  }
}

export class PerformanceDiagnosticsCollector {
  private readonly enabled: boolean;
  private framesReceived = 0;
  private droppedFrames = 0;
  private staleFrames = 0;
  private duplicateFramesRejected = 0;
  private activeListeners = 0;
  private activeTimers = 0;
  private readonly reactRenderCounts = new Map<string, number>();

  private readonly poseRing: BoundedDurationRing;
  private readonly trackerRing: BoundedDurationRing;
  private readonly analyticsRing: BoundedDurationRing;
  private readonly storageReadRing: BoundedDurationRing;
  private readonly storageWriteRing: BoundedDurationRing;

  constructor(options: { enabled?: boolean; bufferCapacity?: number } = {}) {
    this.enabled = options.enabled ?? isDevRuntime();
    const cap = options.bufferCapacity ?? DEFAULT_BUFFER_CAPACITY;
    this.poseRing = new BoundedDurationRing(cap);
    this.trackerRing = new BoundedDurationRing(cap);
    this.analyticsRing = new BoundedDurationRing(cap);
    this.storageReadRing = new BoundedDurationRing(cap);
    this.storageWriteRing = new BoundedDurationRing(cap);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  recordFrameArrival(options?: {
    dropped?: boolean;
    stale?: boolean;
    duplicate?: boolean;
  }): void {
    if (!this.enabled) return;
    this.framesReceived += 1;
    if (options?.dropped) this.droppedFrames += 1;
    if (options?.stale) this.staleFrames += 1;
    if (options?.duplicate) this.duplicateFramesRejected += 1;
  }

  recordPoseDurationMs(durationMs: number): void {
    if (!this.enabled) return;
    this.poseRing.record(durationMs);
  }

  recordTrackerDurationMs(durationMs: number): void {
    if (!this.enabled) return;
    this.trackerRing.record(durationMs);
  }

  recordAnalyticsDurationMs(durationMs: number): void {
    if (!this.enabled) return;
    this.analyticsRing.record(durationMs);
  }

  recordStorageReadMs(durationMs: number): void {
    if (!this.enabled) return;
    this.storageReadRing.record(durationMs);
  }

  recordStorageWriteMs(durationMs: number): void {
    if (!this.enabled) return;
    this.storageWriteRing.record(durationMs);
  }

  recordRender(componentName: string): void {
    if (!this.enabled) return;
    if (!this.reactRenderCounts.has(componentName) && this.reactRenderCounts.size >= 32) {
      return;
    }
    this.reactRenderCounts.set(
      componentName,
      (this.reactRenderCounts.get(componentName) ?? 0) + 1,
    );
  }

  adjustActiveListeners(delta: number): void {
    if (!this.enabled) return;
    this.activeListeners = Math.max(0, this.activeListeners + delta);
  }

  adjustActiveTimers(delta: number): void {
    if (!this.enabled) return;
    this.activeTimers = Math.max(0, this.activeTimers + delta);
  }

  getSnapshot(): PerformanceDiagnosticsSnapshot {
    const renders: Record<string, number> = {};
    this.reactRenderCounts.forEach((v, k) => {
      renders[k] = v;
    });
    return {
      enabled: this.enabled,
      framesReceived: this.framesReceived,
      droppedFrames: this.droppedFrames,
      staleFrames: this.staleFrames,
      duplicateFramesRejected: this.duplicateFramesRejected,
      activeListeners: this.activeListeners,
      activeTimers: this.activeTimers,
      reactRenderCounts: renders,
      poseProcessing: this.poseRing.getSummary(),
      trackerProcessing: this.trackerRing.getSummary(),
      analyticsComputation: this.analyticsRing.getSummary(),
      storageRead: this.storageReadRing.getSummary(),
      storageWrite: this.storageWriteRing.getSummary(),
    };
  }

  reset(): void {
    this.framesReceived = 0;
    this.droppedFrames = 0;
    this.staleFrames = 0;
    this.duplicateFramesRejected = 0;
    this.activeListeners = 0;
    this.activeTimers = 0;
    this.reactRenderCounts.clear();
    this.poseRing.reset();
    this.trackerRing.reset();
    this.analyticsRing.reset();
    this.storageReadRing.reset();
    this.storageWriteRing.reset();
  }
}

export const devPerformanceDiagnostics = new PerformanceDiagnosticsCollector();
