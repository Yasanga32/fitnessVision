/**
 * Native React Native storage bootstrap (STEP 6.1.5a).
 *
 * Registers `@react-native-async-storage/async-storage` as the durable default
 * `KeyValueStorage` provider on Android and iOS before any `WorkoutRepository`
 * is constructed or hydrated.
 *
 * IMPORTANT: Only import this module from React Native app entrypoints
 * (`index.ts` / `App.tsx`) — never from framework-independent Node 22 test paths.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { createAsyncStorageWorkoutAdapter } from './asyncStorageAdapter';
import {
  createDefaultWorkoutStorage,
  registerPersistentWorkoutStorage,
} from './workoutStorage';

export interface NativeStorageInitResult {
  initialized: boolean;
  backendName: string;
  isPersistent: boolean;
  error?: string;
}

let hasInitialized = false;
let lastInitResult: NativeStorageInitResult | null = null;

/**
 * Idempotently registers AsyncStorage on Android and iOS while preserving
 * `web-local-storage` on web. Never falsely reports `isPersistent: true` if
 * registration fails.
 */
export function initializeNativeWorkoutStorage(): NativeStorageInitResult {
  if (hasInitialized && lastInitResult) {
    return lastInitResult;
  }

  if (Platform.OS === 'android' || Platform.OS === 'ios') {
    try {
      const adapter = createAsyncStorageWorkoutAdapter(AsyncStorage);
      registerPersistentWorkoutStorage(adapter);
      hasInitialized = true;
      lastInitResult = {
        initialized: true,
        backendName: adapter.backendName,
        isPersistent: adapter.isPersistent,
      };
      return lastInitResult;
    } catch (err) {
      const fallback = createDefaultWorkoutStorage();
      hasInitialized = true;
      lastInitResult = {
        initialized: false,
        backendName: fallback.backendName,
        isPersistent: fallback.isPersistent,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to initialize native AsyncStorage adapter.',
      };
      return lastInitResult;
    }
  }

  // On web (or non-mobile), preserve existing default resolution (web localStorage or fallback)
  const resolved = createDefaultWorkoutStorage();
  hasInitialized = true;
  lastInitResult = {
    initialized: true,
    backendName: resolved.backendName,
    isPersistent: resolved.isPersistent,
  };
  return lastInitResult;
}
