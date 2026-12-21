/**
 * Deterministic Coaching Intent Recognition (STEP 7.6, Section 4).
 *
 * Matches all 14 supported intents plus supported exercise names and common
 * natural-language variations. Gracefully returns `AMBIGUOUS` or `UNSUPPORTED`
 * rather than pretending to understand unrestricted natural language.
 */

import { ExerciseId, type ExerciseTypeId } from '../types/exercise.ts';
import { CoachIntent } from './coachTypes.ts';

export const SUGGESTED_COACH_QUESTIONS: readonly string[] = [
  'What should I train today?',
  'Why was this workout recommended?',
  'Am I making progress?',
  'What are my personal records?',
  'Should I rest today?',
  'Show my training plan',
  'Why is my camera tracking unreliable?',
];

const EXERCISE_KEYWORDS: ReadonlyArray<[RegExp, ExerciseTypeId]> = [
  [/\bsquats?\b/i, ExerciseId.SQUAT],
  [/\bpush[-\s]?ups?\b/i, ExerciseId.PUSH_UP],
  [/\bbicep\s+curls?\b|\bcurls?\b/i, ExerciseId.BICEP_CURL],
  [/\bplanks?\b/i, ExerciseId.PLANK],
  [/\bglute\s+bridges?\b|\bbridges?\b/i, ExerciseId.GLUTE_BRIDGE],
  [/\blunges?\b/i, ExerciseId.LUNGE],
  [/\bcalf\s+raises?\b/i, ExerciseId.CALF_RAISE],
  [/\bjumping\s+jacks?\b/i, ExerciseId.JUMPING_JACK],
  [/\bshoulder\s+press(es)?\b/i, ExerciseId.SHOULDER_PRESS],
  [/\blateral\s+raises?\b/i, ExerciseId.LATERAL_RAISE],
];

export interface ResolvedIntent {
  intent: CoachIntent;
  exerciseId: ExerciseTypeId | null;
}

export function extractMentionedExercise(query: string): ExerciseTypeId | null {
  for (const [pattern, id] of EXERCISE_KEYWORDS) {
    if (pattern.test(query)) return id;
  }
  return null;
}

export function resolveCoachIntent(rawQuery: string): ResolvedIntent {
  const q = rawQuery.trim().toLowerCase();
  const exerciseId = extractMentionedExercise(q);

  if (q.length < 3 || /^(hi|hello|hey|help|yo|ok|thanks?)$/.test(q)) {
    return { intent: CoachIntent.AMBIGUOUS, exerciseId: null };
  }

  // Order specific intents before broader ones
  if (/camera|tracking|unreliable|landmark|visibility|lighting|framing|skeleton/.test(q)) {
    return { intent: CoachIntent.CAMERA_TRACKING_HELP, exerciseId };
  }
  if (/why.*recommend|why.*this\s+workout|why\s+was/.test(q)) {
    return { intent: CoachIntent.WHY_RECOMMENDED, exerciseId };
  }
  if (/personal\s+record|\bprs?\b|\bbest\b.*(reps?|hold|set|weight)/.test(q)) {
    return { intent: CoachIntent.PERSONAL_RECORDS, exerciseId };
  }
  if (/should\s+i\s+rest|rest\s+day|tired|fatigued?|sore(ness)?|recover(y|ing)?/.test(q)) {
    return { intent: CoachIntent.REST_TODAY, exerciseId };
  }
  if (/increase|\bprogression\b|harder|heavier|more\s+reps|more\s+sets|difficulty/.test(q)) {
    return { intent: CoachIntent.PROGRESSION_ADVICE, exerciseId };
  }
  if (/after\s+(my\s+)?workout|post[-\s]?workout|cool\s*down|just\s+finished/.test(q)) {
    return { intent: CoachIntent.POST_WORKOUT_ADVICE, exerciseId };
  }
  if (/this\s+week|weekly\s+(summary|report)|achieve.*week/.test(q)) {
    return { intent: CoachIntent.WEEKLY_SUMMARY, exerciseId };
  }
  if (/show.*plan|training\s+plan|weekly\s+plan|my\s+schedule/.test(q)) {
    return { intent: CoachIntent.SHOW_TRAINING_PLAN, exerciseId };
  }
  if (/how\s+often|days\s+per\s+week|frequency/.test(q)) {
    return { intent: CoachIntent.TRAINING_FREQUENCY, exerciseId };
  }
  if (/equipment|dumbbells?|bodyweight|no\s+equipment|bands?/.test(q)) {
    return { intent: CoachIntent.EQUIPMENT_WORKOUTS, exerciseId };
  }
  if (/consisten(t|cy)|streak|adherence/.test(q)) {
    return { intent: CoachIntent.CONSISTENCY_CHECK, exerciseId };
  }
  if (/improve|form|technique|tips?\s+(for|on)|how\s+to\s+do/.test(q) && exerciseId) {
    return { intent: CoachIntent.IMPROVE_EXERCISE, exerciseId };
  }
  if (/making\s+progress|my\s+progress|getting\s+better|how\s+am\s+i\s+doing/.test(q)) {
    return { intent: CoachIntent.PROGRESS_CHECK, exerciseId };
  }
  if (/train\s+today|workout\s+today|what\s+should\s+i\s+(do|train)|today'?s\s+workout/.test(q)) {
    return { intent: CoachIntent.TRAIN_TODAY, exerciseId };
  }
  if (exerciseId) {
    return { intent: CoachIntent.IMPROVE_EXERCISE, exerciseId };
  }

  return { intent: CoachIntent.UNSUPPORTED, exerciseId: null };
}
