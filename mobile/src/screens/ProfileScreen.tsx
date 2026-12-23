import React, { useState } from 'react';
import {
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
import {
  ExperienceLevel,
  FitnessGoal,
  PREFERRED_DURATION_OPTIONS,
  TrainingDay,
  UserEquipmentOption,
  type PreferredWorkoutDurationMin,
  type UserProfile,
} from '../types/profile';
import { AuthMode, type AuthState } from '../types/auth';
import type { SyncStateSnapshot } from '../types/sync';
import type { RecommendationPreferences } from '../recommendations/recommendationTypes';
import type { CoachPreferences } from '../coach/coachTypes';
import type { GamificationPreferences } from '../gamification/gamificationTypes';
import type {
  NotificationPermissionStatus,
  NotificationPreferences,
  PlannedLocalNotification,
} from '../notifications/notificationTypes';
import type { SubscriptionEntitlement } from '../subscriptions/subscriptionTypes';

interface ProfileScreenProps {
  profile: UserProfile | null;
  authState: AuthState;
  syncSnapshot: SyncStateSnapshot;
  subscriptionEntitlement?: SubscriptionEntitlement;
  recommendationPreferences?: RecommendationPreferences;
  coachPreferences?: CoachPreferences;
  gamificationPreferences?: GamificationPreferences;
  notificationPreferences?: NotificationPreferences;
  notificationPermission?: NotificationPermissionStatus;
  nextScheduledReminder?: PlannedLocalNotification | null;
  notificationNotice?: string | null;
  voiceEnabled: boolean;
  showSkeletonOverlay: boolean;
  showAngleLabels: boolean;
  storageBackendName: string;
  isPersistentStorage: boolean;
  historyCount: number;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<boolean>;
  onResetPreferences: () => Promise<boolean>;
  onRestartOnboarding: () => Promise<void>;
  onUpdateRecommendationPreferences?: (
    patch: Partial<RecommendationPreferences>,
  ) => Promise<boolean>;
  onResetRecommendationPlan?: () => Promise<boolean>;
  onToggleLiveCoaching?: (enabled: boolean) => Promise<void>;
  onClearCoachHistory?: () => Promise<void>;
  onToggleGamification?: (enabled: boolean) => Promise<void>;
  onToggleCelebrations?: (enabled: boolean) => Promise<void>;
  onToggleNotifications?: (enabled: boolean) => Promise<void>;
  onUpdateNotificationPreferences?: (
    patch: Partial<NotificationPreferences>,
  ) => Promise<void>;
  onSendTestNotification?: () => Promise<void>;
  onOpenSubscriptionModal?: () => void;
  onRestorePurchases?: () => Promise<void>;
  personalizedCoachName?: string;
  personalizedCoachStyle?: string;
  onOpenCoachPreferences?: () => void;
  onOpenAuthModal: (initialView: 'SIGN_IN' | 'REGISTER' | 'DELETE_ACCOUNT') => void;
  onSignOut: () => Promise<void>;
  onManualSync: () => Promise<void>;
  onToggleVoice: () => void;
  onOpenVoiceSettings: () => void;
  onToggleSkeletonOverlay: (value: boolean) => void;
  onToggleAngleLabels: (value: boolean) => void;
  onOpenWorkoutHistory: () => void;
}

/**
 * Local Profile & Settings screen (STEP 7.1, Section 9).
 * Provides real local voice, camera-overlay, and workout-history controls plus
 * transparent on-device privacy information. Zero fake sign-in or subscriptions.
 */
export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  profile,
  authState,
  syncSnapshot,
  subscriptionEntitlement,
  recommendationPreferences,
  coachPreferences,
  gamificationPreferences,
  notificationPreferences,
  notificationPermission,
  nextScheduledReminder = null,
  notificationNotice = null,
  voiceEnabled,
  showSkeletonOverlay,
  showAngleLabels,
  storageBackendName,
  isPersistentStorage,
  historyCount,
  onUpdateProfile,
  onResetPreferences,
  onRestartOnboarding,
  onUpdateRecommendationPreferences,
  onResetRecommendationPlan,
  onToggleLiveCoaching,
  onClearCoachHistory,
  onToggleGamification,
  onToggleCelebrations,
  onToggleNotifications,
  onUpdateNotificationPreferences,
  onSendTestNotification,
  onOpenSubscriptionModal,
  onRestorePurchases,
  personalizedCoachName,
  personalizedCoachStyle,
  onOpenCoachPreferences,
  onOpenAuthModal,
  onSignOut,
  onManualSync,
  onToggleVoice,
  onOpenVoiceSettings,
  onToggleSkeletonOverlay,
  onToggleAngleLabels,
  onOpenWorkoutHistory,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(profile?.displayName ?? '');
  const [activeCategory, setActiveCategory] = useState<
    'ACCOUNT' | 'TRAINING' | 'ALERTS' | 'PLAN'
  >('ACCOUNT');

  const prefs = profile?.preferences;

  const CATEGORY_TABS = [
    { id: 'ACCOUNT', label: 'Profile' },
    { id: 'TRAINING', label: 'Training' },
    { id: 'ALERTS', label: 'Audio & Alerts' },
    { id: 'PLAN', label: 'Plan & Privacy' },
  ] as const;

  const handleSaveName = () => {
    void onUpdateProfile({ displayName: draftName.trim() || null });
    setEditing(false);
  };

  const toggleTrainingDay = (day: TrainingDay) => {
    if (!prefs) return;
    const current = prefs.preferredTrainingDays;
    const next = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day];
    void onUpdateProfile({
      preferences: { ...prefs, preferredTrainingDays: next },
    });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title} accessibilityRole="header">
        Profile & Settings
      </Text>
      <Text style={styles.subtitle}>
        {authState.mode === AuthMode.AUTHENTICATED
          ? `Signed in · ${authState.user?.email ?? 'Cloud Account'}`
          : 'Guest Mode · Offline-first local storage'}
      </Text>

      {/* Categorized Settings Navigation (STEP 7.10, Section 10) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryRow}
      >
        {CATEGORY_TABS.map((cat) => {
          const active = activeCategory === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              style={[styles.categoryPill, active && styles.categoryPillActive]}
              onPress={() => setActiveCategory(cat.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${cat.label} settings`}
            >
              <Text
                style={[
                  styles.categoryText,
                  active && styles.categoryTextActive,
                ]}
              >
                {cat.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Account & Cloud Sync (STEP 7.3) */}
      {activeCategory === 'ACCOUNT' ? (
      <>
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Account & Cloud Sync</Text>
        {authState.mode === AuthMode.AUTHENTICATED && authState.user ? (
          <View style={{ gap: 8 }}>
            <Text style={styles.rowTitle}>{authState.user.email}</Text>
            <Text style={styles.rowSub}>
              Email:{' '}
              {authState.user.emailVerified
                ? 'Verified'
                : 'Verification pending'}{' '}
              · Sync: {syncSnapshot.status}
              {syncSnapshot.pendingCount > 0
                ? ` (${syncSnapshot.pendingCount} pending)`
                : ''}
            </Text>
            {syncSnapshot.lastSyncedAtMs ? (
              <Text style={styles.rowSub}>
                Last synced:{' '}
                {new Date(syncSnapshot.lastSyncedAtMs).toLocaleString()}
              </Text>
            ) : null}
            {syncSnapshot.lastError ? (
              <Text style={[styles.rowSub, { color: Colors.statusError }]}>
                Sync notice: {syncSnapshot.lastError}
              </Text>
            ) : null}
            <View style={styles.profileActionsRow}>
              <TouchableOpacity
                style={styles.miniActionBtn}
                onPress={() => void onManualSync()}
              >
                <Text style={styles.miniActionText}>Sync Now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.miniActionBtn}
                onPress={() => void onSignOut()}
              >
                <Text style={styles.miniActionText}>Sign Out</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={() => onOpenAuthModal('DELETE_ACCOUNT')}
            >
              <Text style={[styles.editLink, { color: Colors.statusError }]}>
                Delete Cloud Account
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={styles.rowTitle}>Guest Mode Active</Text>
            <Text style={styles.rowSub}>
              {authState.isConfigured
                ? 'Sign in or create an account to back up your profile and completed workout history.'
                : 'Cloud backend is not configured. All tracking and workout history remain 100% functional locally.'}
            </Text>
            {authState.lastError ? (
              <Text style={[styles.rowSub, { color: Colors.statusError }]}>
                {authState.lastError}
              </Text>
            ) : null}
            <View style={styles.profileActionsRow}>
              <TouchableOpacity
                style={styles.miniActionBtn}
                onPress={() => onOpenAuthModal('SIGN_IN')}
              >
                <Text style={styles.miniActionText}>Sign In</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.miniActionBtn}
                onPress={() => onOpenAuthModal('REGISTER')}
              >
                <Text style={styles.miniActionText}>Create Account</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* Local Fitness Profile */}
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.cardHeading}>Local Fitness Profile</Text>
          <TouchableOpacity
            onPress={() => {
              setDraftName(profile?.displayName ?? '');
              setEditing((prev) => !prev);
            }}
          >
            <Text style={styles.editLink}>{editing ? 'Close' : 'Edit Profile'}</Text>
          </TouchableOpacity>
        </View>

        {editing ? (
          <View style={styles.editBlock}>
            <Text style={styles.rowTitle}>Display Name</Text>
            <View style={styles.nameRow}>
              <TextInput
                style={styles.input}
                value={draftName}
                onChangeText={setDraftName}
                placeholder="Optional display name"
                placeholderTextColor={Colors.textMuted}
                maxLength={40}
              />
              <TouchableOpacity style={styles.saveMiniBtn} onPress={handleSaveName}>
                <Text style={styles.saveMiniText}>Save</Text>
              </TouchableOpacity>
            </View>

            {prefs ? (
              <>
                <Text style={styles.rowTitle}>Fitness Goal</Text>
                <View style={styles.chipWrap}>
                  {Object.values(FitnessGoal).map((goal) => (
                    <TouchableOpacity
                      key={goal}
                      style={[
                        styles.chip,
                        prefs.fitnessGoal === goal && styles.chipActive,
                      ]}
                      onPress={() =>
                        void onUpdateProfile({
                          preferences: { ...prefs, fitnessGoal: goal },
                        })
                      }
                    >
                      <Text
                        style={[
                          styles.chipText,
                          prefs.fitnessGoal === goal && styles.chipTextActive,
                        ]}
                      >
                        {goal.replace(/_/g, ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.rowTitle}>Experience Level</Text>
                <View style={styles.chipWrap}>
                  {Object.values(ExperienceLevel).map((lvl) => (
                    <TouchableOpacity
                      key={lvl}
                      style={[
                        styles.chip,
                        prefs.experienceLevel === lvl && styles.chipActive,
                      ]}
                      onPress={() =>
                        void onUpdateProfile({
                          preferences: { ...prefs, experienceLevel: lvl },
                        })
                      }
                    >
                      <Text
                        style={[
                          styles.chipText,
                          prefs.experienceLevel === lvl && styles.chipTextActive,
                        ]}
                      >
                        {lvl}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.rowTitle}>Available Equipment</Text>
                <View style={styles.chipWrap}>
                  {Object.values(UserEquipmentOption).map((eq) => (
                    <TouchableOpacity
                      key={eq}
                      style={[
                        styles.chip,
                        prefs.availableEquipment === eq && styles.chipActive,
                      ]}
                      onPress={() =>
                        void onUpdateProfile({
                          preferences: { ...prefs, availableEquipment: eq },
                        })
                      }
                    >
                      <Text
                        style={[
                          styles.chipText,
                          prefs.availableEquipment === eq && styles.chipTextActive,
                        ]}
                      >
                        {eq.replace(/_/g, ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.rowTitle}>Preferred Duration</Text>
                <View style={styles.chipWrap}>
                  {PREFERRED_DURATION_OPTIONS.map(
                    (mins: PreferredWorkoutDurationMin) => (
                      <TouchableOpacity
                        key={mins}
                        style={[
                          styles.chip,
                          prefs.preferredDurationMin === mins && styles.chipActive,
                        ]}
                        onPress={() =>
                          void onUpdateProfile({
                            preferences: { ...prefs, preferredDurationMin: mins },
                          })
                        }
                      >
                        <Text
                          style={[
                            styles.chipText,
                            prefs.preferredDurationMin === mins &&
                              styles.chipTextActive,
                          ]}
                        >
                          {mins} min
                        </Text>
                      </TouchableOpacity>
                    ),
                  )}
                </View>

                <Text style={styles.rowTitle}>Training Days (Optional)</Text>
                <View style={styles.chipWrap}>
                  {Object.values(TrainingDay).map((day) => {
                    const active = prefs.preferredTrainingDays.includes(day);
                    return (
                      <TouchableOpacity
                        key={day}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => toggleTrainingDay(day)}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                        >
                          {day}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 4 }}>
            <Text style={styles.rowTitle}>
              {profile?.displayName ?? 'Local Athlete (No name set)'}
            </Text>
            {prefs ? (
              <Text style={styles.rowSub}>
                Goal: {prefs.fitnessGoal.replace(/_/g, ' ')} · Level:{' '}
                {prefs.experienceLevel} · Equipment:{' '}
                {prefs.availableEquipment.replace(/_/g, ' ')} ·{' '}
                {prefs.preferredDurationMin} min
              </Text>
            ) : null}
          </View>
        )}

        <View style={styles.profileActionsRow}>
          <TouchableOpacity
            style={styles.miniActionBtn}
            onPress={() => void onResetPreferences()}
          >
            <Text style={styles.miniActionText}>Reset Preferences</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.miniActionBtn}
            onPress={() => void onRestartOnboarding()}
          >
            <Text style={styles.miniActionText}>Restart Onboarding</Text>
          </TouchableOpacity>
        </View>
      </View>
      </>
      ) : null}

      {/* Training Plan & Recommendation Preferences (STEP 7.4) */}
      {activeCategory === 'TRAINING' && recommendationPreferences && onUpdateRecommendationPreferences ? (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Training Plan Preferences</Text>
          <Text style={styles.rowTitle}>
            Weekly Frequency ({recommendationPreferences.daysPerWeek} days/week)
          </Text>
          <View style={styles.chipWrap}>
            {[1, 2, 3, 4, 5, 6].map((d) => {
              const active = recommendationPreferences.daysPerWeek === d;
              return (
                <TouchableOpacity
                  key={d}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() =>
                    void onUpdateRecommendationPreferences({ daysPerWeek: d })
                  }
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                  >
                    {d}d
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.rowTitle}>Intensity Approach</Text>
          <View style={styles.chipWrap}>
            {(['BALANCED', 'CONSERVATIVE'] as const).map((mode) => {
              const active =
                recommendationPreferences.intensityPreference === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() =>
                    void onUpdateRecommendationPreferences({
                      intensityPreference: mode,
                    })
                  }
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                  >
                    {mode}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {onResetRecommendationPlan ? (
            <TouchableOpacity
              style={styles.miniActionBtn}
              onPress={() => void onResetRecommendationPlan()}
            >
              <Text style={styles.miniActionText}>
                Reset Personalized Plan (Keeps History)
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Membership & Subscription (STEP 7.9) */}
      {activeCategory === 'PLAN' && subscriptionEntitlement && onOpenSubscriptionModal ? (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Membership & Subscription</Text>
          <Text style={styles.rowTitle}>
            Plan: {subscriptionEntitlement.plan.replace(/_/g, ' ')} (
            {subscriptionEntitlement.status.replace(/_/g, ' ')})
          </Text>
          <Text style={styles.rowSub}>
            All 10 exercise trackers, safety warnings, privacy controls, and
            personal records are always free. Store subscriptions are managed
            separately by Google Play / Apple App Store.
          </Text>
          <View style={styles.profileActionsRow}>
            <TouchableOpacity
              style={styles.miniActionBtn}
              onPress={onOpenSubscriptionModal}
            >
              <Text style={styles.miniActionText}>View PRO Plans</Text>
            </TouchableOpacity>
            {onRestorePurchases ? (
              <TouchableOpacity
                style={styles.miniActionBtn}
                onPress={() => void onRestorePurchases()}
              >
                <Text style={styles.miniActionText}>Restore Purchases</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Notifications & Local Reminders (STEP 7.8) */}
      {activeCategory === 'ALERTS' && notificationPreferences &&
      onToggleNotifications &&
      onUpdateNotificationPreferences ? (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Notifications & Reminders</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Enable Local Reminders</Text>
              <Text style={styles.rowSub}>
                Permission: {notificationPermission ?? 'UNDETERMINED'} · Local
                only (no push servers)
              </Text>
            </View>
            <Switch
              value={notificationPreferences.enabled}
              onValueChange={(val) => void onToggleNotifications(val)}
              trackColor={{ false: '#333A42', true: Colors.accentLime }}
              thumbColor="#FFFFFF"
            />
          </View>

          {notificationNotice ? (
            <Text style={[styles.rowSub, { color: Colors.accentLime }]}>
              {notificationNotice}
            </Text>
          ) : null}

          {notificationPreferences.enabled ? (
            <View style={{ gap: 8 }}>
              <View style={styles.row}>
                <Text style={styles.rowSub}>Workout Reminders</Text>
                <Switch
                  value={notificationPreferences.workoutRemindersEnabled}
                  onValueChange={(val) =>
                    void onUpdateNotificationPreferences({
                      workoutRemindersEnabled: val,
                    })
                  }
                  trackColor={{ false: '#333A42', true: Colors.accentLime }}
                  thumbColor="#FFFFFF"
                />
              </View>
              <View style={styles.row}>
                <Text style={styles.rowSub}>Rest & Recovery Reminders</Text>
                <Switch
                  value={notificationPreferences.recoveryRemindersEnabled}
                  onValueChange={(val) =>
                    void onUpdateNotificationPreferences({
                      recoveryRemindersEnabled: val,
                    })
                  }
                  trackColor={{ false: '#333A42', true: Colors.accentLime }}
                  thumbColor="#FFFFFF"
                />
              </View>
              <View style={styles.row}>
                <Text style={styles.rowSub}>Weekly Summary Ready</Text>
                <Switch
                  value={notificationPreferences.weeklySummaryEnabled}
                  onValueChange={(val) =>
                    void onUpdateNotificationPreferences({
                      weeklySummaryEnabled: val,
                    })
                  }
                  trackColor={{ false: '#333A42', true: Colors.accentLime }}
                  thumbColor="#FFFFFF"
                />
              </View>
              <View style={styles.row}>
                <Text style={styles.rowSub}>Achievement Notifications</Text>
                <Switch
                  value={notificationPreferences.achievementNotificationsEnabled}
                  onValueChange={(val) =>
                    void onUpdateNotificationPreferences({
                      achievementNotificationsEnabled: val,
                    })
                  }
                  trackColor={{ false: '#333A42', true: Colors.accentLime }}
                  thumbColor="#FFFFFF"
                />
              </View>
              <View style={styles.row}>
                <Text style={styles.rowSub}>Quiet Hours (22:00 – 07:00)</Text>
                <Switch
                  value={notificationPreferences.quietHours.enabled}
                  onValueChange={(val) =>
                    void onUpdateNotificationPreferences({
                      quietHours: {
                        ...notificationPreferences.quietHours,
                        enabled: val,
                      },
                    })
                  }
                  trackColor={{ false: '#333A42', true: Colors.accentLime }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <Text style={styles.rowTitle}>Preferred Reminder Time</Text>
              <View style={styles.chipWrap}>
                {[7, 12, 18, 20].map((hr) => {
                  const active = notificationPreferences.reminderHour === hr;
                  return (
                    <TouchableOpacity
                      key={hr}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() =>
                        void onUpdateNotificationPreferences({
                          reminderHour: hr,
                          reminderMinute: 0,
                        })
                      }
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        {String(hr).padStart(2, '0')}:00
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {nextScheduledReminder ? (
                <Text style={styles.rowSub}>
                  Next scheduled: {nextScheduledReminder.title} (
                  {new Date(nextScheduledReminder.triggerAtMs).toLocaleString()})
                </Text>
              ) : (
                <Text style={styles.rowSub}>
                  No upcoming reminders scheduled for the current week.
                </Text>
              )}

              {onSendTestNotification ? (
                <TouchableOpacity
                  style={styles.miniActionBtn}
                  onPress={() => void onSendTestNotification()}
                >
                  <Text style={styles.miniActionText}>
                    Send Test Notification
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Gamification & Milestones Preferences (STEP 7.7) */}
      {activeCategory === 'TRAINING' && gamificationPreferences && onToggleGamification && onToggleCelebrations ? (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Milestones & Achievements</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Enable XP & Achievements</Text>
              <Text style={styles.rowSub}>
                Display engagement levels, badges, and weekly challenges
              </Text>
            </View>
            <Switch
              value={gamificationPreferences.enabled}
              onValueChange={(val) => void onToggleGamification(val)}
              trackColor={{ false: '#333A42', true: Colors.accentLime }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Milestone Celebrations</Text>
              <Text style={styles.rowSub}>
                Show dismissible banners when unlocking achievements or levels
              </Text>
            </View>
            <Switch
              value={gamificationPreferences.celebrationsEnabled}
              onValueChange={(val) => void onToggleCelebrations(val)}
              trackColor={{ false: '#333A42', true: Colors.accentLime }}
              thumbColor="#FFFFFF"
            />
          </View>
          <Text style={styles.rowSub}>
            XP and levels track local participation milestones only — never
            strength, health, or medical readiness. Safety and recovery always
            override streaks and challenges.
          </Text>
        </View>
      ) : null}

      {/* Personal AI Coach Preferences (Alex / Maya & Coaching Style) */}
      {activeCategory === 'TRAINING' && onOpenCoachPreferences ? (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Personal AI Coach</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>
                Coach {personalizedCoachName ?? 'Maya'}
              </Text>
              <Text style={styles.rowSub}>
                Style:{' '}
                {personalizedCoachStyle
                  ? personalizedCoachStyle.charAt(0).toUpperCase() +
                    personalizedCoachStyle.slice(1)
                  : 'Balanced'}{' '}
                · Switch voice, speed & feedback frequency anytime
              </Text>
            </View>
            <TouchableOpacity
              style={styles.miniActionBtn}
              onPress={onOpenCoachPreferences}
              accessibilityRole="button"
              accessibilityLabel="Customize personal AI coach"
            >
              <Text style={styles.miniActionText}>Customize</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Offline Fitness Coach Preferences (STEP 7.6) */}
      {activeCategory === 'TRAINING' && coachPreferences && onToggleLiveCoaching ? (
        <View style={styles.card}>
          <Text style={styles.cardHeading}>Offline Fitness Coach</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>Live Visual Coaching Cues</Text>
              <Text style={styles.rowSub}>
                Rate-limited on-device cues during AI Trainer sessions
              </Text>
            </View>
            <Switch
              value={coachPreferences.liveCoachingEnabled}
              onValueChange={(val) => void onToggleLiveCoaching(val)}
              trackColor={{ false: '#333A42', true: Colors.accentLime }}
              thumbColor="#FFFFFF"
            />
          </View>
          {onClearCoachHistory ? (
            <TouchableOpacity
              style={styles.miniActionBtn}
              onPress={() => void onClearCoachHistory()}
            >
              <Text style={styles.miniActionText}>
                Clear Coach Conversation History (Keeps Workouts)
              </Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.rowSub}>
            fitnessVision Coach uses local deterministic rules grounded in your
            workout log (not a generative LLM, certified trainer, or medical
            professional).
          </Text>
        </View>
      ) : null}

      {/* Voice Coaching */}
      {activeCategory === 'ALERTS' ? (
      <>
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Voice Coaching</Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Enable Voice Coaching</Text>
            <Text style={styles.rowSub}>
              Spoken repetition counts, rest timers, and camera guidance
            </Text>
          </View>
          <Switch
            value={voiceEnabled}
            onValueChange={onToggleVoice}
            trackColor={{ false: '#333A42', true: Colors.accentLime }}
            thumbColor="#FFFFFF"
          />
        </View>
        <TouchableOpacity
          style={styles.actionRowBtn}
          onPress={onOpenVoiceSettings}
          activeOpacity={0.8}
        >
          <Text style={styles.actionRowText}>Configure Voice, Rate & Pitch →</Text>
        </TouchableOpacity>
      </View>

      {/* Camera & Overlay Preferences */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>AI Trainer Overlays</Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Pose Skeleton Overlay</Text>
            <Text style={styles.rowSub}>
              Render 2D body skeleton over the live camera preview
            </Text>
          </View>
          <Switch
            value={showSkeletonOverlay}
            onValueChange={onToggleSkeletonOverlay}
            trackColor={{ false: '#333A42', true: Colors.accentLime }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>Joint Angle Labels</Text>
            <Text style={styles.rowSub}>
              Display live smoothed joint angles on the camera preview
            </Text>
          </View>
          <Switch
            value={showAngleLabels}
            onValueChange={onToggleAngleLabels}
            trackColor={{ false: '#333A42', true: Colors.accentLime }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>
      </>
      ) : null}

      {/* Local Data & History */}
      {activeCategory === 'PLAN' ? (
      <>
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Local Workout Data</Text>
        <Text style={styles.rowSub}>
          Storage: {storageBackendName} (
          {isPersistentStorage ? 'persistent' : 'session memory'}) · {historyCount}{' '}
          saved workout(s)
        </Text>
        <TouchableOpacity
          style={styles.actionRowBtn}
          onPress={onOpenWorkoutHistory}
          activeOpacity={0.8}
        >
          <Text style={styles.actionRowText}>Open Workout History →</Text>
        </TouchableOpacity>
      </View>

      {/* Privacy & App Information */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Privacy & Application Info</Text>
        <Text style={styles.rowSub}>
          • All MediaPipe pose tracking runs 100% on-device. Raw camera video is
          never recorded or uploaded.
        </Text>
        <Text style={styles.rowSub}>
          • Camera activates only when the AI Trainer tab is active.
        </Text>
        <Text style={styles.rowSub}>
          • Research dataset collection is disabled by default in production.
        </Text>
        <Text style={styles.rowSub}>
          • fitnessVision v1.0.0 · 10 implemented home-workout trackers ·
          Provisional movement tracking (not medical or safety advice).
        </Text>
      </View>
      </>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bgPrimary,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  title: {
    fontSize: Typography.h1Size,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  subtitle: {
    fontSize: Typography.captionSize,
    color: Colors.textSecondary,
    marginTop: -6,
  },
  categoryRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingVertical: 2,
  },
  categoryPill: {
    minHeight: TouchTarget.minHeight - 4,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.bgCard,
  },
  categoryPillActive: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  categoryText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    fontWeight: '600',
  },
  categoryTextActive: {
    color: Colors.accentLime,
    fontWeight: '800',
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.md,
  },
  cardHeading: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  rowTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  rowSub: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  actionRowBtn: {
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  actionRowText: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  editLink: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  editBlock: {
    gap: Spacing.sm,
  },
  nameRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  input: {
    flex: 1,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  saveMiniBtn: {
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.md,
    justifyContent: 'center',
  },
  saveMiniText: {
    color: Colors.textOnLime,
    fontWeight: '800',
    fontSize: Typography.captionSize,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.bgElevated,
  },
  chipActive: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  chipText: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
    fontWeight: '600',
  },
  chipTextActive: {
    color: Colors.accentLime,
    fontWeight: '700',
  },
  profileActionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  miniActionBtn: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniActionText: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
});
