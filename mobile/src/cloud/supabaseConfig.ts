/**
 * Environment-based Supabase Configuration (STEP 7.3, Section 2).
 *
 * Security invariants:
 * - Zero hardcoded URLs, keys, or credentials.
 * - Rejects accidental service-role keys (checks JWT `role === 'service_role'`
 *   and `sb_secret_` prefixes) so privileged keys can never be used by the app.
 * - Degrades gracefully when unconfigured so Guest Mode remains 100% functional.
 */

export interface SupabaseConfig {
  readonly isConfigured: boolean;
  readonly url: string | null;
  readonly anonKey: string | null;
  readonly appScheme: string;
  readonly passwordResetRedirectUrl: string;
  readonly reason: string | null;
}

export interface SupabaseEnvSource {
  EXPO_PUBLIC_SUPABASE_URL?: string;
  EXPO_PUBLIC_SUPABASE_ANON_KEY?: string;
  EXPO_PUBLIC_APP_SCHEME?: string;
}

export const DEFAULT_APP_SCHEME = 'fitnessvision' as const;

function decodeBase64UrlToString(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    if (typeof atob === 'function') {
      return atob(padded);
    }
    const maybeBuffer = (
      globalThis as unknown as {
        Buffer?: { from(input: string, enc: string): { toString(enc: string): string } };
      }
    ).Buffer;
    if (maybeBuffer) {
      return maybeBuffer.from(padded, 'base64').toString('utf8');
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Detects whether an API key looks like a privileged Supabase service-role /
 * secret key that must NEVER be bundled into a mobile client.
 */
export function isForbiddenServiceRoleKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) {
    return true;
  }
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    const payloadRaw = decodeBase64UrlToString(parts[1]);
    if (payloadRaw) {
      try {
        const parsed = JSON.parse(payloadRaw) as { role?: unknown };
        if (parsed.role === 'service_role') {
          return true;
        }
      } catch {
        // Non-JSON payload; ignore.
      }
    }
  }
  return false;
}

function isValidSupabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return parsed.hostname.length > 0;
    }
    // Allow http only for local Supabase CLI development instances.
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '10.0.2.2')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function readDefaultEnv(): SupabaseEnvSource {
  const maybeProcess = (
    globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  const env = maybeProcess?.env ?? {};
  return {
    EXPO_PUBLIC_SUPABASE_URL: env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    EXPO_PUBLIC_APP_SCHEME: env.EXPO_PUBLIC_APP_SCHEME,
  };
}

export function resolveSupabaseConfig(
  envSource: SupabaseEnvSource = readDefaultEnv(),
): SupabaseConfig {
  const rawScheme = (envSource.EXPO_PUBLIC_APP_SCHEME ?? DEFAULT_APP_SCHEME)
    .trim()
    .toLowerCase();
  const appScheme = /^[a-z][a-z0-9+.-]*$/.test(rawScheme)
    ? rawScheme
    : DEFAULT_APP_SCHEME;
  const passwordResetRedirectUrl = `${appScheme}://auth/reset-password`;

  const rawUrl = (envSource.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const rawAnonKey = (envSource.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

  if (!rawUrl || !rawAnonKey) {
    return {
      isConfigured: false,
      url: null,
      anonKey: null,
      appScheme,
      passwordResetRedirectUrl,
      reason:
        'Cloud backend is not configured (missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY). Running in local Guest Mode.',
    };
  }

  if (!isValidSupabaseUrl(rawUrl)) {
    return {
      isConfigured: false,
      url: null,
      anonKey: null,
      appScheme,
      passwordResetRedirectUrl,
      reason:
        'EXPO_PUBLIC_SUPABASE_URL must be a valid HTTPS URL (or localhost for local development). Running in local Guest Mode.',
    };
  }

  if (isForbiddenServiceRoleKey(rawAnonKey)) {
    return {
      isConfigured: false,
      url: null,
      anonKey: null,
      appScheme,
      passwordResetRedirectUrl,
      reason:
        'Rejected privileged service_role/secret key in mobile configuration. Use only the public anon key.',
    };
  }

  return {
    isConfigured: true,
    url: rawUrl,
    anonKey: rawAnonKey,
    appScheme,
    passwordResetRedirectUrl,
    reason: null,
  };
}
