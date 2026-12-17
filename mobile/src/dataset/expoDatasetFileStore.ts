/**
 * Pure, injectable Expo FileSystem adapter implementing `DatasetFileStore`
 * (STEP 6.2.1a, Tasks 3 & 4).
 *
 * Framework-independent: accepts any `ExpoFileSystemLike` implementation so it
 * can be deterministically tested in Node 22 with an injected mock without
 * importing native `expo-file-system` modules.
 *
 * Safety guarantees:
 * - Stores files under an application-private persistent `documentDirectory`
 *   subfolder (never `cacheDirectory`).
 * - Validates every relative path to prevent directory traversal (`..`, leading
 *   slashes, backslashes, or invalid characters).
 * - Uses atomic write-to-temp + `moveAsync` rename so interrupted writes never
 *   leave half-written recording files, and cleans up temp files on error.
 */

import type { DatasetFileStore } from './datasetRepository.ts';

export interface ExpoFileSystemLike {
  readonly documentDirectory: string | null;
  getInfoAsync(fileUri: string): Promise<{ exists: boolean; isDirectory?: boolean }>;
  makeDirectoryAsync(
    fileUri: string,
    options?: { intermediates?: boolean },
  ): Promise<void>;
  writeAsStringAsync(fileUri: string, contents: string): Promise<void>;
  readAsStringAsync(fileUri: string): Promise<string>;
  readDirectoryAsync(fileUri: string): Promise<string[]>;
  moveAsync(options: { from: string; to: string }): Promise<void>;
  deleteAsync(fileUri: string, options?: { idempotent?: boolean }): Promise<void>;
}

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Validates a relative path inside the dataset root directory, rejecting
 * traversal attempts (`..`), backslashes, leading slashes, or unsafe characters.
 */
export function assertSafeDatasetRelativePath(relativePath: string): string {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new Error('Dataset file path must be a non-empty string.');
  }
  if (
    relativePath.startsWith('/') ||
    relativePath.startsWith('\\') ||
    relativePath.includes('\\') ||
    relativePath.includes('\0')
  ) {
    throw new Error(`Unsafe dataset relative path: '${relativePath}'.`);
  }

  const segments = relativePath.split('/');
  if (segments.length === 0 || segments.length > 3) {
    throw new Error(`Invalid dataset relative path depth: '${relativePath}'.`);
  }

  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || !SAFE_SEGMENT_RE.test(seg)) {
      throw new Error(`Unsafe path segment '${seg}' in '${relativePath}'.`);
    }
  }

  return segments.join('/');
}

export class ExpoDatasetFileStore implements DatasetFileStore {
  public readonly backendName = 'expo-file-system';
  public readonly isPersistent = true;
  private readonly fs: ExpoFileSystemLike;
  private readonly rootDirUri: string;
  private tempCounter = 0;

  constructor(fs: ExpoFileSystemLike, subfolder = 'fitnessVision_dataset') {
    if (!fs || !fs.documentDirectory) {
      throw new Error(
        'Expo FileSystem documentDirectory is unavailable in this environment.',
      );
    }
    const base = fs.documentDirectory.endsWith('/')
      ? fs.documentDirectory
      : `${fs.documentDirectory}/`;
    const safeSub = assertSafeDatasetRelativePath(subfolder);
    this.fs = fs;
    this.rootDirUri = `${base}${safeSub}/`;
  }

  public getRootDirectoryUri(): string {
    return this.rootDirUri;
  }

  private resolveUri(relativePath: string): string {
    const safe = assertSafeDatasetRelativePath(relativePath);
    return `${this.rootDirUri}${safe}`;
  }

  private async ensureParentDirectory(relativePath: string): Promise<void> {
    const safe = assertSafeDatasetRelativePath(relativePath);
    const parts = safe.split('/');
    let dirUri = this.rootDirUri;
    await this.fs.makeDirectoryAsync(dirUri, { intermediates: true });
    if (parts.length > 1) {
      const parentRel = parts.slice(0, -1).join('/');
      dirUri = `${this.rootDirUri}${parentRel}/`;
      await this.fs.makeDirectoryAsync(dirUri, { intermediates: true });
    }
  }

  public async exists(relativePath: string): Promise<boolean> {
    const uri = this.resolveUri(relativePath);
    const info = await this.fs.getInfoAsync(uri);
    return Boolean(info.exists);
  }

  public async writeFile(relativePath: string, content: string): Promise<void> {
    const safe = assertSafeDatasetRelativePath(relativePath);
    await this.ensureParentDirectory(safe);

    const targetUri = `${this.rootDirUri}${safe}`;
    this.tempCounter += 1;
    const tempUri = `${targetUri}.tmp.${this.tempCounter}`;

    try {
      await this.fs.writeAsStringAsync(tempUri, content);
      await this.fs.deleteAsync(targetUri, { idempotent: true });
      await this.fs.moveAsync({ from: tempUri, to: targetUri });
    } catch (err) {
      try {
        await this.fs.deleteAsync(tempUri, { idempotent: true });
      } catch {
        // Best-effort temp cleanup
      }
      throw err;
    }
  }

  public async readFile(relativePath: string): Promise<string | null> {
    const uri = this.resolveUri(relativePath);
    const info = await this.fs.getInfoAsync(uri);
    if (!info.exists) {
      return null;
    }
    return this.fs.readAsStringAsync(uri);
  }

  public async deleteFile(relativePath: string): Promise<void> {
    const uri = this.resolveUri(relativePath);
    await this.fs.deleteAsync(uri, { idempotent: true });
  }

  public async listFiles(dirPrefix = 'recordings'): Promise<string[]> {
    const safePrefix = assertSafeDatasetRelativePath(dirPrefix);
    const dirUri = `${this.rootDirUri}${safePrefix}/`;
    const info = await this.fs.getInfoAsync(dirUri);
    if (!info.exists) {
      return [];
    }

    const entries = await this.fs.readDirectoryAsync(dirUri);
    const results: string[] = [];

    for (const name of entries) {
      // Clean up any stray interrupted `.tmp.*` files safely
      if (name.includes('.tmp.')) {
        try {
          await this.fs.deleteAsync(`${dirUri}${name}`, { idempotent: true });
        } catch {
          // Ignore best-effort cleanup errors
        }
        continue;
      }
      results.push(`${safePrefix}/${name}`);
    }

    return results.sort();
  }
}

export function createExpoDatasetFileStore(
  fs: ExpoFileSystemLike,
  subfolder?: string,
): ExpoDatasetFileStore {
  return new ExpoDatasetFileStore(fs, subfolder);
}
