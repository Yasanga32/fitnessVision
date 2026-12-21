/**
 * Supabase Authentication Repository (STEP 7.3, Section 3).
 *
 * Uses standard Fetch against Supabase GoTrue REST endpoints and an injectable
 * `SecureSessionStorage` adapter — zero hardcoded credentials, zero service-role
 * keys, and 100% testable in Node 22 without network access.
 */

import {
  type AuthActionResult,
  type AuthSession,
  type AuthUser,
  type IAuthRepository,
  type PasswordResetDeepLinkResult,
} from '../types/auth.ts';
import {
  AUTH_SESSION_STORAGE_KEY,
  createDefaultSecureSessionStorage,
  type SecureSessionStorage,
} from './secureSessionStorage.ts';
import {
  DEFAULT_APP_SCHEME,
  resolveSupabaseConfig,
  type SupabaseConfig,
} from './supabaseConfig.ts';

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface SupabaseAuthRepositoryOptions {
  config?: SupabaseConfig;
  storage?: SecureSessionStorage;
  fetchImpl?: FetchLike;
  clock?: () => number;
  /**
   * When true (default in production mobile app), refuses to persist
   * authenticated sessions if platform secure storage (`expo-secure-store`)
   * is unavailable — never silently falling back to plaintext storage.
   */
  requirePlatformSecureStorage?: boolean;
}

const SESSION_REFRESH_BUFFER_MS = 60_000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_DEEP_LINK_LENGTH = 2048;
const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9._~+/-]+=*$/;

/**
 * Redacts JWTs, Bearer headers, query tokens, and passwords so credentials
 * never appear in UI errors, logs, or telemetry (STEP 7.3.1, Section 2).
 */
export function redactSensitiveAuthText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED_JWT]')
    .replace(/(access_token|refresh_token|apikey|password)=([^&\s]+)/gi, '$1=[REDACTED]');
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSupabaseUser(raw: unknown): AuthUser | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.email !== 'string') {
    return null;
  }
  const emailConfirmed =
    typeof raw.email_confirmed_at === 'string' && raw.email_confirmed_at.length > 0;
  return {
    id: raw.id,
    email: raw.email,
    emailVerified: emailConfirmed,
    createdAtIso: typeof raw.created_at === 'string' ? raw.created_at : null,
  };
}

function parseSupabaseSession(
  raw: unknown,
  nowMs: number,
): AuthSession | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.access_token !== 'string' ||
    typeof raw.refresh_token !== 'string'
  ) {
    return null;
  }
  const user = parseSupabaseUser(raw.user);
  if (!user) return null;

  let expiresAtMs: number;
  if (typeof raw.expires_at === 'number' && Number.isFinite(raw.expires_at)) {
    expiresAtMs = raw.expires_at * 1000;
  } else if (
    typeof raw.expires_in === 'number' &&
    Number.isFinite(raw.expires_in)
  ) {
    expiresAtMs = nowMs + raw.expires_in * 1000;
  } else {
    expiresAtMs = nowMs + 3600 * 1000;
  }

  return {
    accessToken: raw.access_token,
    refreshToken: raw.refresh_token,
    expiresAtMs,
    tokenType: typeof raw.token_type === 'string' ? raw.token_type : 'bearer',
    user,
  };
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (isRecord(payload)) {
    if (typeof payload.msg === 'string' && payload.msg.length > 0) {
      return redactSensitiveAuthText(payload.msg);
    }
    if (
      typeof payload.error_description === 'string' &&
      payload.error_description.length > 0
    ) {
      return redactSensitiveAuthText(payload.error_description);
    }
    if (typeof payload.error === 'string' && payload.error.length > 0) {
      return redactSensitiveAuthText(payload.error);
    }
    if (typeof payload.message === 'string' && payload.message.length > 0) {
      return redactSensitiveAuthText(payload.message);
    }
  }
  return redactSensitiveAuthText(fallback);
}

/**
 * Parses and validates an incoming password-reset deep link such as:
 * `fitnessvision://auth/reset-password#access_token=...&refresh_token=...&type=recovery`
 * Rejects oversized URLs, control characters, mismatched schemes, and malformed tokens.
 */
