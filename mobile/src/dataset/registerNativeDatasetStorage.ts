/**
 * Native Expo FileSystem Dataset Storage Bootstrap (STEP 6.2.1a, Task 3).
 *
 * Registers `ExpoDatasetFileStore` backed by `FileSystem.documentDirectory`
 * on Android and iOS before any `DatasetRepository` is constructed or hydrated.
 *
 * IMPORTANT: Only import from React Native app entrypoints (`index.ts` / `App.tsx`)
 * — never from framework-independent Node 22 test paths.
 */

import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';

import {
  createDefaultDatasetFileStore,
  registerPersistentDatasetFileStore,
} from './datasetRepository';
import { createExpoDatasetFileStore } from './expoDatasetFileStore';

export interface NativeDatasetStorageInitResult {
  initialized: boolean;
  backendName: string;
  isDurableFileStore: boolean;
  error?: string;
}

let hasInitialized = false;
let lastResult: NativeDatasetStorageInitResult | null = null;

/**
 * Idempotently registers `expo-file-system` persistent documentDirectory
 * storage on Android and iOS. Never falsely reports `isDurableFileStore: true`
 * if `documentDirectory` is unavailable.
 */
export function initializeNativeDatasetStorage(): NativeDatasetStorageInitResult {
  if (hasInitialized && lastResult) {
    return lastResult;
  }

  if (
    (Platform.OS === 'android' || Platform.OS === 'ios') &&
    FileSystem.documentDirectory
  ) {
    try {
      const store = createExpoDatasetFileStore(FileSystem);
      registerPersistentDatasetFileStore(store);
      hasInitialized = true;
      lastResult = {
        initialized: true,
        backendName: store.backendName,
        isDurableFileStore: store.isPersistent,
      };
      return lastResult;
    } catch (err) {
      const fallback = createDefaultDatasetFileStore();
      hasInitialized = true;
      lastResult = {
        initialized: false,
        backendName: fallback.backendName,
        isDurableFileStore: fallback.isPersistent,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to initialize Expo FileSystem dataset store.',
      };
      return lastResult;
    }
  }

  const fallback = createDefaultDatasetFileStore();
  hasInitialized = true;
  lastResult = {
    initialized: true,
    backendName: fallback.backendName,
    isDurableFileStore: fallback.isPersistent,
  };
  return lastResult;
}
