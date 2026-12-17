/**
 * Injectable Local Dataset Repository (STEP 6.2.1, Task 9).
 *
 * - Keeps full landmark sequence payloads OUT of AsyncStorage by routing them
 *   through an injectable `DatasetFileStore` (`recordings/<recordingId>.json`).
 * - Stores only the compact `DatasetManifest` under `fitnessVision.datasetManifest.v1`.
 * - Never touches ordinary workout history or voice settings keys.
 * - Explicitly reports `isPersistent` so the UI never falsely claims durable
 *   disk persistence when only the in-memory file store is active.
 */

import {
  DATASET_MANIFEST_STORAGE_KEY,
  DATASET_SCHEMA_VERSION,
  VALID_RECOGNITION_LABELS,
  type DatasetManifest,
  type DatasetManifestEntry,
  type DatasetSequence,
} from '../types/dataset.ts';
import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';

export interface DatasetFileStore {
  readonly backendName: string;
  readonly isPersistent: boolean;
  writeFile(relativePath: string, content: string): Promise<void>;
  readFile(relativePath: string): Promise<string | null>;
  deleteFile(relativePath: string): Promise<void>;
}

export class InMemoryDatasetFileStore implements DatasetFileStore {
  public readonly backendName = 'in-memory-file-store';
  public readonly isPersistent = false;
  private readonly files = new Map<string, string>();

  public async writeFile(relativePath: string, content: string): Promise<void> {
    this.files.set(relativePath, content);
  }

  public async readFile(relativePath: string): Promise<string | null> {
    return this.files.has(relativePath) ? (this.files.get(relativePath) ?? null) : null;
  }

  public async deleteFile(relativePath: string): Promise<void> {
    this.files.delete(relativePath);
  }
}

let registeredFileStore: DatasetFileStore | null = null;
let sharedFallbackFileStore: InMemoryDatasetFileStore | null = null;

/**
 * Allows plugging in a durable native file-system adapter (e.g. `expo-file-system`
 * once approved and installed) without modifying dataset domain logic.
 */
export function registerPersistentDatasetFileStore(
  store: DatasetFileStore | null,
): void {
  registeredFileStore = store;
}

export function createDefaultDatasetFileStore(): DatasetFileStore {
  if (registeredFileStore) {
    return registeredFileStore;
  }
  if (!sharedFallbackFileStore) {
    sharedFallbackFileStore = new InMemoryDatasetFileStore();
  }
  return sharedFallbackFileStore;
}

export interface DatasetRepositoryOptions {
  manifestStorage?: KeyValueStorage;
  fileStore?: DatasetFileStore;
  maxRecordings?: number;
  clock?: () => number;
}

export interface DatasetManifestLoadResult {
  ok: boolean;
  manifest: DatasetManifest;
  corruptDataDetected?: boolean;
  unsupportedSchemaVersion?: string;
  error?: string;
}

export interface DatasetSequenceLoadResult {
  ok: boolean;
  sequence: DatasetSequence | null;
  corruptDataDetected?: boolean;
  unsupportedSchemaVersion?: string;
  error?: string;
}

export interface DatasetWriteResult {
  ok: boolean;
  alreadyExists?: boolean;
  error?: string;
}

