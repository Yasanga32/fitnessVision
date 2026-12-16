/**
 * Pure, injectable AsyncStorage adapter implementing `KeyValueStorage` (STEP 6.1.5a).
 *
 * Framework-independent: accepts any `AsyncStorageLike` implementation so it can
 * be unit-tested in Node 22 with an injected mock without loading React Native
 * native modules.
 *
 * Intentionally omits `clear()` so unrelated application keys can never be wiped.
 */

import type { KeyValueStorage } from './workoutStorage.ts';

export interface AsyncStorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export class AsyncStorageWorkoutAdapter implements KeyValueStorage {
  public readonly backendName = 'async-storage';
  public readonly isPersistent = true;
  private readonly asyncStorage: AsyncStorageLike;

  constructor(asyncStorage: AsyncStorageLike) {
    if (
      !asyncStorage ||
      typeof asyncStorage.getItem !== 'function' ||
      typeof asyncStorage.setItem !== 'function' ||
      typeof asyncStorage.removeItem !== 'function'
    ) {
      throw new Error('Invalid AsyncStorage implementation provided.');
    }
    this.asyncStorage = asyncStorage;
  }

  public async getItem(key: string): Promise<string | null> {
    if (!key) {
      throw new Error('Storage key must be a non-empty string.');
    }
    const value = await this.asyncStorage.getItem(key);
    return value ?? null;
  }

  public async setItem(key: string, value: string): Promise<void> {
    if (!key) {
      throw new Error('Storage key must be a non-empty string.');
    }
    await this.asyncStorage.setItem(key, value);
  }

  public async removeItem(key: string): Promise<void> {
    if (!key) {
      throw new Error('Storage key must be a non-empty string.');
    }
    await this.asyncStorage.removeItem(key);
  }
}

export function createAsyncStorageWorkoutAdapter(
  asyncStorage: AsyncStorageLike,
): KeyValueStorage {
  return new AsyncStorageWorkoutAdapter(asyncStorage);
}
