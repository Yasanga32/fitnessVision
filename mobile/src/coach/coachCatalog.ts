/**
 * Configurable AI Coach Catalog & Coaching Style Metadata.
 *
 * Coaches are defined as structured data (never hardcoded in UI components),
 * making it straightforward to register additional coaches in future releases.
 */

import {
  BuiltInCoachId,
  CoachingStyle,
  FeedbackFrequency,
  type CoachId,
  type CoachProfile,
} from './premiumCoachTypes.ts';

export interface CoachingStyleMetadata {
  id: CoachingStyle;
  label: string;
  shortDescription: string;
  toneSummary: string;
}

export const COACHING_STYLE_CATALOG: readonly CoachingStyleMetadata[] = [
  {
    id: CoachingStyle.MOTIVATIONAL,
    label: 'Motivational',
    shortDescription: 'Energetic, encouraging, and performance-focused.',
    toneSummary: 'High energy & momentum',
  },
  {
    id: CoachingStyle.FRIENDLY,
    label: 'Friendly',
    shortDescription: 'Supportive, patient, and conversational.',
    toneSummary: 'Warm & encouraging',
  },
  {
    id: CoachingStyle.FOCUSED,
    label: 'Focused',
    shortDescription: 'Concise, technical, and form-focused.',
    toneSummary: 'Direct & precise',
  },
  {
    id: CoachingStyle.BALANCED,
    label: 'Balanced',
    shortDescription: 'A combination of encouragement and technical guidance.',
    toneSummary: 'Supportive & clear',
  },
] as const;

export const FEEDBACK_FREQUENCY_CATALOG: readonly {
  id: FeedbackFrequency;
  label: string;
  description: string;
  minCooldownMs: number;
}[] = [
  {
    id: FeedbackFrequency.MINIMAL,
    label: 'Minimal',
    description: 'Essential rep counts and safety cues only.',
    minCooldownMs: 12000,
  },
  {
    id: FeedbackFrequency.BALANCED,
    label: 'Balanced',
    description: 'Steady guidance without talking over your set.',
    minCooldownMs: 7000,
  },
  {
    id: FeedbackFrequency.FREQUENT,
    label: 'Frequent',
    description: 'More regular encouragement and form reminders.',
    minCooldownMs: 4500,
  },
] as const;

export const INITIAL_COACH_PROFILES: readonly CoachProfile[] = [
  {
    id: BuiltInCoachId.ALEX,
    name: 'Alex',
    gender: 'male',
    tagline: 'Confident · Energetic Performance Coach',
    voiceDescription: 'Male voice · Confident, clear, and energetic',
    personalitySummary:
      'Brings steady drive and crisp cues to help you finish every set strong.',
    accentColor: '#C4FF2E',
    portraitVariant: 'alex',
    defaultStyle: CoachingStyle.MOTIVATIONAL,
    supportedLanguages: ['en'],
    providerVoiceIds: {
      elevenlabs: 'fv_alex_male_pro_v1',
      googleCloudTts: 'en-US-Neural2-D',
      openaiTts: 'onyx',
      nativePitch: 0.92,
      nativeRateMultiplier: 1.02,
      nativePreferredGender: 'male',
    },
    styleSamples: {
      [CoachingStyle.MOTIVATIONAL]:
        "I'm Alex. Lock in your stance, control every rep, and let's finish this set strong!",
      [CoachingStyle.FRIENDLY]:
        "Hey, I'm Alex. Take your time setting up — I'll count your reps and keep you steady.",
      [CoachingStyle.FOCUSED]:
        "I'm Alex. Keep your elbows stacked, move through full range, and hold tempo.",
      [CoachingStyle.BALANCED]:
        "I'm Alex, your AI coach. Keep your form clean and steady — you've got this set.",
    },
  },
  {
    id: BuiltInCoachId.MAYA,
    name: 'Maya',
    gender: 'female',
    tagline: 'Warm · Supportive Form & Consistency Coach',
    voiceDescription: 'Female voice · Warm, professional, and supportive',
    personalitySummary:
      'Guides you with calm clarity, practical form cues, and steady encouragement.',
    accentColor: '#56E39F',
    portraitVariant: 'maya',
    defaultStyle: CoachingStyle.BALANCED,
    supportedLanguages: ['en'],
    providerVoiceIds: {
      elevenlabs: 'fv_maya_female_pro_v1',
      googleCloudTts: 'en-US-Neural2-F',
      openaiTts: 'nova',
      nativePitch: 1.08,
      nativeRateMultiplier: 0.98,
      nativePreferredGender: 'female',
    },
    styleSamples: {
      [CoachingStyle.MOTIVATIONAL]:
        "I'm Maya! Great energy today — stay tall, own every rep, and finish strong!",
      [CoachingStyle.FRIENDLY]:
        "Hi, I'm Maya. We'll take this at your pace — I'm right here guiding every rep.",
      [CoachingStyle.FOCUSED]:
        "I'm Maya. Maintain steady alignment, control the lowering phase, and hit full depth.",
      [CoachingStyle.BALANCED]:
        "Hi, I'm Maya, your AI coach. Focus on smooth control — I'll cheer you on and watch your form.",
    },
  },
] as const;

export class CoachCatalogRegistry {
  private readonly profiles = new Map<CoachId, CoachProfile>();

  constructor(initialProfiles: readonly CoachProfile[] = INITIAL_COACH_PROFILES) {
    for (const profile of initialProfiles) {
      this.profiles.set(profile.id, profile);
    }
  }

  public registerCoach(profile: CoachProfile): void {
    this.profiles.set(profile.id, profile);
  }

  public listCoaches(): CoachProfile[] {
    return Array.from(this.profiles.values());
  }

  public getCoach(coachId: CoachId): CoachProfile | null {
    return this.profiles.get(coachId) ?? null;
  }

  public getCoachOrDefault(coachId: CoachId): CoachProfile {
    return (
      this.profiles.get(coachId) ??
      this.profiles.get(BuiltInCoachId.MAYA) ??
      INITIAL_COACH_PROFILES[0]
    );
  }

  public getStyleSampleDialogue(
    coachId: CoachId,
    style: CoachingStyle,
  ): string {
    const coach = this.getCoachOrDefault(coachId);
    return coach.styleSamples[style] ?? coach.styleSamples[CoachingStyle.BALANCED];
  }
}

export const defaultCoachCatalog = new CoachCatalogRegistry();

export function getCoachingStyleMetadata(
  style: CoachingStyle,
): CoachingStyleMetadata {
  return (
    COACHING_STYLE_CATALOG.find((s) => s.id === style) ??
    COACHING_STYLE_CATALOG[3]
  );
}

export function getFeedbackCooldownMs(frequency: FeedbackFrequency): number {
  const entry = FEEDBACK_FREQUENCY_CATALOG.find((f) => f.id === frequency);
  return entry ? entry.minCooldownMs : 7000;
}
