/**
 * Native Expo SecureStore Registration (STEP 7.3.1, Section 2).
 *
 * Isolated from framework-independent Node 22 tests (same pattern as
 * `registerNativeWorkoutStorage.ts` and `registerNativeDatasetStorage.ts`).
 *
 * Registers `ExpoSecureStoreAdapter` during App startup before `useAuth`
 * hydrates. If `expo-secure-store` is unavailable on the current platform
 * (e.g., unsupported web environment), it does NOT silently fall back to
 * plaintext AsyncStorage; instead, secure persistence remains unregistered and
 * Guest Mode continues working safely.
 */

import * as SecureStore from 'expo-secure-store';
import {
  ExpoSecureStoreAdapter,
  registerSecureSessionStorage,
} from './secureSessionStorage';

let initialized = false;

export function initializeNativeSecureStorage(): boolean {
  if (initialized) {
    return true;
  }

  try {
    if (
      typeof SecureStore.getItemAsync === 'function' &&
      typeof SecureStore.setItemAsync === 'function' &&
      typeof SecureStore.deleteItemAsync === 'function'
    ) {
      registerSecureSessionStorage(new ExpoSecureStoreAdapter(SecureStore));
      initialized = true;
      return true;
    }
  } catch {
    // Do not fall back to plaintext AsyncStorage; Guest Mode stays available.
  }

  return false;
}
