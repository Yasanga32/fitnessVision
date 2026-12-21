/**
 * Secure Authentication Session Storage Abstraction (STEP 7.3, Section 2).
 *
 * Keeps auth tokens strictly isolated from general workout/profile AsyncStorage
 * keys and clearly reports whether hardware-backed secure storage (iOS Keychain /
 * Android Keystore via `expo-secure-store`) is active.
 *
 * Never silently claims hardware-backed encryption when running on an in-memory
 * fallback.
 */

export const AUTH_SESSION_STORAGE_KEY = 'fitnessVision.authSession.v1' as const;

export interface SecureSessionStorage {
  readonly backendName: string;
  readonly isPersistent: boolean;
  readonly isHardwareBacked: boolean;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export class InMemorySecureSessionStorage implements SecureSessionStorage {
  public readonly backendName = 'in-memory-secure-stub';
  public readonly isPersistent = false;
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

interface ExpoSecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export class ExpoSecureStoreAdapter implements SecureSessionStorage {
  public readonly backendName = 'expo-secure-store';
  public readonly isPersistent = true;
  public readonly isHardwareBacked = true;
  private readonly store: ExpoSecureStoreLike;

  constructor(store: ExpoSecureStoreLike) {
    this.store = store;
  }

  public async getItem(key: string): Promise<string | null> {
    return this.store.getItemAsync(key);
  }

  public async setItem(key: string, value: string): Promise<void> {
    await this.store.setItemAsync(key, value);
  }

  public async deleteItem(key: string): Promise<void> {
    await this.store.deleteItemAsync(key);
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
