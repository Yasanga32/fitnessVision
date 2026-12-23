/**
 * Strongly Typed Premium Personalized AI Fitness Coach Contracts.
 *
 * Uses `as const` + union types (no TypeScript `enum`) for Node 22
 * `--experimental-strip-types`, `tsc`, and Babel/Metro compatibility.
 */

export const PERSONALIZED_COACH_SCHEMA_VERSION = 1 as const;
export const PERSONALIZED_COACH_PREFS_STORAGE_KEY =
  'fitnessVision.personalizedCoachPrefs.v1' as const;
export const PREMIUM_ONBOARDING_DRAFT_STORAGE_KEY =
  'fitnessVision.premiumOnboardingDraft.v1' as const;
export const AI_USAGE_STORAGE_KEY = 'fitnessVision.aiCoachUsage.v1' as const;

export const BuiltInCoachId = {
  ALEX: 'alex',
  MAYA: 'maya',
} as const;

export type BuiltInCoachId =
  (typeof BuiltInCoachId)[keyof typeof BuiltInCoachId];

/** Open string union so additional coaches can be registered via data without UI changes. */
export type CoachId = BuiltInCoachId | (string & {});

export const CoachingStyle = {
  MOTIVATIONAL: 'motivational',
  FRIENDLY: 'friendly',
  FOCUSED: 'focused',
  BALANCED: 'balanced',
} as const;

export type CoachingStyle = (typeof CoachingStyle)[keyof typeof CoachingStyle];

export const FeedbackFrequency = {
  MINIMAL: 'minimal',
  BALANCED: 'balanced',
  FREQUENT: 'frequent',
} as const;

export type FeedbackFrequency =
  (typeof FeedbackFrequency)[keyof typeof FeedbackFrequency];

export const TTSProviderKind = {
  PRE_GENERATED_AUDIO: 'pre_generated_audio',
  NATIVE_TTS: 'native_tts',
  ELEVENLABS: 'elevenlabs',
  GOOGLE_CLOUD_TTS: 'google_cloud_tts',
  OPENAI_TTS: 'openai_tts',
} as const;

export type TTSProviderKind =
  (typeof TTSProviderKind)[keyof typeof TTSProviderKind];

export const CoachAudioCategory = {
  PREVIEWS: 'previews',
  REP_COUNTS: 'rep_counts',
  FORM_CORRECTIONS: 'form_corrections',
  MOTIVATION: 'motivation',
  WORKOUT_EVENTS: 'workout_events',
} as const;

export type CoachAudioCategory =
  (typeof CoachAudioCategory)[keyof typeof CoachAudioCategory];

export interface CoachProviderVoiceIds {
  elevenlabs: string;
  googleCloudTts: string;
  openaiTts: string;
  /** Native expo-speech fallback tuning (never represented as studio premium voice). */
  nativePitch: number;
  nativeRateMultiplier: number;
  nativePreferredGender: 'male' | 'female';
}

export interface CoachProfile {
  id: CoachId;
  name: string;
  gender: 'male' | 'female';
  tagline: string;
  voiceDescription: string;
  personalitySummary: string;
  accentColor: string;
  portraitVariant: 'alex' | 'maya' | 'custom';
  defaultStyle: CoachingStyle;
  supportedLanguages: readonly string[];
  providerVoiceIds: CoachProviderVoiceIds;
  /** Sample dialogues per coaching style for onboarding & settings previews. */
  styleSamples: Readonly<Record<CoachingStyle, string>>;
}

export interface PersonalizedCoachPreferences {
  schemaVersion: typeof PERSONALIZED_COACH_SCHEMA_VERSION;
  coachId: CoachId;
  coachingStyle: CoachingStyle;
  language: string;
  voiceEnabled: boolean;
  voiceSpeed: number;
  voiceVolume: number;
  feedbackFrequency: FeedbackFrequency;
  motivationEnabled: boolean;
  motivationFrequency: FeedbackFrequency;
  updatedAtMs: number;
}

export const DEFAULT_PERSONALIZED_COACH_PREFERENCES: PersonalizedCoachPreferences =
  {
    schemaVersion: PERSONALIZED_COACH_SCHEMA_VERSION,
    coachId: BuiltInCoachId.MAYA,
    coachingStyle: CoachingStyle.BALANCED,
    language: 'en',
    voiceEnabled: true,
    voiceSpeed: 1.0,
    voiceVolume: 1.0,
    feedbackFrequency: FeedbackFrequency.BALANCED,
    motivationEnabled: true,
    motivationFrequency: FeedbackFrequency.BALANCED,
    updatedAtMs: 0,
  };

/**
 * Preserved across interrupted/canceled checkout so the user never loses their
 * selected coach, style, or plan when returning to Premium onboarding.
 */
export interface PendingPremiumOnboardingDraft {
  coachId: CoachId;
  coachingStyle: CoachingStyle;
  selectedBillingPeriod: 'MONTHLY' | 'ANNUAL';
  selectedProductId: string | null;
  lastStepIndex: number;
  updatedAtMs: number;
}

// ---------------------------------------------------------------------------
// Pre-Generated Audio Manifest & Playback Contracts
// ---------------------------------------------------------------------------

export interface CoachAudioAssetEntry {
  assetKey: string;
  coachId: CoachId;
  category: CoachAudioCategory;
  /** Expected relative path under `mobile/assets/audio/coaches/...` once generated. */
  expectedRelativePath: string;
  /** Exact transcript used for development TTS fallback & accessibility captions. */
  transcript: string;
  /** True ONLY when an actual bundled audio file is registered in the resolver. */
  isBundledAsset: boolean;
  /** Optional bundled React Native `require(...)` handle or local file URI. */
  assetSource?: number | string | null;
}

