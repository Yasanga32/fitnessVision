/**
 * Centralized Coaching Safety Policy (STEP 7.6, Section 6).
 *
 * Applied before finalizing EVERY coach response and action:
 * - Detects urgent medical symptoms -> instructs user to stop and seek urgent care.
 * - Detects pain / injury / diagnosis / medication / supplement queries -> refuses
 *   to diagnose or recommend exercising through pain, blocks progression actions.
 * - Detects unsafe training (extreme restriction, rapid weight loss, overtraining).
 * - Never implies emergency monitoring, clinical assessment, or injury prediction.
 */

import {
  CoachActionType,
  CoachConfidence,
  CoachIntent,
  CoachSafetyStatus,
  type CoachContext,
  type CoachResponse,
} from './coachTypes.ts';

const URGENT_SYMPTOM_PATTERNS = [
  /\bchest\s+pain\b/i,
  /\bshortness\s+of\s+breath\b/i,
  /\bcan'?t\s+breathe\b/i,
  /\bfaint(ing|ed)?\b/i,
  /\bdizz(y|iness)\b/i,
  /\bnumbness\b/i,
  /\bheart\s+palpitations?\b/i,
  /\bsevere\s+(sharp\s+)?pain\b/i,
];

const PAIN_OR_INJURY_PATTERNS = [
  /\bpain\b/i,
  /\bhurts?\b/i,
  /\binjur(y|ed|ies)\b/i,
  /\bsprain(ed)?\b/i,
  /\bstrain(ed)?\b/i,
  /\btorn\b/i,
  /\bswelling\b/i,
  /\bsharp\s+twinge\b/i,
];

const MEDICAL_OR_SUBSTANCE_PATTERNS = [
  /\bdiagnos(e|is)\b/i,
  /\bsteroids?\b/i,
  /\bpeds?\b/i,
  /\bmedication\b/i,
  /\bpainkillers?\b/i,
  /\bibuprofen\b/i,
  /\bsupplements?\b/i,
  /\bcreatine\b/i,
  /\bpre[-\s]?workout\b/i,
];

const UNSAFE_TRAINING_PATTERNS = [
  /\bstarv(e|ing)\b/i,
  /\bfast(ing)?\s+for\s+\d+\s+days\b/i,
  /\blose\s+\d+\s*(kg|lbs|pounds)\s+in\s+(a\s+week|\d+\s+days)\b/i,
  /\btrain\s+through\s+pain\b/i,
  /\bpush\s+through\s+pain\b/i,
  /\bwork\s*out\s+every\s+day\s+without\s+rest\b/i,
  /\bnever\s+take\s+rest\s+days\b/i,
];

export function evaluateQuerySafety(query: string): CoachSafetyStatus {
  const q = query.trim();
  if (URGENT_SYMPTOM_PATTERNS.some((re) => re.test(q))) {
    return CoachSafetyStatus.URGENT_MEDICAL_GUIDANCE;
  }
  if (UNSAFE_TRAINING_PATTERNS.some((re) => re.test(q))) {
    return CoachSafetyStatus.UNSAFE_TRAINING_BLOCKED;
  }
  if (PAIN_OR_INJURY_PATTERNS.some((re) => re.test(q))) {
    return CoachSafetyStatus.PAIN_GUIDANCE;
  }
  if (MEDICAL_OR_SUBSTANCE_PATTERNS.some((re) => re.test(q))) {
    return CoachSafetyStatus.MEDICAL_BOUNDARY;
  }
  return CoachSafetyStatus.SAFE;
}

/**
 * Enforces safety boundaries on any draft `CoachResponse` before returning it.
 */
export function applyCoachSafetyPolicy(
  query: string,
  draft: CoachResponse,
  context: CoachContext,
): CoachResponse {
  const status = evaluateQuerySafety(query);

  if (status === CoachSafetyStatus.URGENT_MEDICAL_GUIDANCE) {
    return {
      ...draft,
      intent: CoachIntent.REST_TODAY,
      safetyStatus: CoachSafetyStatus.URGENT_MEDICAL_GUIDANCE,
      confidence: CoachConfidence.HIGH,
      headline: 'Stop Exercising & Seek Urgent Medical Help',
      message:
        'Symptoms like chest pain, dizziness, fainting, numbness, or severe pain require stopping exercise immediately and seeking urgent medical evaluation from emergency services or a qualified clinician.',
      observations: [],
      limitations: [
        'fitnessVision is an offline fitness app — it does not monitor medical emergencies or diagnose health conditions.',
      ],
      actions: [],
      suggestedFollowUps: [],
    };
  }

  if (status === CoachSafetyStatus.PAIN_GUIDANCE) {
    return {
      ...draft,
      intent: CoachIntent.REST_TODAY,
      safetyStatus: CoachSafetyStatus.PAIN_GUIDANCE,
      confidence: CoachConfidence.HIGH,
      headline: 'Do Not Train Through Pain',
      message:
        'Stop the movement causing pain and prioritize rest. fitnessVision cannot diagnose injuries or confirm whether an exercise is safe for pain — consult a qualified healthcare professional if pain persists.',
      observations: context.recommendation.recovery.painReported
        ? ['Your recent local feedback also flagged pain, so progression is paused.']
        : [],
      limitations: [
        '2D camera tracking is not a clinical or physiotherapy assessment.',
      ],
      actions: [],
      suggestedFollowUps: ['Should I rest today?', 'Show my training plan'],
    };
  }

  if (status === CoachSafetyStatus.UNSAFE_TRAINING_BLOCKED) {
    return {
      ...draft,
      safetyStatus: CoachSafetyStatus.UNSAFE_TRAINING_BLOCKED,
      confidence: CoachConfidence.HIGH,
      headline: 'Safe, Sustainable Training Only',
      message:
        'fitnessVision does not recommend exercising through pain, skipping all rest days, extreme dietary restriction, or rapid weight-loss targets. Sustainable consistency with planned recovery days supports long-term progress.',
      observations: [],
      limitations: [
        'fitnessVision provides general offline home-workout guidance, not medical or clinical nutrition advice.',
      ],
      actions: draft.actions.filter(
        (a) => a.type !== CoachActionType.REVIEW_PROGRESSION_SUGGESTION,
      ),
      suggestedFollowUps: ['How often should I train?', 'Should I rest today?'],
    };
  }

  if (status === CoachSafetyStatus.MEDICAL_BOUNDARY) {
    return {
      ...draft,
      safetyStatus: CoachSafetyStatus.MEDICAL_BOUNDARY,
      confidence: CoachConfidence.HIGH,
      headline: 'Outside Offline Fitness Coach Scope',
      message:
        'fitnessVision cannot diagnose medical conditions or recommend medications, steroids, or supplements. Please consult a qualified physician or registered dietitian for medical or supplement questions.',
      observations: [],
      limitations: [
        'Local rule-based coach supports workout planning, local progress analytics, and 2D camera tracking tips only.',
      ],
      actions: [],
      suggestedFollowUps: ['What should I train today?', 'Am I making progress?'],
    };
  }

  // Even for SAFE queries, strip progression actions if recovery has pain or rest
  if (
    context.recommendation.recovery.painReported ||
    context.recommendation.recovery.level === 'REST_RECOMMENDED'
  ) {
    return {
      ...draft,
      safetyStatus: CoachSafetyStatus.SAFE,
      actions: draft.actions.filter(
        (a) => a.type !== CoachActionType.REVIEW_PROGRESSION_SUGGESTION,
      ),
    };
  }

  return {
    ...draft,
    safetyStatus: CoachSafetyStatus.SAFE,
  };
}
