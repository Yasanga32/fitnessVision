/**
 * Framework-independent Dataset File Sharing Contract (STEP 6.2.3a, Tasks 2 & 3).
 *
 * Isolates native `expo-sharing` imports from Node 22 test paths and enforces
 * honest transfer semantics: opening the OS share sheet returns
 * `'sheet_presented'`, never falsely claiming verified external delivery.
 */

export type DatasetShareOutcomeStatus =
  | 'sheet_presented'
  | 'unavailable'
  | 'cancelled'
  | 'error';

export interface DatasetShareOptions {
  mimeType?: string;
  dialogTitle?: string;
  UTI?: string;
}

export interface DatasetShareResult {
  ok: boolean;
  status: DatasetShareOutcomeStatus;
  message: string;
}

export interface DatasetFileShareProvider {
  readonly providerName: string;
  isAvailable(): Promise<boolean>;
  shareFile(
    fileUri: string,
    options?: DatasetShareOptions,
  ): Promise<DatasetShareResult>;
}
