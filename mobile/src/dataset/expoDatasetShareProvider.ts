/**
 * Native `expo-sharing` implementation of `DatasetFileShareProvider`
 * (STEP 6.2.3a, Tasks 2 & 3).
 *
 * IMPORTANT: Only import from React Native hooks/UI (`useDatasetCollector.ts`),
 * never from framework-independent Node 22 test paths.
 *
 * Returns `status: 'sheet_presented'` when `Sharing.shareAsync()` resolves —
 * never falsely claiming external transfer succeeded merely because the native
 * share sheet was opened.
 */

import * as Sharing from 'expo-sharing';

import type {
  DatasetFileShareProvider,
  DatasetShareOptions,
  DatasetShareResult,
} from './datasetSharing';

export class ExpoDatasetShareProvider implements DatasetFileShareProvider {
  public readonly providerName = 'expo-sharing';

  public async isAvailable(): Promise<boolean> {
    try {
      if (
        typeof Sharing === 'undefined' ||
        typeof Sharing.isAvailableAsync !== 'function'
      ) {
        return false;
      }
      return await Sharing.isAvailableAsync();
    } catch {
      return false;
    }
  }

  public async shareFile(
    fileUri: string,
    options: DatasetShareOptions = {},
  ): Promise<DatasetShareResult> {
    const available = await this.isAvailable();
    if (!available) {
      return {
        ok: false,
        status: 'unavailable',
        message: 'Native file sharing is unavailable on this device or build.',
      };
    }

    try {
      await Sharing.shareAsync(fileUri, {
        mimeType: options.mimeType ?? 'application/json',
        dialogTitle: options.dialogTitle ?? 'Export fitnessVision Dataset',
        UTI: options.UTI ?? 'public.json',
      });
      return {
        ok: true,
        status: 'sheet_presented',
        message:
          'Share sheet opened for dataset file. External delivery depends on the target app you choose.',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        return {
          ok: false,
          status: 'cancelled',
          message: 'Dataset sharing was cancelled.',
        };
      }
      return {
        ok: false,
        status: 'error',
        message: msg || 'Failed to share dataset file.',
      };
    }
  }
}

export function createExpoDatasetShareProvider(): DatasetFileShareProvider {
  return new ExpoDatasetShareProvider();
}