export interface CoachAudioResolution {
  found: boolean;
  entry: CoachAudioAssetEntry | null;
  sourceKind: 'bundled_audio' | 'development_tts_fallback';
  isFallbackVoice: boolean;
  transcript: string;
}

// ---------------------------------------------------------------------------
// Structured Cloud AI Coaching Payloads & Validated Response Schemas
// ---------------------------------------------------------------------------

export interface DetectedSetIssue {
  type: string;
  affected_reps: number[];
}

/**
 * Compact structured JSON sent to the secure backend after a set completes.
 * NEVER includes raw camera frames, video, or unnecessary PII.
 */
export interface BetweenSetSummaryPayload {
  exercise: string;
  set_number: number;
  target_reps: number;
  completed_reps: number;
  /** Optional hold duration for time-based exercises (e.g. plank). */
  hold_duration_sec?: number;
  /** Null when pose confidence was insufficient to compute a score. */
  form_score: number | null;
  average_peak_angle: number | null;
  tracking_confidence: 'high' | 'moderate' | 'low';
  issues: DetectedSetIssue[];
  coach_preferences: {
    coach_id: CoachId;
    style: CoachingStyle;
    language: string;
  };
}

export type CloudCoachTone =
  | 'encouraging'
  | 'supportive'
  | 'focused'
  | 'neutral';

export type CloudCoachPriority = 'safety' | 'high' | 'normal' | 'low';

export interface CloudCoachStructuredResponse {
  message: string;
  tone: CloudCoachTone;
  priority: CloudCoachPriority;
  detected_issue: string | null;
  provider_kind: 'CLOUD_LLM' | 'LOCAL_RULE_BASED';
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  from_cache?: boolean;
}

export interface PostWorkoutExerciseMetric {
  exercise: string;
  completed_sets: number;
  completed_reps: number;
  hold_duration_sec: number;
  average_form_score: number | null;
  top_issues: string[];
}

export interface PostWorkoutComparisonMetric {
  previous_workout_date_iso: string;
  previous_total_reps: number;
  previous_total_sets: number;
  rep_delta: number;
}

export interface PostWorkoutAiSummaryPayload {
  workout_id: string;
  workout_name: string;
  duration_sec: number;
  total_sets: number;
  total_reps: number;
  overall_form_score: number | null;
  tracking_confidence: 'high' | 'moderate' | 'low';
  exercises: PostWorkoutExerciseMetric[];
  most_frequent_issues: string[];
  previous_comparison: PostWorkoutComparisonMetric | null;
  coach_preferences: {
    coach_id: CoachId;
    style: CoachingStyle;
    language: string;
  };
}

export interface PostWorkoutAiSummaryResponse {
  headline: string;
  summary_message: string;
  highlights: string[];
  next_session_recommendation: string;
  tone: CloudCoachTone;
  provider_kind: 'CLOUD_LLM' | 'LOCAL_RULE_BASED';
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  from_cache?: boolean;
}

// ---------------------------------------------------------------------------
// Dynamic TTS Provider Contracts
// ---------------------------------------------------------------------------

export interface TTSRequest {
  text: string;
  coachId: CoachId;
  language: string;
  speed: number;
  volume: number;
  /** Optional pre-generated asset key to prefer zero-cost local playback. */
  preGeneratedAssetKey?: string;
  priority?: CloudCoachPriority;
  /** True only when user has a verified premium entitlement for cloud TTS. */
  allowCloudTts: boolean;
}

export interface TTSResult {
  ok: boolean;
  providerUsed: TTSProviderKind;
  isFallbackVoice: boolean;
  fromCache: boolean;
  charactersSynthesized: number;
  cancelled?: boolean;
  error?: string;
}

export interface ITTSProvider {
  readonly providerKind: TTSProviderKind;
  readonly providerName: string;
  readonly isCloudProvider: boolean;
  isAvailable(): boolean;
  synthesizeAndPlay(
    request: TTSRequest,
    signal?: AbortSignal,
  ): Promise<TTSResult>;
  stop(): Promise<void> | void;
}

// ---------------------------------------------------------------------------
// AI Usage Tracking & Cost-Control Contracts
// ---------------------------------------------------------------------------

export interface AIUsageLimits {
  maxCloudRequestsPerWorkout: number;
  maxCloudRequestsPerDay: number;
  maxTtsCharactersPerDay: number;
  maxOutputTokensPerRequest: number;
}

export const DEFAULT_AI_USAGE_LIMITS: AIUsageLimits = {
  maxCloudRequestsPerWorkout: 12,
  maxCloudRequestsPerDay: 40,
  maxTtsCharactersPerDay: 6000,
  maxOutputTokensPerRequest: 140,
};

export interface AIUsageRecord {
  dayKeyIso: string;
  workoutId: string | null;
  workoutCloudRequests: number;
  dailyCloudRequests: number;
  dailyInputTokens: number;
  dailyOutputTokens: number;
  dailyTtsCharacters: number;
  updatedAtMs: number;
}

export interface AIUsageCheckResult {
  allowed: boolean;
  reason: string;
  remainingWorkoutRequests: number;
  remainingDailyRequests: number;
  remainingDailyTtsCharacters: number;
}
