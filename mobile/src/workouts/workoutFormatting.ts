/**
 * Pure formatting helpers for workout durations and timestamps (STEP 6.1.5).
 */

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0:00';
  }
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const secStr = seconds < 10 ? `0${seconds}` : `${seconds}`;
  if (hours > 0) {
    const minStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${minStr}:${secStr}`;
  }
  return `${minutes}:${secStr}`;
}

export function formatSecondsClock(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    return '0:00';
  }
  const rounded = Math.ceil(totalSec);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${seconds < 10 ? `0${seconds}` : `${seconds}`}`;
}

export function formatWorkoutTimestamp(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    return 'Unknown date';
  }
  const date = new Date(epochMs);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
