/**
 * Secure Authentication Session Storage Abstraction (STEP 7.3 / 7.3.1).
 *
 * Security invariants:
 * - Tokens are strictly isolated from general AsyncStorage keys.
 * - Never silently falls back to plaintext AsyncStorage for authenticated
 *   production sessions.
 * - Platform-backed storage (`ExpoSecureStoreAdapter`) uses iOS Keychain and
 *   Android Keystore-backed encrypted preferences via `expo-secure-store`.
 *   Actual hardware-enclave attestation depends on the physical device OS and
 *   is documented transparently rather than assumed.
 */

export const AUTH_SESSION_STORAGE_KEY = 'fitnessVision.authSession.v1' as const;

export interface SecureSessionStorage {
  readonly backendName: string;
  readonly isPersistent: boolean;
  /** True when backed by OS secure storage (iOS Keychain / Android Keystore via expo-secure-store). */
  readonly isPlatformSecure: boolean;
  /** Kept for backward compatibility; equals `isPlatformSecure`. */
  readonly isHardwareBacked: boolean;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export class InMemorySecureSessionStorage implements SecureSessionStorage {
  public readonly backendName = 'in-memory-secure-stub';
  public readonly isPersistent = false;
  public readonly isPlatformSecure = false;
  public readonly isHardwareBacked = false;
  private readonly store = new Map<string, string>();

  public async getItem(key: string): Promise<string | null> {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  public async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  public async deleteItem(key: string): Promise<void> {
    this.store.delete(key);
  }

  public clear(): void {
    this.store.clear();
  }
}

export interface ExpoSecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
  isAvailableAsync?: () => Promise<boolean>;
}

export class ExpoSecureStoreAdapter implements SecureSessionStorage {
  public readonly backendName = 'expo-secure-store';
  public readonly isPersistent = true;
  public readonly isPlatformSecure = true;
  public readonly isHardwareBacked = true;
  private readonly store: ExpoSecureStoreLike;

  constructor(store: ExpoSecureStoreLike) {
    this.store = store;
  }

  public async getItem(key: string): Promise<string | null> {
    try {
      return await this.store.getItemAsync(key);
    } catch {
      return null;
    }
  }

  public async setItem(key: string, value: string): Promise<void> {
    try {
      await this.store.setItemAsync(key, value);
    } catch {
      // Never include raw token values in thrown errors.
      throw new Error('Secure credential storage write failed.');
    }
  }

  public async deleteItem(key: string): Promise<void> {
    try {
      await this.store.deleteItemAsync(key);
    } catch {
      // Best-effort deletion; never leak credential contents.
    }
  }
}

let registeredSecureStorage: SecureSessionStorage | null = null;
let sharedFallbackSecureStorage: InMemorySecureSessionStorage | null = null;

export function registerSecureSessionStorage(
  storage: SecureSessionStorage | null,
): void {
  registeredSecureStorage = storage;
}

export function createDefaultSecureSessionStorage(): SecureSessionStorage {
  if (registeredSecureStorage) {
    return registeredSecureStorage;
  }
  if (!sharedFallbackSecureStorage) {
    sharedFallbackSecureStorage = new InMemorySecureSessionStorage();
  }
  return sharedFallbackSecureStorage;
}
