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
  registerPersistentDatasetFileStore,
  validateDatasetSequenceSchema,
} from './datasetRepository.ts';
export type {
  DatasetFileStore,
  DatasetManifestLoadResult,
  DatasetRepositoryOptions,
  DatasetSequenceLoadResult,
  DatasetWriteResult,
} from './datasetRepository.ts';

export {
  DATASET_EXPORT_SENSITIVITY_WARNING,
  buildDatasetDataDictionary,
  buildDatasetExportBundle,
  exportSequenceAsCSV,
} from './datasetExport.ts';
export type { DatasetExportBundle } from './datasetExport.ts';

export { createSyntheticDatasetFixtures } from './syntheticFixtures.ts';
