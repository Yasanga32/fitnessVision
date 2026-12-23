/**
 * Pre-Generated Coach Audio Asset Manifest & Unified Resolver.
 *
 * Organizes studio voice clips under:
 *   mobile/assets/audio/coaches/{alex,maya}/{previews,rep_counts,form_corrections,motivation,workout_events}/
 *
 * IMPORTANT:
 * - Never references nonexistent files as if they were bundled.
 * - While studio audio files have not been generated yet, `isBundledAsset` is
 *   explicitly `false` and the resolver returns `sourceKind: 'development_tts_fallback'`
 *   with `isFallbackVoice: true` so the UI and playback service never misrepresent
 *   native TTS as a studio voice clip.
 * - Once `.mp3`/`.m4a` clips are generated, register them via `registerBundledAudioSource(...)`
 *   to switch seamlessly to zero-cost local audio playback.
 */

import {
  BuiltInCoachId,
  CoachAudioCategory,
  CoachingStyle,
  type CoachAudioAssetEntry,
  type CoachAudioResolution,
  type CoachId,
} from './premiumCoachTypes.ts';
import { defaultCoachCatalog } from './coachCatalog.ts';

interface CueTemplate {
  key: string;
  category: CoachAudioCategory;
  fileName: string;
  transcript: string;
}

const SHARED_REP_COUNT_CUES: readonly CueTemplate[] = Array.from(
  { length: 20 },
  (_, idx) => {
    const n = idx + 1;
    return {
      key: `rep_${n}`,
      category: CoachAudioCategory.REP_COUNTS,
      fileName: `rep_${String(n).padStart(2, '0')}.mp3`,
      transcript: `${n}!`,
    };
  },
);

const SHARED_FORM_CORRECTION_CUES: readonly CueTemplate[] = [
  {
    key: 'form_elbows_steady',
    category: CoachAudioCategory.FORM_CORRECTIONS,
    fileName: 'elbows_steady.mp3',
    transcript: 'Keep your elbows steady.',
  },
  {
    key: 'form_control_movement',
    category: CoachAudioCategory.FORM_CORRECTIONS,
    fileName: 'control_movement.mp3',
    transcript: 'Control the movement.',
  },
  {
    key: 'form_full_range',
    category: CoachAudioCategory.FORM_CORRECTIONS,
    fileName: 'full_range.mp3',
    transcript: 'Use full range of motion.',
  },
  {
    key: 'form_stay_in_frame',
    category: CoachAudioCategory.FORM_CORRECTIONS,
    fileName: 'stay_in_frame.mp3',
    transcript: 'Step clearly back into the camera frame.',
  },
  {
    key: 'form_core_engaged',
    category: CoachAudioCategory.FORM_CORRECTIONS,
    fileName: 'core_engaged.mp3',
    transcript: 'Keep your core steady and aligned.',
  },
];

const SHARED_MOTIVATION_CUES: readonly CueTemplate[] = [
  {
    key: 'motivation_halfway',
    category: CoachAudioCategory.MOTIVATION,
    fileName: 'halfway.mp3',
    transcript: 'Halfway there! Keep your form sharp.',
  },
  {
    key: 'motivation_final_reps',
    category: CoachAudioCategory.MOTIVATION,
    fileName: 'final_reps.mp3',
    transcript: 'Strong finish — just a few reps left!',
  },
  {
    key: 'motivation_great_pace',
    category: CoachAudioCategory.MOTIVATION,
    fileName: 'great_pace.mp3',
    transcript: 'Great control and steady pace.',
  },
];

const SHARED_WORKOUT_EVENT_CUES: readonly CueTemplate[] = [
  {
    key: 'event_workout_intro',
    category: CoachAudioCategory.WORKOUT_EVENTS,
    fileName: 'workout_intro.mp3',
    transcript: "Let's begin your workout. Focus on smooth, controlled movement.",
  },
  {
    key: 'event_set_complete',
    category: CoachAudioCategory.WORKOUT_EVENTS,
    fileName: 'set_complete.mp3',
    transcript: 'Great job! Set complete.',
  },
  {
    key: 'event_rest_10s',
    category: CoachAudioCategory.WORKOUT_EVENTS,
    fileName: 'rest_10s.mp3',
    transcript: 'Ten seconds of rest remaining.',
  },
  {
    key: 'event_rest_complete',
    category: CoachAudioCategory.WORKOUT_EVENTS,
    fileName: 'rest_complete.mp3',
    transcript: 'Rest complete. Get ready for your next set.',
  },
  {
    key: 'event_workout_complete',
    category: CoachAudioCategory.WORKOUT_EVENTS,
    fileName: 'workout_complete.mp3',
    transcript: 'Workout complete! Awesome effort today.',
  },
];

