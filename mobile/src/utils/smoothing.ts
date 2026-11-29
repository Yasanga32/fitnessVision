/**
 * Lightweight temporal smoothing for real-time joint angles in React Native.
 *
 * Uses an Exponential Moving Average (EMA) per joint to damp frame-to-frame
 * landmark jitter while keeping latency low (~1.2 frames), and supports resetting
 * individual joints or all joints whenever tracking is lost so stale values
 * are never reused.
 *
 * Direct TypeScript port of Python `doc/smoothing.py`.
 */

export class AngleSmoother {
  private alpha: number;
  private values: Map<string, number> = new Map();

  /**
   * @param alpha Smoothing factor in (0.0, 1.0]. Higher values follow rapid
   *              motion with less delay; lower values smooth jitter more strongly.
   *              Default 0.45 balances low lag with jitter reduction.
   */
  constructor(alpha: number = 0.45) {
    if (alpha <= 0.0 || alpha > 1.0) {
      throw new Error('alpha must be in the range (0.0, 1.0].');
    }
    this.alpha = alpha;
  }

  /**
   * Update and return the smoothed angle for `key`.
   */
  update(key: string, rawAngle: number): number {
    const prev = this.values.get(key);
    let smoothed: number;
    if (prev === undefined) {
      smoothed = rawAngle;
    } else {
      smoothed = this.alpha * rawAngle + (1.0 - this.alpha) * prev;
    }
    this.values.set(key, smoothed);
    return smoothed;
  }

  /**
   * Return the current smoothed value for `key`, or null if unset/reset.
   */
  get(key: string): number | null {
    const val = this.values.get(key);
    return val !== undefined ? val : null;
  }

  /**
   * Clear the smoothed state for one joint after tracking loss or invalid measurement.
   */
  reset(key: string): void {
    this.values.delete(key);
  }

  /**
   * Clear all smoothed joint states (e.g. when no pose is detected or camera resets).
   */
  resetAll(): void {
    this.values.clear();
  }

  /**
   * Get snapshot of all currently active smoothed values.
   */
  getAll(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [k, v] of this.values.entries()) {
      result[k] = v;
    }
    return result;
  }
}
