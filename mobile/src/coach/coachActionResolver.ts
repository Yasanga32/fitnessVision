/**
 * Validated Coaching Action Resolver (STEP 7.6, Section 11).
 *
 * Validates every referenced `programId`, `exerciseId`, and `progressionId`
 * against the authoritative `ExerciseRegistry`, `INITIAL_WORKOUT_PROGRAMS`,
 * and current `CoachContext` so arbitrary or stale navigation targets are rejected.
 */

import { defaultExerciseRegistry, type ExerciseRegistry } from '../exercises/registry.ts';
import { INITIAL_WORKOUT_PROGRAMS } from '../workouts/workoutPrograms.ts';
import {
  CoachActionType,
  type CoachAction,
  type CoachContext,
} from './coachTypes.ts';

const VALID_PROGRAM_IDS = new Set(INITIAL_WORKOUT_PROGRAMS.map((p) => p.id));

export function validateCoachActions(
  actions: readonly CoachAction[],
  context: CoachContext,
  registry: ExerciseRegistry = defaultExerciseRegistry,
): CoachAction[] {
  const validProgressionIds = new Set(
    context.recommendation.progressions.map((p) => p.id),
  );

  return actions.filter((action) => {
    if (
      action.type === CoachActionType.OPEN_RECOMMENDED_WORKOUT ||
      action.type === CoachActionType.OPEN_WORKOUT_DETAILS
    ) {
      return Boolean(action.programId && VALID_PROGRAM_IDS.has(action.programId));
    }
    if (action.type === CoachActionType.OPEN_EXERCISE_GUIDANCE) {
      if (!action.exerciseId) return false;
      const def = registry.get(action.exerciseId);
      return Boolean(def && def.isImplemented);
    }
    if (action.type === CoachActionType.REVIEW_PROGRESSION_SUGGESTION) {
      return Boolean(
        action.progressionId && validProgressionIds.has(action.progressionId),
      );
    }
    return true;
  });
}
