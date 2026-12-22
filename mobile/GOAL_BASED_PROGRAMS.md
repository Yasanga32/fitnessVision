# Goal-Based Training Programs & Content Organization (STEP 7.10.1)

## Overview
STEP 7.10.1 adds structured **14-day and 28-day goal-based training programs**, an **interactive 7-day weekly training calendar** on Home, a **Daily Workout Preview** modal, and **multi-attribute exercise organization** — while preserving the existing AI tracking engine, dark-charcoal/lime visual identity, and account isolation.

## 1. Eight Goal-Based Program Categories (`src/programs/goalBasedPrograms.ts`)
1. **Weight Management Support** — *28-Day Consistent Movement Support* (provisional movement consistency plan; no weight-loss promises, spot-reduction claims, or calorie-burn estimates).
2. **Build Muscle** — *28-Day Home Muscle Builder*.
3. **Beginner Fitness Foundation** — *14-Day Beginner Fitness Foundation*.
4. **Core Strength** — *14-Day Core Strength & Stability*.
5. **Legs & Glutes** — *28-Day Legs & Glutes Focus*.
6. **Upper Body Strength** — *14-Day Upper Body Strength*.
7. **Cardio & Endurance** — *14-Day Cardio & Endurance Builder*.
8. **Dumbbell Strength** — *28-Day Dumbbell Strength Plan*.

Every program uses **only** the 10 implemented camera-tracked exercises, includes explicit planned rest days, marks prescriptions as **provisional** pending qualified review, and uses clearly labeled media placeholders.

## 2. Interactive Weekly Calendar, Enrollment & Rescheduling
- **Home (`WeeklyTrainingCalendarCard.tsx`)**: Displays Monday–Sunday with completion dots, planned rest days, recovery-restricted day warnings (`REST_RECOMMENDED` when fatigue/pain is reported), workout preview launch, and +1 day rescheduling.
- **Daily Workout Preview (`DailyWorkoutPreviewModal.tsx`)**: Shows ordered exercise blocks, sets, reps or hold duration, required equipment, recommended camera views (`SIDE`/`FRONT`), placeholder media notice, and one-tap **Start Camera-Tracked Workout**.
- **Account-Scoped Persistence (`ProgramRepository`)**: Stores active and past enrollments under `fitnessVision.trainingPrograms.v1.guest` or `.account.<id>` with schema validation and corruption recovery.

## 3. Exercise Catalog Organization
`src/exercises/exerciseLibraryCatalog.ts` and `ExerciseLibraryModal.tsx` now organize all 10 implemented exercises by:
- **Muscle Group** (`LEGS_GLUTES`, `UPPER_BODY`, `CORE`, `FULL_BODY`)
- **Equipment** (`BODYWEIGHT`, `DUMBBELLS`)
- **Experience Level** (`BEGINNER`, `INTERMEDIATE`)
- **Training Goal** (all 8 `ProgramGoalCategory` values)
