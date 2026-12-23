/**
 * Account-Scoped Coach Preference & Premium Onboarding Draft Repository.
 *
 * - Persists `PersonalizedCoachPreferences` separately from `SubscriptionEntitlement`
 *   (editable preferences can never grant or modify premium entitlements).
 * - Persists `PendingPremiumOnboardingDraft` so user selections (coach, style,
 *   billing period) survive canceled or interrupted checkouts.
 * - Supports account isolation (`getAccountScopedStorageKey`) via `KeyValueStorage`.
 */

import {
  createDefaultWorkoutStorage,
  type KeyValueStorage,
} from '../workouts/workoutStorage.ts';
import {
  BuiltInCoachId,
  CoachingStyle,
  DEFAULT_PERSONALIZED_COACH_PREFERENCES,
  FeedbackFrequency,
  PERSONALIZED_COACH_PREFS_STORAGE_KEY,
  PERSONALIZED_COACH_SCHEMA_VERSION,
  PREMIUM_ONBOARDING_DRAFT_STORAGE_KEY,
  type CoachId,
  type PendingPremiumOnboardingDraft,
  type PersonalizedCoachPreferences,
} from './premiumCoachTypes.ts';
import { defaultCoachCatalog } from './coachCatalog.ts';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

const VALID_STYLES = new Set<string>(Object.values(CoachingStyle));
const VALID_FREQUENCIES = new Set<string>(Object.values(FeedbackFrequency));

export function normalizePersonalizedCoachPreferences(
  raw: Partial<PersonalizedCoachPreferences> | null | undefined,
  nowMs: number = Date.now(),
): PersonalizedCoachPreferences {
  const base = DEFAULT_PERSONALIZED_COACH_PREFERENCES;
  const coachId: CoachId =
    typeof raw?.coachId === 'string' &&
    raw.coachId.trim().length > 0 &&
    defaultCoachCatalog.getCoach(raw.coachId) !== null
      ? raw.coachId
      : base.coachId;

  const coachingStyle: CoachingStyle =
    typeof raw?.coachingStyle === 'string' && VALID_STYLES.has(raw.coachingStyle)
      ? (raw.coachingStyle as CoachingStyle)
      : base.coachingStyle;

  const feedbackFrequency: FeedbackFrequency =
    typeof raw?.feedbackFrequency === 'string' &&
    VALID_FREQUENCIES.has(raw.feedbackFrequency)
      ? (raw.feedbackFrequency as FeedbackFrequency)
      : base.feedbackFrequency;

  const motivationFrequency: FeedbackFrequency =
    typeof raw?.motivationFrequency === 'string' &&
    VALID_FREQUENCIES.has(raw.motivationFrequency)
      ? (raw.motivationFrequency as FeedbackFrequency)
      : base.motivationFrequency;

  return {
    schemaVersion: PERSONALIZED_COACH_SCHEMA_VERSION,
    coachId,
    coachingStyle,
    language:
      typeof raw?.language === 'string' && raw.language.trim().length > 0
        ? raw.language.trim()
        : base.language,
    voiceEnabled:
      typeof raw?.voiceEnabled === 'boolean' ? raw.voiceEnabled : base.voiceEnabled,
    voiceSpeed: clampNumber(raw?.voiceSpeed, 0.75, 1.35, base.voiceSpeed),
    voiceVolume: clampNumber(raw?.voiceVolume, 0.0, 1.0, base.voiceVolume),
    feedbackFrequency,
    motivationEnabled:
      typeof raw?.motivationEnabled === 'boolean'
        ? raw.motivationEnabled
        : base.motivationEnabled,
    motivationFrequency,
    updatedAtMs:
      typeof raw?.updatedAtMs === 'number' && raw.updatedAtMs > 0
        ? raw.updatedAtMs
        : nowMs,
  };
}

export interface ICoachPreferenceRepository {
  loadPreferences(accountId?: string | null): Promise<PersonalizedCoachPreferences>;
  savePreferences(
    patch: Partial<PersonalizedCoachPreferences>,
    accountId?: string | null,
  ): Promise<PersonalizedCoachPreferences>;
  loadOnboardingDraft(
    accountId?: string | null,
  ): Promise<PendingPremiumOnboardingDraft | null>;
  saveOnboardingDraft(
    draft: PendingPremiumOnboardingDraft,
    accountId?: string | null,
  ): Promise<PendingPremiumOnboardingDraft>;
  clearOnboardingDraft(accountId?: string | null): Promise<void>;
}