function buildManifestEntriesForCoach(coachId: CoachId): CoachAudioAssetEntry[] {
  const coach = defaultCoachCatalog.getCoachOrDefault(coachId);
  const entries: CoachAudioAssetEntry[] = [];

  // Previews for each coaching style
  for (const style of Object.values(CoachingStyle)) {
    const assetKey = `preview_${style}`;
    entries.push({
      assetKey,
      coachId: coach.id,
      category: CoachAudioCategory.PREVIEWS,
      expectedRelativePath: `assets/audio/coaches/${coach.id}/previews/preview_${style}.mp3`,
      transcript: coach.styleSamples[style],
      isBundledAsset: false,
      assetSource: null,
    });
  }

  const allCues = [
    ...SHARED_REP_COUNT_CUES,
    ...SHARED_FORM_CORRECTION_CUES,
    ...SHARED_MOTIVATION_CUES,
    ...SHARED_WORKOUT_EVENT_CUES,
  ];

  for (const cue of allCues) {
    entries.push({
      assetKey: cue.key,
      coachId: coach.id,
      category: cue.category,
      expectedRelativePath: `assets/audio/coaches/${coach.id}/${cue.category}/${cue.fileName}`,
      transcript: cue.transcript,
      isBundledAsset: false,
      assetSource: null,
    });
  }

  return entries;
}

export class CoachAudioManifestResolver {
  private readonly entries = new Map<string, CoachAudioAssetEntry>();

  constructor(
    coachIds: readonly CoachId[] = [BuiltInCoachId.ALEX, BuiltInCoachId.MAYA],
  ) {
    for (const id of coachIds) {
      for (const entry of buildManifestEntriesForCoach(id)) {
        this.entries.set(this.toCompositeKey(entry.coachId, entry.assetKey), entry);
      }
    }
  }

  private toCompositeKey(coachId: CoachId, assetKey: string): string {
    return `${coachId}::${assetKey}`;
  }

  /**
   * Register an actual bundled audio file once generated (e.g. `require('../../assets/...')`).
   */
  public registerBundledAudioSource(
    coachId: CoachId,
    assetKey: string,
    assetSource: number | string,
  ): boolean {
    const key = this.toCompositeKey(coachId, assetKey);
    const existing = this.entries.get(key);
    if (!existing) return false;
    this.entries.set(key, {
      ...existing,
      isBundledAsset: true,
      assetSource,
    });
    return true;
  }

  public listAssetsForCoach(coachId: CoachId): CoachAudioAssetEntry[] {
    const results: CoachAudioAssetEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.coachId === coachId) {
        results.push(entry);
      }
    }
    return results;
  }

  public resolve(
    coachId: CoachId,
    assetKey: string,
    fallbackTranscript?: string,
  ): CoachAudioResolution {
    const entry = this.entries.get(this.toCompositeKey(coachId, assetKey)) ?? null;
    if (!entry) {
      return {
        found: false,
        entry: null,
        sourceKind: 'development_tts_fallback',
        isFallbackVoice: true,
        transcript: fallbackTranscript ?? '',
      };
    }

    if (entry.isBundledAsset && entry.assetSource != null) {
      return {
        found: true,
        entry,
        sourceKind: 'bundled_audio',
        isFallbackVoice: false,
        transcript: entry.transcript,
      };
    }

    return {
      found: true,
      entry,
      sourceKind: 'development_tts_fallback',
      isFallbackVoice: true,
      transcript: entry.transcript,
    };
  }

  public getPreviewAssetKey(style: CoachingStyle): string {
    return `preview_${style}`;
  }

  public getRepAssetKey(repNumber: number): string | null {
    if (!Number.isInteger(repNumber) || repNumber < 1 || repNumber > 20) {
      return null;
    }
    return `rep_${repNumber}`;
  }
}

export const defaultCoachAudioManifest = new CoachAudioManifestResolver();