export function parseAuthDeepLink(
  rawUrl: string,
  expectedScheme: string = DEFAULT_APP_SCHEME,
): PasswordResetDeepLinkResult {
  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length === 0 ||
    rawUrl.length > MAX_DEEP_LINK_LENGTH ||
    /[\r\n\t\0]/.test(rawUrl)
  ) {
    return {
      matched: false,
      valid: false,
      accessToken: null,
      refreshToken: null,
      type: 'unknown',
      error: 'Rejected malformed authentication deep link.',
    };
  }

  const trimmed = rawUrl.trim();
  const normalizedScheme = expectedScheme.trim().toLowerCase();
  const prefix = `${normalizedScheme}://`;
  if (!trimmed.toLowerCase().startsWith(prefix)) {
    return {
      matched: false,
      valid: false,
      accessToken: null,
      refreshToken: null,
      type: 'unknown',
    };
  }

  try {
    const parsed = new URL(trimmed);
    const fullRoute = `${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
    if (fullRoute !== 'auth/reset-password') {
      return {
        matched: false,
        valid: false,
        accessToken: null,
        refreshToken: null,
        type: 'unknown',
      };
    }

    const fragment = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : '';
    const params = new URLSearchParams(fragment || parsed.search.replace(/^\?/, ''));
    const errorDesc = params.get('error_description') ?? params.get('error');
    if (errorDesc) {
      return {
        matched: true,
        valid: false,
        accessToken: null,
        refreshToken: null,
        type: 'recovery',
        error: redactSensitiveAuthText(errorDesc),
      };
    }

    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    const rawType = params.get('type');
    const linkType =
      rawType === 'recovery'
        ? 'recovery'
        : rawType === 'signup'
          ? 'signup'
          : 'unknown';

    if (
      linkType !== 'recovery' ||
      !accessToken ||
      accessToken.trim().length < 10 ||
      !SAFE_TOKEN_PATTERN.test(accessToken.trim())
    ) {
      return {
        matched: true,
        valid: false,
        accessToken: null,
        refreshToken: null,
        type: linkType,
        error: 'Password reset link is invalid or expired.',
      };
    }

    if (
      refreshToken !== null &&
      refreshToken.trim().length > 0 &&
      !SAFE_TOKEN_PATTERN.test(refreshToken.trim())
    ) {
      return {
        matched: true,
        valid: false,
        accessToken: null,
        refreshToken: null,
        type: 'recovery',
        error: 'Password reset link contains an invalid token format.',
      };
    }

    return {
      matched: true,
      valid: true,
      accessToken: accessToken.trim(),
      refreshToken: refreshToken ? refreshToken.trim() : null,
      type: 'recovery',
    };
  } catch {
    return {
      matched: true,
      valid: false,
      accessToken: null,
      refreshToken: null,
      type: 'unknown',
      error: 'Malformed authentication deep link.',
    };
  }
}

export class SupabaseAuthRepository implements IAuthRepository {
  private readonly config: SupabaseConfig;
  private readonly storage: SecureSessionStorage;
  private readonly fetchImpl: FetchLike;
  private readonly clock: () => number;
  private readonly requirePlatformSecureStorage: boolean;
  private readonly consumedRecoveryTokens = new Set<string>();

  constructor(options: SupabaseAuthRepositoryOptions = {}) {
    this.config = options.config ?? resolveSupabaseConfig();
    this.storage = options.storage ?? createDefaultSecureSessionStorage();
    this.requirePlatformSecureStorage =
      options.requirePlatformSecureStorage ?? false;
    this.fetchImpl =
      options.fetchImpl ??
      ((input, init) =>
        globalThis.fetch(input, init) as Promise<{
          ok: boolean;
          status: number;
          json(): Promise<unknown>;
        }>);
    this.clock = options.clock ?? (() => Date.now());
  }

  public isConfigured(): boolean {
    return this.config.isConfigured;
  }

  public getConfigReason(): string | null {
    return this.config.reason;
  }

  public getAppScheme(): string {
    return this.config.appScheme;
  }

  public getStorageInfo() {
    return {
      backendName: this.storage.backendName,
      isPersistent: this.storage.isPersistent,
      isHardwareBacked: this.storage.isHardwareBacked,
    };
  }

  private requireConfigured(): { url: string; anonKey: string } | null {
    if (!this.config.isConfigured || !this.config.url || !this.config.anonKey) {
      return null;
    }
    return { url: this.config.url, anonKey: this.config.anonKey };
  }

  private async persistSession(session: AuthSession): Promise<void> {
    if (this.requirePlatformSecureStorage && !this.storage.isPlatformSecure) {
      throw new Error(
        'Platform secure credential storage is unavailable. Continuing in Guest Mode without persisting credentials.',
      );
    }
    await this.storage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
  }

  private async clearPersistedSession(): Promise<void> {
    try {
      await this.storage.deleteItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage clear errors during sign-out cleanup.
    }
  }

  public async restoreSession(): Promise<AuthActionResult<AuthSession | null>> {
    try {
      const raw = await this.storage.getItem(AUTH_SESSION_STORAGE_KEY);
      if (!raw) {
        return { ok: true, data: null };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        await this.clearPersistedSession();
        return { ok: true, data: null };
      }

      if (
        !isRecord(parsed) ||
        typeof parsed.accessToken !== 'string' ||
        typeof parsed.refreshToken !== 'string' ||
        typeof parsed.expiresAtMs !== 'number' ||
        !isRecord(parsed.user) ||
        typeof parsed.user.id !== 'string' ||
        typeof parsed.user.email !== 'string'
      ) {
        await this.clearPersistedSession();
        return { ok: true, data: null };
      }

      const session: AuthSession = {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAtMs: parsed.expiresAtMs,
        tokenType:
          typeof parsed.tokenType === 'string' ? parsed.tokenType : 'bearer',
        user: {
          id: parsed.user.id,
          email: parsed.user.email,
          emailVerified: Boolean(parsed.user.emailVerified),
          createdAtIso:
            typeof parsed.user.createdAtIso === 'string'
              ? parsed.user.createdAtIso
              : null,
        },
      };

      const now = this.clock();
      if (session.expiresAtMs - now <= SESSION_REFRESH_BUFFER_MS) {
        if (!this.isConfigured()) {
          await this.clearPersistedSession();
          return {
            ok: false,
            data: null,
            error: 'Saved session expired while cloud backend is unconfigured.',
          };
        }
        const refreshed = await this.refreshSession(session);
        if (!refreshed.ok || !refreshed.data) {
          await this.clearPersistedSession();
          return {
            ok: false,
            data: null,
            error: refreshed.error ?? 'Session expired. Please sign in again.',
          };
        }
        return { ok: true, data: refreshed.data };
      }

      return { ok: true, data: session };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error:
          err instanceof Error
            ? `Failed to restore authentication session: ${err.message}`
            : 'Failed to restore authentication session.',
      };
    }
  }

  public async refreshSession(
    currentSession: AuthSession,
  ): Promise<AuthActionResult<AuthSession>> {
    const creds = this.requireConfigured();
    if (!creds) {
      return {
        ok: false,
        error: this.config.reason ?? 'Cloud backend is not configured.',
      };
    }

    try {
      const resp = await this.fetchImpl(
        `${creds.url}/auth/v1/token?grant_type=refresh_token`,
        {
          method: 'POST',
          headers: {
            apikey: creds.anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refresh_token: currentSession.refreshToken }),
        },
      );
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: extractErrorMessage(body, 'Session expired. Please sign in again.'),
        };
      }
      const nextSession = parseSupabaseSession(body, this.clock());
      if (!nextSession) {
        return { ok: false, error: 'Invalid session refresh response from server.' };
      }
      await this.persistSession(nextSession);
      return { ok: true, data: nextSession };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Unable to refresh session: ${err.message}`
            : 'Unable to refresh session.',
      };
    }
  }

  public async signUp(
    email: string,
    password: string,
  ): Promise<AuthActionResult<AuthSession | null>> {
    const creds = this.requireConfigured();
    if (!creds) {
      return {
        ok: false,
        error: this.config.reason ?? 'Cloud backend is not configured.',
      };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return {
        ok: false,
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      };
    }

    try {
      const resp = await this.fetchImpl(`${creds.url}/auth/v1/signup`, {
        method: 'POST',
        headers: {
          apikey: creds.anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: cleanEmail,
          password,
        }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: extractErrorMessage(body, 'Account registration failed.'),
        };
      }

      const session = parseSupabaseSession(body, this.clock());
      if (session) {
        await this.persistSession(session);
        return {
          ok: true,
          data: session,
          requiresEmailVerification: !session.user.emailVerified,
          message: session.user.emailVerified
            ? 'Account created and signed in.'
            : 'Account created. Please verify your email address.',
        };
      }

      // Supabase email-confirmation-required flow returns user object without tokens
      return {
        ok: true,
        data: null,
        requiresEmailVerification: true,
        message:
          'Account created. Check your inbox to verify your email before signing in.',
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Registration failed: ${err.message}`
            : 'Registration failed due to a network error.',
      };
    }
  }

  public async signIn(
    email: string,
    password: string,
  ): Promise<AuthActionResult<AuthSession>> {
    const creds = this.requireConfigured();
    if (!creds) {
      return {
        ok: false,
        error: this.config.reason ?? 'Cloud backend is not configured.',
      };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (password.length === 0) {
      return { ok: false, error: 'Please enter your password.' };
    }

    try {
      const resp = await this.fetchImpl(
        `${creds.url}/auth/v1/token?grant_type=password`,
        {
          method: 'POST',
          headers: {
            apikey: creds.anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email: cleanEmail, password }),
        },
      );
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: extractErrorMessage(body, 'Invalid email or password.'),
        };
      }
      const session = parseSupabaseSession(body, this.clock());
      if (!session) {
        return { ok: false, error: 'Server returned an invalid sign-in session.' };
      }
      await this.persistSession(session);
      return { ok: true, data: session };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Sign-in failed: ${err.message}`
            : 'Sign-in failed due to a network error.',
      };
    }
  }

  public async signOut(
    currentSession?: AuthSession | null,
  ): Promise<AuthActionResult> {
    const creds = this.requireConfigured();
    if (creds && currentSession?.accessToken) {
      try {
        await this.fetchImpl(`${creds.url}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            apikey: creds.anonKey,
            Authorization: `Bearer ${currentSession.accessToken}`,
          },
        });
      } catch {
        // Local sign-out must still complete even when offline.
      }
    }
    await this.clearPersistedSession();
    return { ok: true, message: 'Signed out. Local guest mode is active.' };
  }

  public async requestPasswordReset(email: string): Promise<AuthActionResult> {
    const creds = this.requireConfigured();
    if (!creds) {
      return {
        ok: false,
        error: this.config.reason ?? 'Cloud backend is not configured.',
      };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }

    try {
      const redirectParam = encodeURIComponent(this.config.passwordResetRedirectUrl);
      const resp = await this.fetchImpl(
        `${creds.url}/auth/v1/recover?redirect_to=${redirectParam}`,
        {
          method: 'POST',
          headers: {
            apikey: creds.anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email: cleanEmail }),
        },
      );
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: extractErrorMessage(body, 'Could not request password reset.'),
        };
      }
      return {
        ok: true,
        message:
          'If an account exists for that email, a password reset link has been sent.',
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Password reset request failed: ${err.message}`
            : 'Password reset request failed.',
      };
    }
  }

  public async completePasswordReset(
    recoveryAccessToken: string,
    newPassword: string,
  ): Promise<AuthActionResult> {
    const creds = this.requireConfigured();
    if (!creds) {
      return {
        ok: false,
        error: this.config.reason ?? 'Cloud backend is not configured.',
      };
    }
    const token = recoveryAccessToken.trim();
    if (!token || !SAFE_TOKEN_PATTERN.test(token)) {
      return { ok: false, error: 'Missing or invalid password recovery token.' };
    }
    if (this.consumedRecoveryTokens.has(token)) {
      return {
        ok: false,
        error: 'This password reset link has already been used. Request a new link.',
      };
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return {
        ok: false,
        error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      };
    }

    try {
      const resp = await this.fetchImpl(`${creds.url}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          apikey: creds.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: newPassword }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: extractErrorMessage(body, 'Failed to update password.'),
        };
      }
      this.consumedRecoveryTokens.add(token);
      return {
        ok: true,
        message: 'Password updated. You can now sign in with your new password.',
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Password update failed: ${err.message}`
            : 'Password update failed.',
      };
    }
  }

  /**
   * Deletes the authenticated user's cloud account via the server-side
   * `delete-account` Supabase Edge Function after explicit password
   * reauthentication. Never uses a service-role key on the mobile client.
   */
  public async deleteAccount(
    email: string,
    currentPassword: string,
  ): Promise<AuthActionResult> {
    const creds = this.requireConfigured();
    if (!creds) {
      return {
        ok: false,
        error: this.config.reason ?? 'Cloud backend is not configured.',
      };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail) || !currentPassword) {
      return {
        ok: false,
        error: 'Email and current password are required to confirm account deletion.',
      };
    }

    // Reauthenticate first to ensure we have a fresh valid session token
    const reauth = await this.signIn(cleanEmail, currentPassword);
    if (!reauth.ok || !reauth.data) {
      return {
        ok: false,
        error: reauth.error ?? 'Reauthentication failed. Account was not deleted.',
      };
    }

    try {
      const resp = await this.fetchImpl(`${creds.url}/functions/v1/delete-account`, {
        method: 'POST',
        headers: {
          apikey: creds.anonKey,
          Authorization: `Bearer ${reauth.data.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: cleanEmail,
          password: currentPassword,
        }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          error: extractErrorMessage(
            body,
            'Server-side account deletion failed. Please try again later.',
          ),
        };
      }

      await this.clearPersistedSession();
      return {
        ok: true,
        message: 'Cloud account and cloud workout data have been deleted.',
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Account deletion failed: ${err.message}`
            : 'Account deletion failed due to a network error.',
      };
    }
  }
}
