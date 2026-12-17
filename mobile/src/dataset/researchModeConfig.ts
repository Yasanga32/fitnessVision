/**
 * Research Mode Build & Runtime Isolation Configuration (STEP 6.2.3a, Task 8).
 *
 * - Disabled by default in public production builds (`__DEV__ === false`).
 * - Can only be enabled in development builds (`__DEV__ === true`) or when an
 *   authorized research build explicitly sets `EXPO_PUBLIC_ENABLE_RESEARCH_MODE="true"`.
 * - Enforced at BOTH the UI layer AND the domain/hook layer (`useDatasetCollector`),
 *   never relying solely on hiding a button.
 */

export interface ResearchModeRuntimeEnv {
  isDev?: boolean;
  explicitResearchFlag?: string | boolean | null;
}

export interface ResearchModeStatus {
  enabled: boolean;
  mode: 'development' | 'authorized_research' | 'disabled_production';
  reason: string;
}

function readGlobalDevFlag(): boolean {
  try {
    const g = globalThis as unknown as { __DEV__?: unknown };
    if (typeof g.__DEV__ === 'boolean') {
      return g.__DEV__;
    }
  } catch {
    // Ignore
  }
  return false;
}

function readEnvResearchFlag(): string | undefined {
  try {
    const p = globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> };
    };
    return p.process?.env?.EXPO_PUBLIC_ENABLE_RESEARCH_MODE;
  } catch {
    return undefined;
  }
}

export function resolveResearchModeStatus(
  override?: ResearchModeRuntimeEnv,
): ResearchModeStatus {
  const isDev =
    override?.isDev !== undefined ? override.isDev : readGlobalDevFlag();
  const rawFlag =
    override?.explicitResearchFlag !== undefined
      ? override.explicitResearchFlag
      : readEnvResearchFlag();

  const flagExplicitlyFalse =
    rawFlag === false ||
    (typeof rawFlag === 'string' && rawFlag.trim().toLowerCase() === 'false');
  const flagExplicitlyTrue =
    rawFlag === true ||
    (typeof rawFlag === 'string' && rawFlag.trim().toLowerCase() === 'true');

  if (flagExplicitlyFalse) {
    return {
      enabled: false,
      mode: 'disabled_production',
      reason: 'Research Mode explicitly disabled by configuration.',
    };
  }

  if (flagExplicitlyTrue) {
    return {
      enabled: true,
      mode: 'authorized_research',
      reason: 'Research Mode enabled via authorized research build flag.',
    };
  }

  if (isDev) {
    return {
      enabled: true,
      mode: 'development',
      reason: 'Research Mode enabled in development build (__DEV__ = true).',
    };
  }

  return {
    enabled: false,
    mode: 'disabled_production',
    reason: 'Research Mode is disabled by default in production builds.',
  };
}

export function isResearchModeEnabled(override?: ResearchModeRuntimeEnv): boolean {
  return resolveResearchModeStatus(override).enabled;
}