export class CoachPreferenceRepository implements ICoachPreferenceRepository {
  private readonly storage: KeyValueStorage;

  constructor(storage?: KeyValueStorage) {
    this.storage = storage ?? createDefaultWorkoutStorage();
  }

  private getPrefsKey(accountId?: string | null): string {
    return accountId
      ? `${PERSONALIZED_COACH_PREFS_STORAGE_KEY}.account.${accountId}`
      : `${PERSONALIZED_COACH_PREFS_STORAGE_KEY}.guest`;
  }

  private getDraftKey(accountId?: string | null): string {
    return accountId
      ? `${PREMIUM_ONBOARDING_DRAFT_STORAGE_KEY}.account.${accountId}`
      : `${PREMIUM_ONBOARDING_DRAFT_STORAGE_KEY}.guest`;
  }

  public async loadPreferences(
    accountId: string | null = null,
  ): Promise<PersonalizedCoachPreferences> {
    try {
      const raw = await this.storage.getItem(this.getPrefsKey(accountId));
      if (!raw) {
        return { ...DEFAULT_PERSONALIZED_COACH_PREFERENCES };
      }
      const parsed = JSON.parse(raw) as Partial<PersonalizedCoachPreferences>;
      return normalizePersonalizedCoachPreferences(parsed);
    } catch {
      return { ...DEFAULT_PERSONALIZED_COACH_PREFERENCES };
    }
  }

  public async savePreferences(
    patch: Partial<PersonalizedCoachPreferences>,
    accountId: string | null = null,
  ): Promise<PersonalizedCoachPreferences> {
    const current = await this.loadPreferences(accountId);
    const next = normalizePersonalizedCoachPreferences(
      {
        ...current,
        ...patch,
        updatedAtMs: Date.now(),
      },
      Date.now(),
    );
    await this.storage.setItem(this.getPrefsKey(accountId), JSON.stringify(next));
    return next;
  }

  public async loadOnboardingDraft(
    accountId: string | null = null,
  ): Promise<PendingPremiumOnboardingDraft | null> {
    try {
      const raw = await this.storage.getItem(this.getDraftKey(accountId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<PendingPremiumOnboardingDraft>;
      if (!parsed || typeof parsed !== 'object') return null;
      const coachId: CoachId =
        typeof parsed.coachId === 'string' &&
        defaultCoachCatalog.getCoach(parsed.coachId) !== null
          ? parsed.coachId
          : BuiltInCoachId.MAYA;
      const coachingStyle: CoachingStyle =
        typeof parsed.coachingStyle === 'string' &&
        VALID_STYLES.has(parsed.coachingStyle)
          ? (parsed.coachingStyle as CoachingStyle)
          : CoachingStyle.BALANCED;
      return {
        coachId,
        coachingStyle,
        selectedBillingPeriod:
          parsed.selectedBillingPeriod === 'MONTHLY' ? 'MONTHLY' : 'ANNUAL',
        selectedProductId:
          typeof parsed.selectedProductId === 'string'
            ? parsed.selectedProductId
            : null,
        lastStepIndex:
          typeof parsed.lastStepIndex === 'number' && parsed.lastStepIndex >= 0
            ? Math.floor(parsed.lastStepIndex)
            : 0,
        updatedAtMs:
          typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
      };
    } catch {
      return null;
    }
  }

  public async saveOnboardingDraft(
    draft: PendingPremiumOnboardingDraft,
    accountId: string | null = null,
  ): Promise<PendingPremiumOnboardingDraft> {
    const normalized: PendingPremiumOnboardingDraft = {
      ...draft,
      updatedAtMs: Date.now(),
    };
    await this.storage.setItem(
      this.getDraftKey(accountId),
      JSON.stringify(normalized),
    );
    return normalized;
  }

  public async clearOnboardingDraft(accountId: string | null = null): Promise<void> {
    await this.storage.removeItem(this.getDraftKey(accountId));
  }
}
