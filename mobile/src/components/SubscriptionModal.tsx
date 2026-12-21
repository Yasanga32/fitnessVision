import React, { useState } from 'react';
import {
  Linking,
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
import type {
  PurchaseResult,
  RestorePurchaseResult,
  SubscriptionEntitlement,
  SubscriptionProduct,
} from '../subscriptions/subscriptionTypes';
import type { SubscriptionConfig } from '../subscriptions/subscriptionConfig';
import { getPremiumFeatureDefinitions } from '../subscriptions/featureAccessPolicy';

interface SubscriptionModalProps {
  visible: boolean;
  isAuthenticated: boolean;
  config: SubscriptionConfig;
  entitlement: SubscriptionEntitlement;
  products: readonly SubscriptionProduct[];
  isLoading: boolean;
  lastError: string | null;
  onClose: () => void;
  onPurchase: (productId: string) => Promise<PurchaseResult>;
  onRestore: () => Promise<RestorePurchaseResult>;
  onRequireSignIn: () => void;
}

/**
 * fitnessVision PRO Subscription Modal (STEP 7.9, Section 6).
 * - Displays ONLY store-provided localized prices (zero hardcoded prices or fake discounts).
 * - Clearly shows an unavailable notice when store billing is not configured.
 */
export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  visible,
  isAuthenticated,
  config,
  entitlement,
  products,
  isLoading,
  lastError,
  onClose,
  onPurchase,
  onRestore,
  onRequireSignIn,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const premiumFeatures = getPremiumFeatureDefinitions();
  const activeProductId =
    selectedId ?? (products.length > 0 ? products[0].productId : null);
  const billingAvailable = config.isConfigured && products.length > 0;

  const handleSubscribe = async () => {
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }
    if (!activeProductId || !billingAvailable) return;
    setBusy(true);
    setStatusMessage(null);
    const res = await onPurchase(activeProductId);
    setBusy(false);
    if (res.outcome === 'SUCCESS') {
      setStatusMessage('fitnessVision PRO is now active on your account.');
    } else if (res.outcome === 'CANCELLED') {
      setStatusMessage('Purchase cancelled.');
    } else if (res.outcome === 'PENDING') {
      setStatusMessage('Purchase is pending store confirmation.');
    } else if (res.error) {
      setStatusMessage(res.error);
    }
  };

  const handleRestore = async () => {
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    const res = await onRestore();
    setBusy(false);
    if (res.outcome === 'RESTORED') {
      setStatusMessage('Active subscription restored.');
    } else if (res.outcome === 'NOTHING_TO_RESTORE') {
      setStatusMessage('No active store subscription was found for this account.');
    } else if (res.error) {
      setStatusMessage(res.error);
    }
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
          <BrandWordmark size="sm" showProBadge />
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Continue with Free plan"
          >
            <Text style={styles.closeText}>Continue with Free</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.subtitle}>
            Current Status: {entitlement.status.replace(/_/g, ' ')}
          </Text>

          {!billingAvailable ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeTitle}>Store Billing Not Configured</Text>
              <Text style={styles.noticeText}>
                {config.reason ??
                  'Google Play / App Store subscription products are not configured in this build. All implemented features remain accessible while monetization enforcement is disabled.'}
              </Text>
            </View>
          ) : null}

          {lastError || statusMessage ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoText}>{statusMessage ?? lastError}</Text>
            </View>
          ) : null}

          {/* Implemented Premium Benefits */}
          <View style={styles.card}>
            <Text style={styles.sectionHeading}>Proposed PRO Features</Text>
            {premiumFeatures.map((feat) => (
              <View key={feat.key} style={styles.featureRow}>
                <Text style={styles.check}>✓</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.featureTitle}>{feat.label}</Text>
                  <Text style={styles.featureDesc}>{feat.description}</Text>
                </View>
              </View>
            ))}
            <Text style={styles.disclosure}>
              Safety guidance, 2D tracking warnings, privacy controls, account
              deletion, and personal records always remain free.
            </Text>
          </View>

          {/* Store Offerings (store-provided localized prices ONLY) */}
          {products.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              {products.map((prod) => {
                const selected = activeProductId === prod.productId;
                return (
                  <TouchableOpacity
                    key={prod.productId}
                    style={[styles.planCard, selected && styles.planCardActive]}
                    onPress={() => setSelectedId(prod.productId)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${prod.title}, ${prod.localizedPriceString}`}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.planTitle}>{prod.title}</Text>
                      <Text style={styles.planSub}>
                        {prod.billingPeriod === 'ANNUAL'
                          ? 'Billed annually · Auto-renews unless cancelled'
                          : 'Billed monthly · Auto-renews unless cancelled'}
                      </Text>
                    </View>
                    <Text style={styles.priceText}>
                      {prod.localizedPriceString}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {/* Primary Subscribe Action */}
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              (!billingAvailable || busy || isLoading) && styles.disabled,
            ]}
            disabled={!billingAvailable || busy || isLoading}
            onPress={() => void handleSubscribe()}
          >
            <Text style={styles.primaryBtnText}>
              {!isAuthenticated
                ? 'Sign In to Subscribe'
                : busy
                  ? 'Processing...'
                  : 'Subscribe'}
            </Text>
          </TouchableOpacity>

          <View style={styles.secondaryRow}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              disabled={busy}
              onPress={() => void handleRestore()}
            >
              <Text style={styles.secondaryBtnText}>Restore Purchases</Text>
            </TouchableOpacity>
            {entitlement.managementUrl ? (
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => void Linking.openURL(entitlement.managementUrl!)}
              >
                <Text style={styles.secondaryBtnText}>Manage Subscription</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <Text style={styles.disclosure}>
            Subscriptions are billed and managed through Google Play or the
            Apple App Store. Deleting your fitnessVision account does not
            automatically cancel an active store subscription; cancel anytime in
            your store account settings.
          </Text>

          <View style={styles.legalRow}>
            <TouchableOpacity
              onPress={() => void Linking.openURL(config.privacyPolicyUrl)}
            >
              <Text style={styles.legalLink}>Privacy Policy</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void Linking.openURL(config.termsOfServiceUrl)}
            >
              <Text style={styles.legalLink}>Terms of Service</Text>
            </TouchableOpacity>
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
  brand: {
    color: Colors.textPrimary,
    fontSize: Typography.h2Size,
    fontWeight: '800',
  },
  proTag: {
    color: Colors.accentLime,
  },
  closeBtn: {
    minHeight: TouchTarget.minHeight,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
  },
  closeText: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  body: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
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
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  noticeText: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    lineHeight: 18,
  },
  infoBox: {
    backgroundColor: Colors.bgElevated,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.accentLime,
  },
  infoText: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
  },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.sm,
  },
  sectionHeading: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  featureRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'flex-start',
  },
  check: {
    color: Colors.accentLime,
    fontWeight: '800',
    fontSize: Typography.bodySize,
  },
  featureTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  featureDesc: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    gap: Spacing.md,
  },
  planCardActive: {
    borderColor: Colors.accentLime,
    backgroundColor: Colors.accentLimeSoft,
  },
  planTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  planSub: {
    color: Colors.textSecondary,
    fontSize: Typography.microSize,
  },
  priceText: {
    color: Colors.accentLime,
    fontSize: Typography.h2Size,
    fontWeight: '800',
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
  secondaryRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  secondaryBtn: {
    flex: 1,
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
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.45,
  },
  disclosure: {
    color: Colors.textMuted,
    fontSize: Typography.microSize,
    lineHeight: 16,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.lg,
    marginTop: Spacing.xs,
  },
  legalLink: {
    color: Colors.accentLime,
    fontSize: Typography.captionSize,
    fontWeight: '700',
  },
});
