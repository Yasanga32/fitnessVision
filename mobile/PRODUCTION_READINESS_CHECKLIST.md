# fitnessVision Production Readiness Checklist (STEP 7.11 → STEP 8)

Status Legend:
- **IMPLEMENTED & AUTO-TESTED**: Code implemented and covered by automated unit/integration tests.
- **DEFERRED (STEP 8 / PHYSICAL DEVICE)**: Requires physical Android/iOS hardware, live cloud backend, or store sandbox.
- **BLOCKED / PENDING PRODUCTION**: Requires external assets, qualified expert review, or store approval before public release.

| Release Gate | Status | Evidence / Notes |
|---|---|---|
| 1. Physical Android & iOS native builds (`expo run:android` / `expo run:ios` / EAS) | **DEFERRED (STEP 8)** | Config verified (`app.json`, Babel, TypeScript); no physical build executed yet. |
| 2. All 10 exercise trackers validated against physical reference observations | **IMPLEMENTED & AUTO-TESTED / PHYSICAL DEFERRED** | 38/38 mobile suites + 5/5 Python suites pass; physical ground-truth validation pending. |
| 3. Camera positioning, readiness & tracking-loss recovery on real hardware | **IMPLEMENTED & AUTO-TESTED / PHYSICAL DEFERRED** | Readiness state machine & `PoseSkeletonOverlay` hook crash fixed; physical camera test pending. |
| 4. Qualified expert review of workout prescriptions & corrective coaching | **BLOCKED / PENDING PRODUCTION** | Provisional thresholds/instructions documented; unvalidated corrective coaching remains disabled. |
| 5. Live Supabase authentication, email verification & PostgreSQL RLS (STEP 7.3.2) | **DEFERRED (STEP 8)** | Offline-first client, SQL migrations, and security tests complete; live Supabase project deferred. |
| 6. Live cloud synchronization & multi-device conflict testing | **DEFERRED (STEP 8)** | Sync queue, tombstones, backoff, and account isolation auto-tested; live cloud test pending. |
| 7. Native local notification delivery & tap routing on Android/iOS | **IMPLEMENTED & AUTO-TESTED / PHYSICAL DEFERRED** | `expo-notifications@0.29.14` integrated; OS channel/tap verification on hardware pending. |
| 8. RevenueCat sandbox billing (Google Play & App Store) | **DEFERRED (STEP 8)** | `react-native-purchases@8.9.0` adapter & 72h offline TTL auto-tested; monetization enforcement disabled (`false`). |
| 9. Production exercise demonstration assets (10 exercises) & program covers (6) | **BLOCKED / PENDING PRODUCTION** | Asset manifest & offline fallback UI complete; currently clearly labeled placeholders. |
| 10. Final production App Icon, Adaptive Icon, Monochrome Icon & Splash PNGs | **BLOCKED / PENDING PRODUCTION** | `app.json` configured to `#0D0F12`/`#C4FF2E`; starter PNGs need final vector exports. |
| 11. Real-device Accessibility (TalkBack/VoiceOver, Dynamic Type, safe areas) | **IMPLEMENTED & AUTO-TESTED / PHYSICAL DEFERRED** | `>= 44pt` touch targets, WCAG AA+ contrast, `useReducedMotion` added; real-device screen audit pending. |
| 12. Real-device Battery, Native Memory, Latency & Camera FPS benchmarks | **DEFERRED (STEP 8)** | Synthetic JS benchmarks measured (`npm run bench`); physical profiling pending. |
| 13. Actual APK / AAB / IPA download & installed sizes | **DEFERRED (STEP 8)** | Bundled models audited (5.5 MB lite + 9.0 MB full); final binary sizes pending build. |
| 14. Privacy disclosures, data safety & backup-exclusion verification | **IMPLEMENTED / LEGAL REVIEW PENDING** | On-device processing, no raw video persistence, research mode disabled in prod; store privacy forms pending. |
| 15. Store submission screenshots, metadata & compliance review | **BLOCKED / PENDING PRODUCTION** | Must capture real screenshots from physical builds after production assets land. |
