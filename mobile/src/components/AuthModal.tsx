import React, { useEffect, useState } from 'react';
import {
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Colors,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../theme/designSystem';
import type { AuthActionResult, AuthSession, AuthState } from '../types/auth';

export type AuthModalView =
  | 'SIGN_IN'
  | 'REGISTER'
  | 'FORGOT_PASSWORD'
  | 'RESET_PASSWORD'
  | 'MIGRATE_GUEST'
  | 'DELETE_ACCOUNT';

interface AuthModalProps {
  visible: boolean;
  initialView?: AuthModalView;
  authState: AuthState;
  localWorkoutCount: number;
  pendingRecoveryToken: string | null;
  onClose: () => void;
  onSignIn: (
    email: string,
    password: string,
  ) => Promise<AuthActionResult<AuthSession>>;
  onSignUp: (
    email: string,
    password: string,
  ) => Promise<AuthActionResult<AuthSession | null>>;
  onRequestPasswordReset: (email: string) => Promise<AuthActionResult>;
  onCompletePasswordReset: (newPassword: string) => Promise<AuthActionResult>;
  onDeleteAccount: (currentPassword: string) => Promise<AuthActionResult>;
  onContinueAsGuest: () => void;
  onConfirmMigration: (includeWorkoutHistory: boolean) => Promise<void>;
}

/**
 * Authentication, Guest-to-Account Migration & Account Deletion Modal (STEP 7.3).
 * Uses the dark-charcoal & lime-green design system. Never requests camera access.
 */
export const AuthModal: React.FC<AuthModalProps> = ({
  visible,
  initialView = 'SIGN_IN',
  authState,
  localWorkoutCount,
  pendingRecoveryToken,
  onClose,
  onSignIn,
  onSignUp,
  onRequestPasswordReset,
  onCompletePasswordReset,
  onDeleteAccount,
  onContinueAsGuest,
  onConfirmMigration,
}) => {
  const [view, setView] = useState<AuthModalView>(initialView);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [includeHistory, setIncludeHistory] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setView(pendingRecoveryToken ? 'RESET_PASSWORD' : initialView);
      setFeedbackMsg(null);
      setErrorMsg(null);
      setPassword('');
      setNewPassword('');
    }
  }, [visible, initialView, pendingRecoveryToken]);

  const handleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await onSignIn(email, password);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Sign-in failed.');
      return;
    }
    if (localWorkoutCount > 0) {
      setView('MIGRATE_GUEST');
    } else {
      await onConfirmMigration(false);
      onClose();
    }
  };

  const handleRegister = async () => {
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await onSignUp(email, password);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Registration failed.');
      return;
    }
    if (res.data) {
      if (localWorkoutCount > 0) {
        setView('MIGRATE_GUEST');
      } else {
        await onConfirmMigration(false);
        onClose();
      }
    } else {
      setFeedbackMsg(
        res.message ??
          'Account created. Please check your inbox to verify your email.',
      );
    }
  };

  const handleForgotPassword = async () => {
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await onRequestPasswordReset(email);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Unable to send password reset email.');
    } else {
      setFeedbackMsg(
        res.message ??
          'If an account exists for that email, a password reset link has been sent.',
      );
    }
  };

  const handleCompleteReset = async () => {
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await onCompletePasswordReset(newPassword);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Unable to update password.');
    } else {
      setFeedbackMsg(res.message ?? 'Password updated.');
      setView('SIGN_IN');
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setErrorMsg(null);
    const res = await onDeleteAccount(password);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Account deletion failed.');
    } else {
      onClose();
    }
  };

  const handleMigration = async () => {
    setBusy(true);
    setErrorMsg(null);
    await onConfirmMigration(includeHistory);
    setBusy(false);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.title}>
            {view === 'SIGN_IN'
              ? 'Sign In'
              : view === 'REGISTER'
                ? 'Create Account'
                : view === 'FORGOT_PASSWORD'
                  ? 'Reset Password'
                  : view === 'RESET_PASSWORD'
                    ? 'Set New Password'
                    : view === 'MIGRATE_GUEST'
                      ? 'Sync Local Data'
                      : 'Delete Cloud Account'}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {!authState.isConfigured ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeTitle}>Cloud Backend Not Configured</Text>
              <Text style={styles.noticeText}>
                {authState.configReason ??
                  'Supabase environment variables are not set. All local workouts, tracking, and history remain available in Guest Mode.'}
              </Text>
            </View>
          ) : null}

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {feedbackMsg ? (
            <View style={styles.successBox}>
              <Text style={styles.successText}>{feedbackMsg}</Text>
            </View>
          ) : null}

          {view === 'SIGN_IN' || view === 'REGISTER' ? (
            <View style={styles.form}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="you@example.com"
                placeholderTextColor={Colors.textMuted}
              />

              <Text style={styles.label}>Password</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Minimum 8 characters"
                placeholderTextColor={Colors.textMuted}
              />

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  (!authState.isConfigured || busy) && styles.btnDisabled,
                ]}
                disabled={!authState.isConfigured || busy}
                onPress={view === 'SIGN_IN' ? handleSignIn : handleRegister}
              >
                <Text style={styles.primaryBtnText}>
                  {busy
                    ? 'Please wait...'
                    : view === 'SIGN_IN'
                      ? 'Sign In'
                      : 'Create Account'}
                </Text>
              </TouchableOpacity>

              <View style={styles.linkRow}>
                <TouchableOpacity
                  onPress={() => {
                    setErrorMsg(null);
                    setFeedbackMsg(null);
                    setView(view === 'SIGN_IN' ? 'REGISTER' : 'SIGN_IN');
                  }}
                >
                  <Text style={styles.linkText}>
                    {view === 'SIGN_IN'
                      ? 'Need an account? Register'
                      : 'Already have an account? Sign In'}
                  </Text>
                </TouchableOpacity>
                {view === 'SIGN_IN' ? (
                  <TouchableOpacity
                    onPress={() => {
                      setErrorMsg(null);
                      setFeedbackMsg(null);
                      setView('FORGOT_PASSWORD');
                    }}
                  >
                    <Text style={styles.linkText}>Forgot password?</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => {
                  onContinueAsGuest();
                  onClose();
                }}
              >
                <Text style={styles.secondaryBtnText}>Continue as Guest</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {view === 'FORGOT_PASSWORD' ? (
            <View style={styles.form}>
              <Text style={styles.helperText}>
                Enter your account email and we will send a password reset link
                that opens directly in fitnessVision.
              </Text>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="you@example.com"
                placeholderTextColor={Colors.textMuted}
              />
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  (!authState.isConfigured || busy) && styles.btnDisabled,
                ]}
                disabled={!authState.isConfigured || busy}
                onPress={handleForgotPassword}
              >
                <Text style={styles.primaryBtnText}>
                  {busy ? 'Sending...' : 'Send Reset Link'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setView('SIGN_IN')}>
                <Text style={styles.linkText}>← Back to Sign In</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {view === 'RESET_PASSWORD' ? (
            <View style={styles.form}>
              <Text style={styles.helperText}>
                Choose a new password (at least 8 characters) to finish resetting
                your account.
              </Text>
              <Text style={styles.label}>New Password</Text>
              <TextInput
                style={styles.input}
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                placeholder="Minimum 8 characters"
                placeholderTextColor={Colors.textMuted}
              />
              <TouchableOpacity
                style={[styles.primaryBtn, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={handleCompleteReset}
              >
                <Text style={styles.primaryBtnText}>
                  {busy ? 'Updating...' : 'Update Password'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {view === 'MIGRATE_GUEST' ? (
            <View style={styles.form}>
              <Text style={styles.helperText}>
                Your local fitness profile will be linked to your cloud account
                without overwriting any existing cloud profile.
              </Text>
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>
                    Upload {localWorkoutCount} local workout(s) to cloud
                  </Text>
                  <Text style={styles.helperText}>
                    Only completed workout summaries and sets are synced. Local
                    data is kept on your device.
                  </Text>
                </View>
                <Switch
                  value={includeHistory}
                  onValueChange={setIncludeHistory}
                  trackColor={{ false: '#333A42', true: Colors.accentLime }}
                  thumbColor="#FFFFFF"
                />
              </View>
              <TouchableOpacity
                style={[styles.primaryBtn, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={handleMigration}
              >
                <Text style={styles.primaryBtnText}>
                  {busy ? 'Syncing...' : 'Confirm & Continue'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {view === 'DELETE_ACCOUNT' ? (
            <View style={styles.form}>
              <Text style={styles.dangerDesc}>
                Deleting your cloud account permanently removes your cloud
                profile, preferences, and synced workout sessions. Re-enter your
                password to confirm.
              </Text>
              <Text style={styles.label}>Current Password</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Enter current password"
                placeholderTextColor={Colors.textMuted}
              />
              <TouchableOpacity
                style={[styles.dangerBtn, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={handleDelete}
              >
                <Text style={styles.dangerBtnText}>
                  {busy ? 'Deleting...' : 'Permanently Delete Account'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.privacyFooter}>
            <Text style={styles.privacyTitle}>Privacy Boundary</Text>
            <Text style={styles.privacyText}>
              • Synced to cloud: profile preferences & completed workout summaries.
            </Text>
            <Text style={styles.privacyText}>
              • Never uploaded: camera video, pose landmarks, research datasets,
              or unfinished workout recovery snapshots.
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '800',
  },
  closeBtn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  closeText: {
    color: Colors.accentLime,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  body: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  form: {
    gap: Spacing.md,
  },
  label: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  helperText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  input: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
  },
  primaryBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: Colors.textOnLime,
    fontSize: Typography.bodySize,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  dangerBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: '#C62828',
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: {
    color: '#FFFFFF',
    fontSize: Typography.bodySize,
    fontWeight: '800',
  },
  dangerDesc: {
    color: '#FF8A80',
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  linkText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.bgCard,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
  },
  noticeCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    gap: 4,
  },
  noticeTitle: {
    color: Colors.accentLime,
    fontWeight: '700',
    fontSize: Typography.captionSize,
  },
  noticeText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  errorBox: {
    backgroundColor: '#2D1416',
    borderColor: '#C62828',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  errorText: {
    color: '#FF8A80',
    fontSize: Typography.captionSize,
  },
  successBox: {
    backgroundColor: '#142618',
    borderColor: Colors.accentLime,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  successText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
  },
  privacyFooter: {
    marginTop: Spacing.md,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: 4,
  },
  privacyTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  privacyText: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
    lineHeight: 16,
  },
});
