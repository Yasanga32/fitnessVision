# Subscription & Premium Architecture (STEP 7.9)

## Overview

STEP 7.9 introduces a production-oriented **Free & fitnessVision PRO** subscription architecture powered by **RevenueCat** (`react-native-purchases@8.9.0`, compatible with Expo SDK 52 / React Native 0.76.6).

> **Important Pre-Billing Status**:
> - **Monetization enforcement is DISABLED by default** (`EXPO_PUBLIC_MONETIZATION_ENFORCEMENT=false`) until Google Play / App Store products and sandbox testing are explicitly approved and verified.
> - **STEP 7.3.2** (live Supabase verification) and **live Google Play / App Store sandbox billing** remain deferred. No real payments are active yet.

## Free vs Proposed Premium Feature Policy (`featureAccessPolicy.ts`)

- **Always Free (Never Restrictable)**:
  - Safety guidance & 2D tracking warnings
  - Privacy settings & server-side account deletion
  - User access to their own verified personal records & local workout history
  - Camera readiness & framing guidance
- **Free Tier**:
  - All 10 exercise trackers, voice coaching, core guided workouts, basic recommendations, achievements, and local reminders.
- **Proposed Premium (`fitnessVision PRO`)**:
  - Advanced personalized training plans
  - Extended coaching reports
  - Detailed historical performance trends

## Account Identity, Offline Caching & Privacy

- **Account Identity**: Purchases and restores require an authenticated account (`accountId`). Guest users continue using Free functionality cleanly.
- **Account Switching & Sign-Out**: `SubscriptionService.switchAccount` clears the previous account's cached entitlement, logs out RevenueCat, and increments a generation counter to discard stale async responses.
- **Bounded Offline Cache**: Cached entitlements expire immediately at `expiresAtMs` (`PREMIUM_EXPIRED`) and never extend indefinitely past the `72-hour` offline verification TTL (`UNKNOWN`, `isActive: false`). Future paid cloud resources must enforce entitlements server-side.
- **Account Deletion Disclosure**: Deleting a fitnessVision account does **not** automatically cancel an active Google Play or Apple App Store subscription; users are explicitly guided to manage subscriptions in their store account settings.
- **Development Mock Isolation**: `MockSubscriptionAdapter` is strictly rejected when `isProduction: true`, and simulated entitlements are never persisted as real purchases.

## Future Store Configuration Checklist (Do Not Activate Without Approval)

1. Create a RevenueCat project and register Android (`com.fitnessvision.mobile`) and iOS (`com.fitnessvision.mobile`) apps.
2. Create Monthly (`fitnessvision_pro_monthly`) and Annual (`fitnessvision_pro_annual`) subscription products in Google Play Console and App Store Connect.
3. Map both products to the `pro` entitlement and `default` offering in RevenueCat.
4. Set `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` and `EXPO_PUBLIC_REVENUECAT_IOS_KEY` in `mobile/.env` (never use `sk_...` secret keys).
5. Rebuild native dev clients (`cd mobile && npx expo run:android` / `npx expo run:ios`) and verify sandbox purchase, cancellation, pending transaction, restore, renewal, expiry, and account-transfer behavior before setting `EXPO_PUBLIC_MONETIZATION_ENFORCEMENT=true`.

## Testing

```bash
cd mobile
npm run test:subscriptions
```
