/**
 * Public exports for the Generic Exercise Feedback Engine (STEP 6.1.6).
 */

export {
  FeedbackRuleRegistry,
  checkCorrectiveRuleApproval,
} from './feedbackRuleRegistry.ts';
export type {
  CorrectiveApprovalCheck,
  RegisteredFeedbackRule,
} from './feedbackRuleRegistry.ts';

export { FeedbackEngine } from './feedbackEngine.ts';
export type { FeedbackEngineOptions } from './feedbackEngine.ts';

export { createGlobalFeedbackRules } from './globalFeedbackRules.ts';
export { createExerciseFeedbackRules } from './exerciseFeedbackRules.ts';
export { createWorkoutFeedbackRules } from './workoutFeedbackRules.ts';
export { createDefaultFeedbackRegistry } from './defaultFeedbackRegistry.ts';
