/**
 * React Authentication Hook (STEP 7.3, Section 3).
 *
 * Manages Guest vs Authenticated session state, session restoration, password
 * reset deep links, and lifecycle protection so auth changes never interrupt
 * an active workout set or camera readiness flow.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import {
  AuthMode,
  AuthStatus,
  type AuthActionResult,
  type AuthSession,
  type AuthState,
} from '../types/auth';
import {
  parseAuthDeepLink,
  SupabaseAuthRepository,
} from '../cloud/supabaseAuthRepository';

export interface UseAuthParams {
  isSessionProtected: boolean;
  repository?: SupabaseAuthRepository;
}

export interface UseAuthResult {
  authState: AuthState;
  pendingRecoveryToken: string | null;
  signUp: (
    email: string,
    password: string,
  ) => Promise<AuthActionResult<AuthSession | null>>;
  signIn: (
    email: string,
    password: string,
  ) => Promise<AuthActionResult<AuthSession>>;
  signOut: () => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  completePasswordReset: (newPassword: string) => Promise<AuthActionResult>;
  deleteAccount: (currentPassword: string) => Promise<AuthActionResult>;
  continueAsGuest: () => void;
  clearError: () => void;
  dismissRecoveryToken: () => void;
  getValidAccessToken: () => Promise<string | null>;
}

export function useAuth(params: UseAuthParams): UseAuthResult {
  const { isSessionProtected, repository: injectedRepo } = params;
  const repoRef = useRef<SupabaseAuthRepository | null>(null);
  if (repoRef.current === null) {
    repoRef.current =
      injectedRepo ??
      new SupabaseAuthRepository({ requirePlatformSecureStorage: true });
  }
  const repo = repoRef.current;
  const storageInfo = repo.getStorageInfo();

  const [authState, setAuthState] = useState<AuthState>(() => ({
    mode: AuthMode.GUEST,
    status: repo.isConfigured() ? AuthStatus.INITIALIZING : AuthStatus.UNCONFIGURED,
    user: null,
    session: null,
    isConfigured: repo.isConfigured(),
    configReason: repo.getConfigReason(),
    storageBackendName: storageInfo.backendName,
    isHardwareBackedStorage: storageInfo.isHardwareBacked,
    lastError: null,
  }));

  const [pendingRecoveryToken, setPendingRecoveryToken] = useState<string | null>(
    null,
  );

  // Restore saved session on mount without blocking guest mode
  useEffect(() => {
    let mounted = true;
    const restore = async () => {
      const res = await repo.restoreSession();
      if (!mounted) return;
      if (res.ok && res.data) {
        setAuthState((prev) => ({
          ...prev,
          mode: AuthMode.AUTHENTICATED,
          status: AuthStatus.AUTHENTICATED,
          user: res.data!.user,
          session: res.data!,
          lastError: null,
        }));
      } else if (!res.ok) {
        setAuthState((prev) => ({
          ...prev,
          mode: AuthMode.GUEST,
          status: AuthStatus.SESSION_EXPIRED,
          user: null,
          session: null,
          lastError: res.error ?? 'Session expired.',
        }));
      } else {
        setAuthState((prev) => ({
          ...prev,
          mode: AuthMode.GUEST,
          status: repo.isConfigured() ? AuthStatus.GUEST : AuthStatus.UNCONFIGURED,
          user: null,
          session: null,
          lastError: null,
        }));
      }
    };
    void restore();
    return () => {
      mounted = false;
    };
  }, [repo]);

  // Handle password-reset deep links (fitnessvision://auth/reset-password)
  useEffect(() => {
    const handleIncomingUrl = (url: string | null) => {
      if (!url) return;
      const parsed = parseAuthDeepLink(url, repo.getAppScheme());
      if (!parsed.matched) return;
      if (parsed.valid && parsed.accessToken) {
        setPendingRecoveryToken(parsed.accessToken);
        setAuthState((prev) => ({ ...prev, lastError: null }));
      } else if (parsed.error) {
        setAuthState((prev) => ({ ...prev, lastError: parsed.error ?? null }));
      }
    };

    void Linking.getInitialURL().then(handleIncomingUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) =>
      handleIncomingUrl(url),
    );
    return () => sub.remove();
  }, [repo]);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<AuthActionResult<AuthSession | null>> => {
      const res = await repo.signUp(email, password);
      if (res.ok && res.data) {
        setAuthState((prev) => ({
          ...prev,
          mode: AuthMode.AUTHENTICATED,
          status: AuthStatus.AUTHENTICATED,
          user: res.data!.user,
          session: res.data!,
          lastError: null,
        }));
      } else if (!res.ok) {
        setAuthState((prev) => ({ ...prev, lastError: res.error ?? null }));
      }
      return res;
    },
    [repo],
  );

  const signIn = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<AuthActionResult<AuthSession>> => {
      const res = await repo.signIn(email, password);
      if (res.ok && res.data) {
        setAuthState((prev) => ({
          ...prev,
          mode: AuthMode.AUTHENTICATED,
          status: AuthStatus.AUTHENTICATED,
          user: res.data!.user,
          session: res.data!,
          lastError: null,
        }));
      } else {
        setAuthState((prev) => ({ ...prev, lastError: res.error ?? null }));
      }
      return res;
    },
    [repo],
  );

  const signOut = useCallback(async (): Promise<AuthActionResult> => {
    if (isSessionProtected) {
      return {
        ok: false,
        error: 'Finish or pause your active workout set before signing out.',
      };
    }
    const res = await repo.signOut(authState.session);
    setAuthState((prev) => ({
      ...prev,
      mode: AuthMode.GUEST,
      status: repo.isConfigured() ? AuthStatus.GUEST : AuthStatus.UNCONFIGURED,
      user: null,
      session: null,
      lastError: null,
    }));
    return res;
  }, [isSessionProtected, repo, authState.session]);

  const requestPasswordReset = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      const res = await repo.requestPasswordReset(email);
      if (!res.ok) {
        setAuthState((prev) => ({ ...prev, lastError: res.error ?? null }));
      }
      return res;
    },
    [repo],
  );

  const completePasswordReset = useCallback(
    async (newPassword: string): Promise<AuthActionResult> => {
      if (!pendingRecoveryToken) {
        return { ok: false, error: 'No active password reset link found.' };
      }
      const res = await repo.completePasswordReset(
        pendingRecoveryToken,
        newPassword,
      );
      if (res.ok) {
        setPendingRecoveryToken(null);
      } else {
        setAuthState((prev) => ({ ...prev, lastError: res.error ?? null }));
      }
      return res;
    },
    [pendingRecoveryToken, repo],
  );

  const deleteAccount = useCallback(
    async (currentPassword: string): Promise<AuthActionResult> => {
      if (isSessionProtected) {
        return {
          ok: false,
          error:
            'Finish or pause your active workout set before deleting your account.',
        };
      }
      if (!authState.user) {
        return { ok: false, error: 'No authenticated account is signed in.' };
      }
      const res = await repo.deleteAccount(authState.user.email, currentPassword);
      if (res.ok) {
        setAuthState((prev) => ({
          ...prev,
          mode: AuthMode.GUEST,
          status: repo.isConfigured() ? AuthStatus.GUEST : AuthStatus.UNCONFIGURED,
          user: null,
          session: null,
          lastError: null,
        }));
      } else {
        setAuthState((prev) => ({ ...prev, lastError: res.error ?? null }));
      }
      return res;
    },
    [isSessionProtected, authState.user, repo],
  );

  const continueAsGuest = useCallback(() => {
    setAuthState((prev) => ({
      ...prev,
      mode: AuthMode.GUEST,
      status: repo.isConfigured() ? AuthStatus.GUEST : AuthStatus.UNCONFIGURED,
      lastError: null,
    }));
  }, [repo]);

  const clearError = useCallback(() => {
    setAuthState((prev) => ({ ...prev, lastError: null }));
  }, []);

  const dismissRecoveryToken = useCallback(() => {
    setPendingRecoveryToken(null);
  }, []);

  const getValidAccessToken = useCallback(async (): Promise<string | null> => {
    const current = authState.session;
    if (!current) return null;
    if (current.expiresAtMs - Date.now() > 60_000) {
      return current.accessToken;
    }
    const refreshed = await repo.refreshSession(current);
    if (refreshed.ok && refreshed.data) {
      setAuthState((prev) => ({
        ...prev,
        mode: AuthMode.AUTHENTICATED,
        status: AuthStatus.AUTHENTICATED,
        user: refreshed.data!.user,
        session: refreshed.data!,
        lastError: null,
      }));
      return refreshed.data.accessToken;
    }
    setAuthState((prev) => ({
      ...prev,
      mode: AuthMode.GUEST,
      status: AuthStatus.SESSION_EXPIRED,
      user: null,
      session: null,
      lastError: refreshed.error ?? 'Session expired. Please sign in again.',
    }));
    return null;
  }, [authState.session, repo]);

  return {
    authState,
    pendingRecoveryToken,
    signUp,
    signIn,
    signOut,
    requestPasswordReset,
    completePasswordReset,
    deleteAccount,
    continueAsGuest,
    clearError,
    dismissRecoveryToken,
    getValidAccessToken,
  };
}
