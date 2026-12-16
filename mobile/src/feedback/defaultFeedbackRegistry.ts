/**
 * Factory creating a FeedbackRuleRegistry pre-populated with all operational
 * global, exercise-specific, workout-event, and disabled experimental example
 * rules (STEP 6.1.6).
 */

import { createExerciseFeedbackRules } from './exerciseFeedbackRules.ts';
import { FeedbackRuleRegistry } from './feedbackRuleRegistry.ts';
import { createGlobalFeedbackRules } from './globalFeedbackRules.ts';
import { createWorkoutFeedbackRules } from './workoutFeedbackRules.ts';

export function createDefaultFeedbackRegistry(): FeedbackRuleRegistry {
  const registry = new FeedbackRuleRegistry();

  for (const rule of createGlobalFeedbackRules()) {
    registry.register(rule);
  }
  for (const rule of createExerciseFeedbackRules()) {
    registry.register(rule);
  }
  for (const rule of createWorkoutFeedbackRules()) {
    registry.register(rule);
  }

  return registry;
}
