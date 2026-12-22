/**
 * Account-Scoped Persistent Training Program Repository (STEP 7.10.1).
 *
 * Isolates Guest vs authenticated accounts (`account.<id>`), validates schema
 * version, recovers cleanly from corrupted JSON, and serializes async writes.
 */

import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  PROGRAM_ENROLLMENT_SCHEMA_VERSION,
  PROGRAM_STORAGE_KEY_BASE,
  type ProgramEnrollment,
  type ProgramStorageEnvelope,
} from './programTypes.ts';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidEnrollment(v: unknown): v is ProgramEnrollment {
  if (!isRecord(v)) return false;
  return (
    v.schemaVersion === PROGRAM_ENROLLMENT_SCHEMA_VERSION &&
    typeof v.enrollmentId === 'string' &&
    typeof v.programId === 'string' &&
    typeof v.startDateIso === 'string' &&
    Array.isArray(v.completedDayNumbers) &&
    isRecord(v.completedWorkoutIdsByDay) &&
    isRecord(v.rescheduledDateOverrides)
  );
}

export class ProgramRepository {
  private readonly storage: KeyValueStorage;
  private readonly clock: () => number;
  private accountId: string | null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(options: {
    storage?: KeyValueStorage;
    accountId?: string | null;
    clock?: () => number;
  } = {}) {
    this.storage = options.storage ?? createDefaultWorkoutStorage();
    this.accountId = options.accountId ?? null;
    this.clock = options.clock ?? (() => Date.now());
  }

  public setAccountId(accountId: string | null): void {
    this.accountId = accountId && accountId.trim().length > 0 ? accountId.trim() : null;
  }

  private storageKey(): string {
    return this.accountId
      ? `${PROGRAM_STORAGE_KEY_BASE}.account.${this.accountId}`
      : `${PROGRAM_STORAGE_KEY_BASE}.guest`;
  }

  private enqueueWrite<T>(op: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(op, op);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public async loadState(): Promise<{
    ok: boolean;
    envelope: ProgramStorageEnvelope;
    corruptDataDetected?: boolean;
  }> {
    const empty: ProgramStorageEnvelope = {
      schemaVersion: PROGRAM_ENROLLMENT_SCHEMA_VERSION,
      activeEnrollment: null,
      pastEnrollments: [],
      updatedAtMs: 0,
    };

    try {
      const raw = await this.storage.getItem(this.storageKey());
      if (!raw || raw.trim().length === 0) {
        return { ok: true, envelope: empty };
      }
      const parsed: unknown = JSON.parse(raw);
      if (
        !isRecord(parsed) ||
        parsed.schemaVersion !== PROGRAM_ENROLLMENT_SCHEMA_VERSION
      ) {
        return { ok: false, envelope: empty, corruptDataDetected: true };
      }

      const activeEnrollment = isValidEnrollment(parsed.activeEnrollment)
        ? parsed.activeEnrollment
        : null;
      const pastEnrollments = Array.isArray(parsed.pastEnrollments)
        ? parsed.pastEnrollments.filter(isValidEnrollment)
        : [];

      return {
        ok: true,
        envelope: {
          schemaVersion: PROGRAM_ENROLLMENT_SCHEMA_VERSION,
          activeEnrollment,
          pastEnrollments,
          updatedAtMs:
            typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
        },
      };
    } catch {
      return { ok: false, envelope: empty, corruptDataDetected: true };
    }
  }

  public saveActiveEnrollment(
    enrollment: ProgramEnrollment | null,
  ): Promise<{ ok: boolean }> {
    return this.enqueueWrite(async () => {
      try {
        const current = await this.loadState();
        const prev = current.envelope.activeEnrollment;
        let past = [...current.envelope.pastEnrollments];
        if (
          prev &&
          (!enrollment || prev.enrollmentId !== enrollment.enrollmentId)
        ) {
          past = [prev, ...past.filter((p) => p.enrollmentId !== prev.enrollmentId)].slice(
            0,
            12,
          );
        }
        const nextEnvelope: ProgramStorageEnvelope = {
          schemaVersion: PROGRAM_ENROLLMENT_SCHEMA_VERSION,
          activeEnrollment: enrollment,
          pastEnrollments: past,
          updatedAtMs: this.clock(),
        };
        await this.storage.setItem(
          this.storageKey(),
          JSON.stringify(nextEnvelope),
        );
        return { ok: true };
      } catch {
        return { ok: false };
      }
    });
  }
}
