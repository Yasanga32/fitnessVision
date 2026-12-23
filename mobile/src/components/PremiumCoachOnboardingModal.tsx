import React, { useEffect, useState } from 'react';
import {
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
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
import { BrandWordmark } from './BrandWordmark';
import { CoachPortrait } from './CoachPortrait';
import { FitnessVisionIcon } from './ui/FitnessVisionIcon';
import {
  COACHING_STYLE_CATALOG,
  defaultCoachCatalog,
} from '../coach/coachCatalog';
import {
  BuiltInCoachId,
  CoachingStyle,
  type CoachId,
  type PendingPremiumOnboardingDraft,
  type PersonalizedCoachPreferences,
} from '../coach/premiumCoachTypes';
import {
  SubscriptionStatus,
  type PurchaseResult,
  type RestorePurchaseResult,
  type SubscriptionEntitlement,
  type SubscriptionProduct,
} from '../subscriptions/subscriptionTypes';
import type { SubscriptionConfig } from '../subscriptions/subscriptionConfig';
import { getPremiumFeatureDefinitions } from '../subscriptions/featureAccessPolicy';

export interface PremiumCoachOnboardingModalProps {
  visible: boolean;
  isAuthenticated: boolean;
  config: SubscriptionConfig;
  entitlement: SubscriptionEntitlement;
  products: readonly SubscriptionProduct[];
  isLoading: boolean;
  lastError: string | null;
  currentPreferences: PersonalizedCoachPreferences;
  savedDraft: PendingPremiumOnboardingDraft | null;
  activePreviewCoachId: CoachId | null;
  lastPreviewUsedFallback: boolean;
  onClose: () => void;
  onSaveDraft: (
    draft: Omit<PendingPremiumOnboardingDraft, 'updatedAtMs'>,
  ) => Promise<void>;
  onClearDraft: () => Promise<void>;
  onActivateCoach: (patch: {
    coachId: CoachId;
    coachingStyle: CoachingStyle;
  }) => Promise<unknown>;
  onPlayPreview: (coachId: CoachId, style: CoachingStyle) => Promise<void>;
  onStopPreview: () => Promise<void>;
  onPurchase: (productId: string) => Promise<PurchaseResult>;
  onRestore: () => Promise<RestorePurchaseResult>;
  onRequireSignIn: () => void;
}

const TOTAL_STEPS = 5;

/**
 * Premium Personalized AI Fitness Coach Onboarding Flow:
 * 1. Premium Benefits & Free vs PRO comparison
 * 2. AI Coach Selection (Alex & Maya) with single-active audio preview
 * 3. Coaching Personality Customization (Motivational / Friendly / Focused / Balanced)
 * 4. Plan Selection (Monthly / Annual) & Verified Entitlement Checkout
 * 5. Premium Welcome Screen (only after verified entitlement or dev non-enforced mode)
 */
export const PremiumCoachOnboardingModal: React.FC<
  PremiumCoachOnboardingModalProps
> = ({
  visible,
  isAuthenticated,
  config,
  entitlement,
  products,
  isLoading,
  lastError,
  currentPreferences,
  savedDraft,
  activePreviewCoachId,
  lastPreviewUsedFallback,
  onClose,
  onSaveDraft,
  onClearDraft,
  onActivateCoach,
  onPlayPreview,
  onStopPreview,
  onPurchase,
  onRestore,
  onRequireSignIn,
}) => {
  const coaches = defaultCoachCatalog.listCoaches();
  const premiumFeatures = getPremiumFeatureDefinitions();

  const [step, setStep] = useState<number>(0);
  const [selectedCoachId, setSelectedCoachId] = useState<CoachId>(
    savedDraft?.coachId ?? currentPreferences.coachId ?? BuiltInCoachId.MAYA,
  );
  const [selectedStyle, setSelectedStyle] = useState<CoachingStyle>(
    savedDraft?.coachingStyle ??
      currentPreferences.coachingStyle ??
      CoachingStyle.BALANCED,
  );
  const [selectedPeriod, setSelectedPeriod] = useState<'MONTHLY' | 'ANNUAL'>(
    savedDraft?.selectedBillingPeriod ?? 'ANNUAL',
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  // Restore saved draft whenever modal opens
  useEffect(() => {
    if (visible) {
      if (savedDraft) {
        setSelectedCoachId(savedDraft.coachId);
        setSelectedStyle(savedDraft.coachingStyle);
        setSelectedPeriod(savedDraft.selectedBillingPeriod);
        setStep(Math.min(3, savedDraft.lastStepIndex));
      } else {
        setSelectedCoachId(currentPreferences.coachId);
        setSelectedStyle(currentPreferences.coachingStyle);
        setStep(0);
      }
      setStatusMessage(null);
    } else {
      void onStopPreview();
    }
  }, [visible, savedDraft, currentPreferences.coachId, currentPreferences.coachingStyle, onStopPreview]);

  // Stop audio preview when switching steps
  const goToStep = (nextStep: number) => {
    void onStopPreview();
    setStatusMessage(null);
    setStep(nextStep);
    void onSaveDraft({
      coachId: selectedCoachId,
      coachingStyle: selectedStyle,
      selectedBillingPeriod: selectedPeriod,
      selectedProductId: activeProduct?.productId ?? null,
      lastStepIndex: nextStep,
    });
  };

  const selectedCoach = defaultCoachCatalog.getCoachOrDefault(selectedCoachId);
  const activeProduct =
    products.find((p) => p.billingPeriod === selectedPeriod) ??
    products[0] ??
    null;
  const billingAvailable = config.isConfigured && products.length > 0;
  const alreadyVerifiedPro =
    entitlement.status === SubscriptionStatus.PREMIUM_ACTIVE &&
    entitlement.isActive &&
    !entitlement.isSimulatedDevOnly;

  const handleSelectCoach = (coachId: CoachId) => {
    if (activePreviewCoachId && activePreviewCoachId !== coachId) {
      void onStopPreview();
    }
    setSelectedCoachId(coachId);
    void onSaveDraft({
      coachId,
      coachingStyle: selectedStyle,
      selectedBillingPeriod: selectedPeriod,
      selectedProductId: activeProduct?.productId ?? null,
      lastStepIndex: step,
    });
  };

  const handleSelectStyle = (style: CoachingStyle) => {
    void onStopPreview();
    setSelectedStyle(style);
    void onSaveDraft({
      coachId: selectedCoachId,
      coachingStyle: style,
      selectedBillingPeriod: selectedPeriod,
      selectedProductId: activeProduct?.productId ?? null,
      lastStepIndex: step,
    });
  };

  const handleCompleteCheckout = async () => {
    void onStopPreview();
    // Preserve draft before launching checkout
    await onSaveDraft({
      coachId: selectedCoachId,
      coachingStyle: selectedStyle,
      selectedBillingPeriod: selectedPeriod,
      selectedProductId: activeProduct?.productId ?? null,
      lastStepIndex: 3,
    });

    // Already verified PRO -> activate immediately without re-charging
    if (alreadyVerifiedPro) {
      await onActivateCoach({
        coachId: selectedCoachId,
        coachingStyle: selectedStyle,
      });
      await onClearDraft();
      setStep(4);
      return;
    }

    // When monetization enforcement is disabled in pre-billing dev builds, allow
    // saving coach preferences transparently while never fabricating a PRO entitlement.
    if (!config.monetizationEnforcementEnabled && !billingAvailable) {
      await onActivateCoach({
        coachId: selectedCoachId,
        coachingStyle: selectedStyle,
      });
      await onClearDraft();
      setStatusMessage(
        'Saved coach preferences in pre-billing development mode (no real purchase occurred).',
      );
      setStep(4);
      return;
    }

    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }

    if (!activeProduct || !billingAvailable) {
      setStatusMessage(
        'Store subscription products are not configured in this build.',
      );
      return;
    }

    setBusy(true);
    setStatusMessage(null);
    const res = await onPurchase(activeProduct.productId);
    setBusy(false);

    // Strictly verify entitlement rather than trusting callback outcome alone
    const isVerifiedActive =
      res.outcome === 'SUCCESS' &&
      res.entitlement.status === SubscriptionStatus.PREMIUM_ACTIVE &&
      res.entitlement.isActive &&
      !res.entitlement.isSimulatedDevOnly;

    if (isVerifiedActive) {
      await onActivateCoach({
        coachId: selectedCoachId,
        coachingStyle: selectedStyle,
      });
      await onClearDraft();
      setStep(4);
    } else if (res.outcome === 'CANCELLED') {
      setStatusMessage(
        'Purchase canceled. Your selected coach and style have been saved.',
      );
    } else if (res.outcome === 'PENDING') {
      setStatusMessage(
        'Purchase is pending store confirmation. Your selections are saved.',
      );
    } else {
      setStatusMessage(
        res.error ??
          'Checkout could not be completed. Your selections are saved.',
      );
    }
  };

  const handleRestore = async () => {
    void onStopPreview();
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    const res = await onRestore();
    setBusy(false);

    const isVerifiedActive =
      res.outcome === 'RESTORED' &&
      res.entitlement.status === SubscriptionStatus.PREMIUM_ACTIVE &&
      res.entitlement.isActive &&
      !res.entitlement.isSimulatedDevOnly;

    if (isVerifiedActive) {
      await onActivateCoach({
        coachId: selectedCoachId,
        coachingStyle: selectedStyle,
      });
      await onClearDraft();
      setStep(4);
    } else if (res.outcome === 'NOTHING_TO_RESTORE') {
      setStatusMessage('No active store subscription found for this account.');
    } else {
      setStatusMessage(res.error ?? 'Could not restore purchases.');
    }
  };

  const handleDismiss = () => {
    void onStopPreview();
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={handleDismiss}
    >
      <SafeAreaView style={styles.root}>
        {/* Top bar */}
        <View style={styles.header}>
          <BrandWordmark size="sm" showProBadge />
          <TouchableOpacity
            onPress={handleDismiss}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close Premium onboarding"
          >
            <Text style={styles.closeText}>
              {step === 4 ? 'Done' : 'Continue Free'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Step progress bar */}
        <View style={styles.progressTrack} accessibilityRole="progressbar">
          <View
            style={[
              styles.progressFill,
              { width: `${((step + 1) / TOTAL_STEPS) * 100}%` },
            ]}
          />
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
        >
          {statusMessage || lastError ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeText}>{statusMessage ?? lastError}</Text>
            </View>
          ) : null}

          {/* STEP 0: Premium Benefits */}
          {step === 0 ? (
            <View>
              <Text style={styles.kicker}>FITNESSVISION PRO</Text>
              <Text style={styles.title}>Meet Your Personal AI Coach</Text>
              <Text style={styles.subtitle}>
                Upgrade for tailored voice coaching, between-set form insights,
                and post-workout summaries — while all 10 on-device trackers stay
                free forever.
              </Text>

              <View style={styles.card}>
                <Text style={styles.sectionHeading}>Included in PRO</Text>
                {premiumFeatures.map((feat) => (
                  <View key={feat.key} style={styles.featureRow}>
                    <FitnessVisionIcon
                      name="check"
                      size="sm"
                      color={Colors.accentLime}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.featureTitle}>{feat.label}</Text>
                      <Text style={styles.featureDesc}>{feat.description}</Text>
                    </View>
                  </View>
                ))}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionHeading}>Always Free</Text>
                <Text style={styles.freeNote}>
                  All 10 exercise trackers, on-device rep counting, camera
                  readiness guidance, basic voice cues, workout history, and
                  safety warnings remain free.
                </Text>
              </View>
            </View>
          ) : null}

          {/* STEP 1: Coach Selection (Alex & Maya) */}
          {step === 1 ? (
            <View>
              <Text style={styles.kicker}>STEP 2 OF 4 · VOICE & PERSONA</Text>
              <Text style={styles.title}>Choose Your AI Coach</Text>
              <Text style={styles.subtitle}>
                Tap a coach to select them and preview their voice. You can
                switch coaches anytime in Settings.
              </Text>

              {coaches.map((coach) => {
                const isSelected = coach.id === selectedCoachId;
                const isPlaying = activePreviewCoachId === coach.id;
                return (
                  <TouchableOpacity
                    key={coach.id}
                    style={[
                      styles.coachCard,
                      isSelected && styles.coachCardSelected,
                    ]}
                    onPress={() => handleSelectCoach(coach.id)}
                    activeOpacity={0.85}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Select Coach ${coach.name}, ${coach.voiceDescription}`}
                  >
                    <View style={styles.coachTopRow}>
                      <CoachPortrait
                        variant={coach.portraitVariant}
                        size={72}
                        selected={isSelected}
                        accentColor={coach.accentColor}
                      />
                      <View style={{ flex: 1 }}>
                        <View style={styles.coachNameRow}>
                          <Text style={styles.coachName}>{coach.name}</Text>
                          {isSelected ? (
                            <View style={styles.selectedPill}>
                              <Text style={styles.selectedPillText}>
                                SELECTED
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.coachVoiceDesc}>
                          {coach.voiceDescription}
                        </Text>
                        <Text style={styles.coachSummary}>
                          {coach.personalitySummary}
                        </Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.previewBtn,
                        isPlaying && styles.previewBtnActive,
                      ]}
                      onPress={() =>
                        void onPlayPreview(coach.id, selectedStyle)
                      }
                      accessibilityRole="button"
                      accessibilityLabel={
                        isPlaying
                          ? `Pause ${coach.name} voice sample`
                          : `Play ${coach.name} voice sample`
                      }
                    >
                      <FitnessVisionIcon
                        name={isPlaying ? 'pause' : 'play'}
                        size="sm"
                        color={isPlaying ? '#0D0F12' : Colors.accentLime}
                      />
                      <Text
                        style={[
                          styles.previewBtnText,
                          isPlaying && styles.previewBtnTextActive,
                        ]}
                      >
                        {isPlaying ? 'Stop Voice Sample' : 'Listen to Voice Sample'}
                      </Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })}

              {lastPreviewUsedFallback ? (
                <Text style={styles.fallbackCaption}>
                  Voice previews currently use on-device native TTS fallback
                  until studio audio clips are bundled.
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* STEP 2: Coaching Personality Customization */}
          {step === 2 ? (
            <View>
              <Text style={styles.kicker}>STEP 3 OF 4 · COACHING STYLE</Text>
              <Text style={styles.title}>Customize {selectedCoach.name}'s Style</Text>
              <Text style={styles.subtitle}>
                Pick how {selectedCoach.name} talks to you during and between
                sets.
              </Text>

              {COACHING_STYLE_CATALOG.map((item) => {
                const isSelected = item.id === selectedStyle;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.styleCard,
                      isSelected && styles.styleCardSelected,
                    ]}
                    onPress={() => handleSelectStyle(item.id)}
                    activeOpacity={0.85}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${item.label} coaching style: ${item.shortDescription}`}
                  >
                    <View style={styles.styleHeader}>
                      <Text style={styles.styleTitle}>{item.label}</Text>
                      <Text style={styles.styleTone}>{item.toneSummary}</Text>
                    </View>
                    <Text style={styles.styleDesc}>{item.shortDescription}</Text>
                  </TouchableOpacity>
                );
              })}

              {/* Live sample dialogue reflecting chosen coach + style */}
              <View style={styles.sampleBox}>
                <Text style={styles.sampleLabel}>
                  {selectedCoach.name.toUpperCase()} · {selectedStyle.toUpperCase()} SAMPLE
                </Text>
                <Text style={styles.sampleQuote}>
                  “{defaultCoachCatalog.getStyleSampleDialogue(selectedCoachId, selectedStyle)}”
                </Text>
                <TouchableOpacity
                  style={styles.previewBtn}
                  onPress={() =>
                    void onPlayPreview(selectedCoachId, selectedStyle)
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Preview selected coaching style"
                >
                  <FitnessVisionIcon
                    name={activePreviewCoachId === selectedCoachId ? 'pause' : 'volume_on'}
                    size="sm"
                    color={Colors.accentLime}
                  />
                  <Text style={styles.previewBtnText}>
                    {activePreviewCoachId === selectedCoachId
                      ? 'Stop Preview'
                      : 'Hear Style Preview'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* STEP 3: Subscription Plan & Checkout */}
          {step === 3 ? (
            <View>
              <Text style={styles.kicker}>STEP 4 OF 4 · MEMBERSHIP</Text>
              <Text style={styles.title}>Choose Your Plan</Text>
              <Text style={styles.subtitle}>
                Your coach ({selectedCoach.name} · {selectedStyle}) will
                activate as soon as your subscription entitlement is verified.
              </Text>

              {!billingAvailable ? (
                <View style={styles.noticeCard}>
                  <Text style={styles.noticeTitle}>Store Billing Not Configured</Text>
                  <Text style={styles.noticeText}>
                    {config.reason ??
                      'Google Play / App Store subscription products are not configured in this build. You can save your coach preferences in development mode without a real charge.'}
                  </Text>
                </View>
              ) : (
                <View style={styles.planList}>
                  {(['ANNUAL', 'MONTHLY'] as const).map((period) => {
                    const prod = products.find((p) => p.billingPeriod === period);
                    if (!prod) return null;
                    const isSelected = selectedPeriod === period;
                    return (
                      <TouchableOpacity
                        key={prod.productId}
                        style={[
                          styles.planCard,
                          isSelected && styles.planCardSelected,
                        ]}
                        onPress={() => setSelectedPeriod(period)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: isSelected }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.planTitle}>{prod.title}</Text>
                          <Text style={styles.planDesc}>{prod.description}</Text>
                        </View>
                        <Text style={styles.planPrice}>
                          {prod.localizedPriceString}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <Text style={styles.legalText}>
                Subscriptions automatically renew unless canceled at least 24
                hours before the end of the current billing period in your
                Google Play or App Store account settings.
              </Text>

              <TouchableOpacity
                style={styles.restoreBtn}
                onPress={() => void handleRestore()}
                disabled={busy || isLoading}
                accessibilityRole="button"
                accessibilityLabel="Restore previous purchases"
              >
                <Text style={styles.restoreBtnText}>Restore Purchases</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* STEP 4: Premium Welcome Screen */}
          {step === 4 ? (
            <View style={styles.welcomeWrap}>
              <CoachPortrait
                variant={selectedCoach.portraitVariant}
                size={112}
                selected
                accentColor={selectedCoach.accentColor}
              />
              <Text style={styles.welcomeBadge}>AI COACH READY</Text>
              <Text style={styles.welcomeTitle}>
                Welcome! {selectedCoach.name} is Activated
              </Text>
              <Text style={styles.welcomeSubtitle}>
                Coaching style: {selectedStyle.charAt(0).toUpperCase() + selectedStyle.slice(1)} ·
                On-device tracking stays instant and private, with tailored
                between-set and post-workout insights.
              </Text>
              <View style={styles.sampleBox}>
                <Text style={styles.sampleQuote}>
                  “{defaultCoachCatalog.getStyleSampleDialogue(selectedCoachId, selectedStyle)}”
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {/* Bottom navigation CTA bar */}
        <View style={styles.footer}>
          {step > 0 && step < 4 ? (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => goToStep(step - 1)}
              accessibilityRole="button"
              accessibilityLabel="Previous step"
            >
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          ) : null}

          {step < 3 ? (
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => goToStep(step + 1)}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>
                {step === 0
                  ? 'Choose Your Coach'
                  : step === 1
                    ? `Continue with ${selectedCoach.name}`
                    : 'Choose Plan'}
              </Text>
            </TouchableOpacity>
          ) : step === 3 ? (
            <TouchableOpacity
              style={[styles.primaryBtn, (busy || isLoading) && { opacity: 0.6 }]}
              onPress={() => void handleCompleteCheckout()}
              disabled={busy || isLoading}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>
                {busy
                  ? 'Verifying...'
                  : alreadyVerifiedPro
                    ? `Activate ${selectedCoach.name}`
                    : billingAvailable
                      ? 'Continue to Checkout'
                      : 'Save Coach (Dev Mode)'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleDismiss}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>Start Training</Text>
            </TouchableOpacity>
          )}
        </View>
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
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSubtle,
  },
  closeBtn: {
    minHeight: TouchTarget.minHeight,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  closeText: {
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  progressTrack: {
    height: 3,
    backgroundColor: Colors.bgElevated,
  },
  progressFill: {
    height: 3,
    backgroundColor: Colors.accentLime,
  },
  body: {
    padding: Spacing.lg,
    paddingBottom: 32,
    gap: Spacing.md,
  },
  kicker: {
    color: Colors.accentLime,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 4,
  },
  title: {
    fontSize: Typography.h1Size,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: 6,
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: Spacing.md,
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  sectionHeading: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  featureTitle: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  featureDesc: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  freeNote: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  coachCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    gap: Spacing.md,
  },
  coachCardSelected: {
    borderColor: Colors.accentLime,
    backgroundColor: '#1A2018',
  },
  coachTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  coachNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  coachName: {
    color: Colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  selectedPill: {
    backgroundColor: Colors.accentLime,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  selectedPillText: {
    color: '#0D0F12',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  coachVoiceDesc: {
    color: Colors.accentLime,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  coachSummary: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: TouchTarget.minHeight,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.accentLimeSoft,
    backgroundColor: 'rgba(196, 255, 46, 0.08)',
    paddingHorizontal: Spacing.md,
  },
  previewBtnActive: {
    backgroundColor: Colors.accentLime,
    borderColor: Colors.accentLime,
  },
  previewBtnText: {
    color: Colors.accentLime,
    fontSize: 13,
    fontWeight: '700',
  },
  previewBtnTextActive: {
    color: '#0D0F12',
  },
  fallbackCaption: {
    color: Colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
  styleCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  styleCardSelected: {
    borderColor: Colors.accentLime,
    backgroundColor: '#1A2018',
  },
  styleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  styleTitle: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  styleTone: {
    color: Colors.accentLime,
    fontSize: 11,
    fontWeight: '700',
  },
  styleDesc: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  sampleBox: {
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    gap: Spacing.sm,
  },
  sampleLabel: {
    color: Colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  sampleQuote: {
    color: Colors.textPrimary,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  planList: {
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
  },
  planCardSelected: {
    borderColor: Colors.accentLime,
    backgroundColor: '#1A2018',
  },
  planTitle: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  planDesc: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  planPrice: {
    color: Colors.accentLime,
    fontSize: 16,
    fontWeight: '800',
  },
  noticeCard: {
    backgroundColor: '#1E242E',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  noticeTitle: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  noticeText: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  legalText: {
    color: Colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: Spacing.sm,
  },
  restoreBtn: {
    minHeight: TouchTarget.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  restoreBtnText: {
    color: Colors.accentLime,
    fontSize: 13,
    fontWeight: '700',
  },
  welcomeWrap: {
    alignItems: 'center',
    paddingTop: Spacing.xl,
    gap: Spacing.md,
  },
  welcomeBadge: {
    color: Colors.accentLime,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  welcomeTitle: {
    fontSize: Typography.h1Size,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  welcomeSubtitle: {
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.lg,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    backgroundColor: Colors.bgElevated,
  },
  backBtn: {
    minHeight: TouchTarget.minHeight,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  primaryBtn: {
    flex: 1,
    minHeight: TouchTarget.minHeight,
    borderRadius: Radius.md,
    backgroundColor: Colors.accentLime,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  primaryBtnText: {
    color: '#0D0F12',
    fontSize: 15,
    fontWeight: '800',
  },
});
