/**
 * Public exports for Workout Session Management (STEP 6.1.5).
 */

export { RestTimer, createIdleRestTimerState } from './restTimer.ts';
export type {
  RestTimerClock,
  RestTimerOptions,
  RestTimerTickResult,
} from './restTimer.ts';

export {
  WorkoutSessionManager,
  cloneWorkoutSession,
} from './workoutSessionManager.ts';
export type {
  CreateWorkoutOptions,
  IngestTrackerOutputOptions,
  IngestTrackerResult,
  WorkoutActionResult,
  WorkoutIdGenerator,
  WorkoutSessionManagerOptions,
} from './workoutSessionManager.ts';

export {
  InMemoryKeyValueStorage,
  createDefaultWorkoutStorage,
  registerPersistentWorkoutStorage,
} from './workoutStorage.ts';
export type { KeyValueStorage } from './workoutStorage.ts';

export {
  AsyncStorageWorkoutAdapter,
  createAsyncStorageWorkoutAdapter,
} from './asyncStorageAdapter.ts';
export type { AsyncStorageLike } from './asyncStorageAdapter.ts';

export {
  UNFINISHED_WORKOUT_STORAGE_KEY,
  WORKOUT_HISTORY_STORAGE_KEY,
  WorkoutRepository,
  migrateWorkoutHistoryEnvelope,
} from './workoutRepository.ts';
export type {
  RepositoryLoadHistoryResult,
  RepositoryLoadUnfinishedResult,
  RepositoryWriteResult,
  UnfinishedWorkoutEnvelope,
  WorkoutHistoryEnvelope,
  WorkoutRepositoryOptions,
} from './workoutRepository.ts';