function createEmptyManifest(nowMs: number): DatasetManifest {
  return {
    schemaVersion: DATASET_SCHEMA_VERSION,
    updatedAtIso: new Date(nowMs).toISOString(),
    totalRecordings: 0,
    recordings: [],
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateDatasetSequenceSchema(
  value: unknown,
): { valid: boolean; reason?: string; foundVersion?: string } {
  if (!isRecord(value)) {
    return { valid: false, reason: 'Recording root must be an object.' };
  }
  if (value.schemaVersion !== DATASET_SCHEMA_VERSION) {
    return {
      valid: false,
      foundVersion:
        typeof value.schemaVersion === 'string' ? value.schemaVersion : undefined,
      reason: `Unsupported dataset schema version: ${String(value.schemaVersion)}.`,
    };
  }
  if (
    typeof value.recordingId !== 'string' ||
    value.recordingId.trim().length === 0 ||
    typeof value.participantId !== 'string' ||
    value.participantId.trim().length === 0 ||
    typeof value.sessionId !== 'string' ||
    value.sessionId.trim().length === 0 ||
    typeof value.label !== 'string' ||
    !VALID_RECOGNITION_LABELS.includes(value.label as any) ||
    !Array.isArray(value.frames) ||
    !isRecord(value.qualityReport) ||
    !isRecord(value.coordinateConvention)
  ) {
    return {
      valid: false,
      reason: 'Recording is missing required dataset metadata or frames.',
    };
  }
  return { valid: true };
}

export class DatasetRepository {
  private readonly manifestStorage: KeyValueStorage;
  private readonly fileStore: DatasetFileStore;
  private readonly maxRecordings: number;
  private readonly clock: () => number;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: DatasetRepositoryOptions = {}) {
    this.manifestStorage = options.manifestStorage ?? createDefaultWorkoutStorage();
    this.fileStore = options.fileStore ?? createDefaultDatasetFileStore();
    this.maxRecordings = Math.max(1, options.maxRecordings ?? 50);
    this.clock = options.clock ?? (() => Date.now());
  }

  public getStorageInfo(): {
    fileStoreBackend: string;
    isDurableFileStore: boolean;
    manifestBackend: string;
  } {
    return {
      fileStoreBackend: this.fileStore.backendName,
      isDurableFileStore: this.fileStore.isPersistent,
      manifestBackend: this.manifestStorage.backendName,
    };
  }

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(task, task);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public async loadManifest(): Promise<DatasetManifestLoadResult> {
    const empty = createEmptyManifest(this.clock());
    try {
      const raw = await this.manifestStorage.getItem(DATASET_MANIFEST_STORAGE_KEY);
      if (raw === null || raw.trim().length === 0) {
        return { ok: true, manifest: empty };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return {
          ok: false,
          manifest: empty,
          corruptDataDetected: true,
          error: 'Dataset manifest JSON is malformed.',
        };
      }

      if (!isRecord(parsed)) {
        return {
          ok: false,
          manifest: empty,
          corruptDataDetected: true,
          error: 'Dataset manifest root is not an object.',
        };
      }

      if (parsed.schemaVersion !== DATASET_SCHEMA_VERSION) {
        return {
          ok: false,
          manifest: empty,
          unsupportedSchemaVersion:
            typeof parsed.schemaVersion === 'string'
              ? parsed.schemaVersion
              : undefined,
          error: `Unsupported dataset manifest schema version: ${String(parsed.schemaVersion)}.`,
        };
      }

      if (!Array.isArray(parsed.recordings)) {
        return {
          ok: false,
          manifest: empty,
          corruptDataDetected: true,
          error: 'Dataset manifest recordings list is invalid.',
        };
      }

      return {
        ok: true,
        manifest: {
          schemaVersion: DATASET_SCHEMA_VERSION,
          updatedAtIso:
            typeof parsed.updatedAtIso === 'string'
              ? parsed.updatedAtIso
              : empty.updatedAtIso,
          totalRecordings: parsed.recordings.length,
          recordings: parsed.recordings as DatasetManifestEntry[],
        },
      };
    } catch (err) {
      return {
        ok: false,
        manifest: empty,
        error:
          err instanceof Error ? err.message : 'Failed to load dataset manifest.',
      };
    }
  }

  public saveRecording(sequence: DatasetSequence): Promise<DatasetWriteResult> {
    return this.enqueueWrite(async () => {
      const check = validateDatasetSequenceSchema(sequence);
      if (!check.valid) {
        return { ok: false, error: check.reason ?? 'Invalid recording schema.' };
      }

      try {
        const loaded = await this.loadManifest();
        if (!loaded.ok) {
          return { ok: false, error: loaded.error };
        }

        if (
          loaded.manifest.recordings.some(
            (r) => r.recordingId === sequence.recordingId,
          )
        ) {
          return { ok: true, alreadyExists: true };
        }

        if (loaded.manifest.recordings.length >= this.maxRecordings) {
          return {
            ok: false,
            error: `Local dataset storage limit (${this.maxRecordings} recordings) reached. Export or delete older recordings first.`,
          };
        }

        const relativePath = `recordings/${sequence.recordingId}.json`;
        // Write recording file first before updating manifest (safer against interrupted writes)
        await this.fileStore.writeFile(relativePath, JSON.stringify(sequence));

        const entry: DatasetManifestEntry = {
          recordingId: sequence.recordingId,
          participantId: sequence.participantId,
          sessionId: sequence.sessionId,
          label: sequence.label,
          exerciseVariant: sequence.exerciseVariant,
          selectedSide: sequence.selectedSide,
          annotatedCameraView: sequence.annotatedCameraView,
          recordedAtIso: sequence.recordedAtIso,
          frameCount: sequence.frames.length,
          durationMs: sequence.qualityReport.durationMs,
          isSynthetic: sequence.isSynthetic,
          isCorrupted: sequence.qualityReport.isCorrupted,
          isUsableForResearch: sequence.qualityReport.isUsableForResearch,
          relativePath,
        };

        const updatedManifest: DatasetManifest = {
          schemaVersion: DATASET_SCHEMA_VERSION,
          updatedAtIso: new Date(this.clock()).toISOString(),
          totalRecordings: loaded.manifest.recordings.length + 1,
          recordings: [entry, ...loaded.manifest.recordings],
        };

        await this.manifestStorage.setItem(
          DATASET_MANIFEST_STORAGE_KEY,
          JSON.stringify(updatedManifest),
        );
        return { ok: true, alreadyExists: false };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to save dataset recording.',
        };
      }
    });
  }

  public async loadRecording(
    recordingId: string,
  ): Promise<DatasetSequenceLoadResult> {
    try {
      const relativePath = `recordings/${recordingId}.json`;
      const raw = await this.fileStore.readFile(relativePath);
      if (raw === null) {
        return {
          ok: false,
          sequence: null,
          error: `Recording file '${relativePath}' not found.`,
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return {
          ok: false,
          sequence: null,
          corruptDataDetected: true,
          error: `Recording '${recordingId}' JSON is malformed.`,
        };
      }

      const check = validateDatasetSequenceSchema(parsed);
      if (!check.valid) {
        return {
          ok: false,
          sequence: null,
          corruptDataDetected: check.foundVersion === undefined,
          unsupportedSchemaVersion: check.foundVersion,
          error: check.reason,
        };
      }

      return { ok: true, sequence: parsed as DatasetSequence };
    } catch (err) {
      return {
        ok: false,
        sequence: null,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to read dataset recording.',
      };
    }
  }

  public deleteRecording(recordingId: string): Promise<DatasetWriteResult> {
    return this.enqueueWrite(async () => {
      try {
        const loaded = await this.loadManifest();
        if (!loaded.ok) {
          return { ok: false, error: loaded.error };
        }
        const filtered = loaded.manifest.recordings.filter(
          (r) => r.recordingId !== recordingId,
        );
        await this.fileStore.deleteFile(`recordings/${recordingId}.json`);
        const updated: DatasetManifest = {
          schemaVersion: DATASET_SCHEMA_VERSION,
          updatedAtIso: new Date(this.clock()).toISOString(),
          totalRecordings: filtered.length,
          recordings: filtered,
        };
        await this.manifestStorage.setItem(
          DATASET_MANIFEST_STORAGE_KEY,
          JSON.stringify(updated),
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to delete dataset recording.',
        };
      }
    });
  }

  /**
   * Deletes all collected dataset recordings and clears only the dataset
   * manifest key — never affects ordinary workout history or voice settings.
   */
  public deleteAllDatasetRecordings(): Promise<DatasetWriteResult> {
    return this.enqueueWrite(async () => {
      try {
        const loaded = await this.loadManifest();
        if (loaded.ok) {
          for (const entry of loaded.manifest.recordings) {
            await this.fileStore.deleteFile(entry.relativePath);
          }
        }
        await this.manifestStorage.removeItem(DATASET_MANIFEST_STORAGE_KEY);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to clear dataset recordings.',
        };
      }
    });
  }
}
