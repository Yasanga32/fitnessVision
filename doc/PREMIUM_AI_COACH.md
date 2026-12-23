# Premium Personalized AI Fitness Coach Architecture

## 1. Overview & Hybrid Architecture

`fitnessVision` implements a privacy-first, low-latency **Hybrid AI Coaching Architecture** built on top of the existing on-device MediaPipe pose tracking engine, STEP 7.6 `ICoachProvider`, STEP 7.9 Subscription/Entitlement engine, and STEP 6.1.7 Voice infrastructure.

- **During Exercise (On-Device, 0ms network dependency):**
  - Existing on-device MediaPipe Pose Landmarker + exercise trackers handle joint angles, rep counting, stage detection, and real-time cues.
  - Pre-generated audio assets (`CoachAudioManifestResolver`) and local native TTS (`ExpoSpeechProvider`) deliver immediate rep counts, form cues, and safety alerts without any cloud API calls.
- **Between Sets & Post-Workout (Cloud AI via Secure Backend):**
  - Compact structured JSON summaries (`BetweenSetSummaryPayload`, `PostWorkoutAiSummaryPayload`) are sent **only** when a set or workout completes — never per frame, never per rep, and **never** raw camera frames or video.
  - Routed exclusively through the authenticated Supabase Edge Function (`supabase/functions/ai-coach/index.ts`), which verifies the caller's JWT, checks server-side Premium entitlement, enforces daily request quotas, calls Gemini Flash-Lite (`gemini-2.5-flash-lite` by default, `maxOutputTokens <= 140`), and validates output JSON.
  - If offline, unconfigured, over quota, or non-premium, `HybridCoachProvider` silently falls back to style-aware deterministic local coaching.

## 2. Environment Variables & Secrets

### Mobile (`mobile/.env` — Publishable / Non-Secret ONLY)
- `EXPO_PUBLIC_SUPABASE_URL` — Supabase project HTTPS URL.
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` — Supabase publishable anon key.
- `EXPO_PUBLIC_AI_COACH_ENDPOINT` *(optional)* — Defaults to `${EXPO_PUBLIC_SUPABASE_URL}/functions/v1/ai-coach`.
- `EXPO_PUBLIC_AI_COACH_MODEL` *(optional)* — Defaults to `gemini-2.5-flash-lite`.
- `EXPO_PUBLIC_CLOUD_TTS_ENDPOINT` *(optional)* — Authenticated backend TTS proxy URL.
- `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` / `EXPO_PUBLIC_REVENUECAT_IOS_KEY` — Public RevenueCat SDK keys.
- `EXPO_PUBLIC_MONETIZATION_ENFORCEMENT` — Set to `true` only after store products and backend entitlement verification are configured.

### Backend Only (Supabase Edge Function Secrets — NEVER in Mobile)
Configure via `supabase secrets set ...`:
- `GEMINI_API_KEY` — Google Gemini API key for `gemini-2.5-flash-lite`.
- `REVENUECAT_SECRET_API_KEY` — Server-side entitlement verification key.
- `REVENUECAT_ENTITLEMENT_ID` — Entitlement identifier (default `pro`).
- `AI_COACH_MAX_DAILY_REQUESTS` — Server-side daily quota per user (default `40`).
- Optional server-side TTS provider keys (`ELEVENLABS_API_KEY`, `GOOGLE_TTS_API_KEY`, `OPENAI_API_KEY`) when deploying a companion TTS proxy function.

## 3. Pre-Generated Voice Asset Generation & Integration

Expected asset directory:
```text
mobile/assets/audio/coaches/
├── alex/{previews,rep_counts,form_corrections,motivation,workout_events}/
└── maya/{previews,rep_counts,form_corrections,motivation,workout_events}/
```

1. Generate appropriately licensed studio `.mp3` / `.m4a` clips matching the exact keys and transcripts listed in `mobile/src/coach/coachAudioManifest.ts`.
2. Register each bundled file via `defaultCoachAudioManifest.registerBundledAudioSource(coachId, assetKey, require('../../assets/audio/coaches/...'))`.
3. Provide a `BundledAudioPlayerLike` implementation (e.g., via `expo-av` / `expo-audio` when added to a future native build) to `CoachVoiceService`.
4. Until bundled studio clips are registered, `CoachAudioManifestResolver` explicitly flags `sourceKind: 'development_tts_fallback'` (`isFallbackVoice: true`) and never represents fallback native TTS as a studio voice.

## 4. Cost Measurement & Limits

Actual per-workout cost depends on input/output token counts, workout length (number of sets), TTS provider pricing, and audio length — do not assume a fixed sub-\$0.001 figure without measuring real production traffic. Built-in protections:
- Client-side `AIUsageTrackingService`: default caps of 12 cloud requests/workout, 40/day, 6,000 cloud TTS chars/day, and 140 max output tokens/request.
- Client-side deduplication & LRU caching (`CloudCoachClient`, `AudioCacheService`).
- Server-side 8 KB payload cap, daily request cap (`ai_coach_usage`), and token accounting in `supabase/functions/ai-coach/index.ts`.

## 5. Remaining External Setup (Not Production-Ready Until Configured)
- Deploy `supabase/migrations/202612230001_ai_coach_usage_and_entitlements.sql` and `supabase/functions/ai-coach/index.ts` to a live Supabase project with `GEMINI_API_KEY` and `REVENUECAT_SECRET_API_KEY`.
- Configure Google Play / App Store subscription products in RevenueCat and enable `EXPO_PUBLIC_MONETIZATION_ENFORCEMENT=true`.
- Generate and bundle licensed studio voice clips for Alex and Maya under `mobile/assets/audio/coaches/`.
