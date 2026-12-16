/**
 * Injectable Key-Value Storage abstraction for local workout persistence (STEP 6.1.5).
 *
 * No native persistence dependency is currently installed in `mobile/package.json`.
 * To avoid Metro bundle resolution errors on uninstalled modules while keeping
 * persistence completely decoupled from domain logic:
 * - Domain code (`WorkoutRepository`) depends only on `KeyValueStorage`.
 * - `InMemoryKeyValueStorage` provides deterministic storage for tests and
 *   zero-install fallback.
 * - `registerPersistentWorkoutStorage()` allows plugging in
 *   `@react-native-async-storage/async-storage` (or `expo-sqlite` / MMKV) at app
 *   startup with zero domain changes once approved and installed.
 */

export interface KeyValueStorage {
  readonly backendName: string;
  readonly isPersistent: boolean;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export class InMemoryKeyValueStorage implements KeyValueStorage {
  public readonly backendName = 'in-memory';
  public readonly isPersistent = false;
  private readonly store = new Map<string, string>();

  public async getItem(key: string): Promise<string | null> {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  public async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  public async removeItem(key: string): Promise<void> {
    this.store.delete(key);
  }

  public clear(): void {
    this.store.clear();
  }
}

interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

class WebLocalStorageAdapter implements KeyValueStorage {
  public readonly backendName = 'web-local-storage';
  public readonly isPersistent = true;
  private readonly storage: WebStorageLike;

  constructor(storage: WebStorageLike) {
    this.storage = storage;
  }

  public async getItem(key: string): Promise<string | null> {
    return this.storage.getItem(key);
  }

  public async setItem(key: string, value: string): Promise<void> {
    this.storage.setItem(key, value);
  }

  public async removeItem(key: string): Promise<void> {
    this.storage.removeItem(key);
  }
}

let registeredPersistentStorage: KeyValueStorage | null = null;
let sharedFallbackStorage: InMemoryKeyValueStorage | null = null;

/**
 * Registers an external persistent KeyValueStorage adapter (for example,
 * a thin wrapper around `@react-native-async-storage/async-storage`).
 */
export function registerPersistentWorkoutStorage(storage: KeyValueStorage | null): void {
  registeredPersistentStorage = storage;
}

/**
 * Returns the active default storage backend:
 * 1. Explicitly registered persistent storage (e.g. AsyncStorage), if provided.
 * 2. `globalThis.localStorage` when running in a browser/web runtime.
 * 3. Shared `InMemoryKeyValueStorage` fallback (`isPersistent: false`).
 */
export function createDefaultWorkoutStorage(): KeyValueStorage {
  if (registeredPersistentStorage) {
    return registeredPersistentStorage;
  }

  try {
    const maybeGlobal = globalThis as unknown as { localStorage?: WebStorageLike };
    if (
      maybeGlobal.localStorage &&
      typeof maybeGlobal.localStorage.getItem === 'function' &&
      typeof maybeGlobal.localStorage.setItem === 'function' &&
      typeof maybeGlobal.localStorage.removeItem === 'function'
    ) {
      return new WebLocalStorageAdapter(maybeGlobal.localStorage);
    }
  } catch {
    // Ignore restricted storage access and fall back to in-memory storage.
  }

  if (!sharedFallbackStorage) {
    sharedFallbackStorage = new InMemoryKeyValueStorage();
  }
  return sharedFallbackStorage;
}
