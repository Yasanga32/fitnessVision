/**
 * Strongly Typed Authentication Contracts (STEP 7.3, Section 3).
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 */

export const AuthMode = {
  GUEST: 'GUEST',
  AUTHENTICATED: 'AUTHENTICATED',
} as const;

export type AuthMode = (typeof AuthMode)[keyof typeof AuthMode];

export const AuthStatus = {
  INITIALIZING: 'INITIALIZING',
  GUEST: 'GUEST',
  AUTHENTICATED: 'AUTHENTICATED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  UNCONFIGURED: 'UNCONFIGURED',
} as const;

export type AuthStatus = (typeof AuthStatus)[keyof typeof AuthStatus];

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  createdAtIso: string | null;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  tokenType: string;
  user: AuthUser;
}

export interface AuthState {
  mode: AuthMode;
  status: AuthStatus;
  user: AuthUser | null;
  session: AuthSession | null;
  isConfigured: boolean;
  configReason: string | null;
  storageBackendName: string;
  isHardwareBackedStorage: boolean;
  lastError: string | null;
}

export interface AuthActionResult<T = void> {
  ok: boolean;
  data?: T;
  requiresEmailVerification?: boolean;
  message?: string;
  error?: string;
}

export interface PasswordResetDeepLinkResult {
  matched: boolean;
  valid: boolean;
  accessToken: string | null;
  refreshToken: string | null;
  type: 'recovery' | 'signup' | 'unknown';
  error?: string;
}

export interface IAuthRepository {
  isConfigured(): boolean;
  getConfigReason(): string | null;
  getStorageInfo(): {
    backendName: string;
    isPersistent: boolean;
    isHardwareBacked: boolean;
  };
  restoreSession(): Promise<AuthActionResult<AuthSession | null>>;
  refreshSession(currentSession: AuthSession): Promise<AuthActionResult<AuthSession>>;
  signUp(email: string, password: string): Promise<AuthActionResult<AuthSession | null>>;
  signIn(email: string, password: string): Promise<AuthActionResult<AuthSession>>;
  signOut(currentSession?: AuthSession | null): Promise<AuthActionResult>;
  requestPasswordReset(email: string): Promise<AuthActionResult>;
  completePasswordReset(
    recoveryAccessToken: string,
    newPassword: string,
  ): Promise<AuthActionResult>;
  deleteAccount(
    email: string,
    currentPassword: string,
  ): Promise<AuthActionResult>;
}
