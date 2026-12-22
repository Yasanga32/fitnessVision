# Professional Vector Icon System & Guided Workout Experience (STEP 7.10.2–7.10.3)

## 1. Centralized Vector Icon System
- **Registry** (`src/icons/iconRegistry.ts`): Pure TypeScript registry of 37 consistent 24×24 stroke-based Lucide-style vector icons (`strokeWidth = 2`, standardized sizes `xs=14, sm=16, md=20, lg=24, xl=28`, default accessibility labels).
- **Renderer** (`src/components/ui/FitnessVisionIcon.tsx`): Memoized `react-native-svg` vector renderer requiring zero additional native dependencies.
- **UI Emoji Replacements**: Replaced UI emojis with `FitnessVisionIcon` across `BottomTabBar`, `ExerciseSelector`, AI Trainer controls (`App.tsx`), `FVAchievementBadge`, `MilestoneCelebrationBanner`, `ProgramDetailModal`, `DailyWorkoutPreviewModal`, and `ExerciseDetailModal`.

## 2. Program Details & 14/28-Day Multi-Week Training Journey
- **Engine** (`buildProgramJourneyWeeks` in `src/programs/programEngine.ts`): Groups 14-day (2 weeks) and 28-day (4 weeks) programs into weekly sections with explicit day statuses (`COMPLETED`, `CURRENT`, `UPCOMING`, `REST`, `MISSED`, `RESCHEDULED`).
- **Screen** (`src/components/ProgramDetailModal.tsx`): Displays cover artwork placeholder, goal objective, difficulty, equipment, duration, completion progress bar, interactive weekly tabs, day-level preview/reschedule controls, and Enroll / Continue actions.

## 3. Daily Workout Preview & Exercise Detail Screens
- **`DailyWorkoutPreviewModal.tsx`**: Shows selected day, workout name, exercise count, estimated duration, equipment, compact exercise demonstration thumbnails (`ExerciseDemonstrationView`), sets/reps or hold duration, AI tracking camera views, zero unsupported calorie estimates, and one-tap Start Workout.
- **`ExerciseDetailModal.tsx`**: Reusable detail screen for all 10 implemented exercises with demonstration media/offline fallback, supported variation, muscle groups, equipment, tracking mode, provisional instructions, camera positioning guidance, and Start AI Tracking action.
