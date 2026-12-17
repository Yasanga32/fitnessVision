/**
 * Public exports for Exercise Recognition Dataset Collection Infrastructure (STEP 6.2.1).
 */

export { evaluateDatasetQuality } from './datasetQuality.ts';

export { PoseSequenceRecorder } from './poseSequenceRecorder.ts';
export type {
  AppendDatasetFrameInput,
  DatasetClock,
  DatasetIdGenerator,
  PoseSequenceRecorderOptions,
  RecorderActionResult,
  StartDatasetRecordingConfig,
} from './poseSequenceRecorder.ts';

export {
  ORDERED_JOINT_KEYS,
  preprocessDatasetSequence,
} from './featurePreprocessing.ts';
export type {
  NormalizedLandmarkPoint,
  PreprocessedPoseFrame,
  PreprocessedSequenceResult,
} from './featurePreprocessing.ts';

export {
  DatasetRepository,
  InMemoryDatasetFileStore,
  createDefaultDatasetFileStore,
  isValidSafeRecordingId,
  registerPersistentDatasetFileStore,
  validateDatasetSequenceSchema,
} from './datasetRepository.ts';
export type {
  DatasetExportWriteResult,
  DatasetFileStore,
  DatasetManifestLoadResult,
  DatasetReconciliationResult,
  DatasetRepositoryOptions,
  DatasetSequenceLoadResult,
  DatasetWriteResult,
} from './datasetRepository.ts';

export {
  ExpoDatasetFileStore,
  assertSafeDatasetRelativePath,
  createExpoDatasetFileStore,
} from './expoDatasetFileStore.ts';
export type { ExpoFileSystemLike } from './expoDatasetFileStore.ts';

export {
  DATASET_EXPORT_SENSITIVITY_WARNING,
  DATASET_SELF_CONTAINED_FORMAT,
  buildDatasetDataDictionary,
  buildDatasetExportBundle,
  buildSelfContainedDatasetExport,
  exportSequenceAsCSV,
} from './datasetExport.ts';
export type {
  DatasetExportBundle,
  DatasetExportScope,
  SelfContainedDatasetExport,
} from './datasetExport.ts';

export type {
  DatasetFileShareProvider,
  DatasetShareOptions,
  DatasetShareOutcomeStatus,
  DatasetShareResult,
} from './datasetSharing.ts';

export {
  buildDatasetReadinessOverview,
} from './datasetCoverage.ts';
export type { DatasetReadinessOverview } from './datasetCoverage.ts';

export {
  isResearchModeEnabled,
  resolveResearchModeStatus,
} from './researchModeConfig.ts';
export type {
  ResearchModeRuntimeEnv,
  ResearchModeStatus,
} from './researchModeConfig.ts';

export { createSyntheticDatasetFixtures } from './syntheticFixtures.ts';
