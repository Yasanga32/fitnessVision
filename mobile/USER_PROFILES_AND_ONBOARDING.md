# Personalized Onboarding & Local User Profiles (STEP 7.2)

## Local Profile Architecture (`src/types/profile.ts` & `src/profile/userProfileRepository.ts`)

- Versioned `UserProfile` (`schemaVersion: 1`, `localProfileId`, `accountId: null`, optional `displayName`, `preferences`, `onboardingStatus`, `onboardingStepIndex`, `createdAtMs`, `updatedAtMs`).
- Persisted locally via `AsyncStorage` under its own isolated key `fitnessVision.userProfile.v1` — completely separate from workout history (`fitnessVision.workoutHistory.v1`) and research datasets.
- Implements `IUserProfileRepository` for future STEP 7.3 cloud synchronization without requiring login or collecting sensitive health/medical data today.
- Corrupted stored records safely recover to defaults without crashing or touching workout history.

## 6-Screen First-Launch Onboarding (`src/screens/OnboardingScreen.tsx`)

1. **Welcome to fitnessVision** — Brand intro, on-device camera tracking explanation, 2D tracking limitations, optional display name, Continue & Skip.
2. **Fitness Goal** — General Fitness, Build Muscle, Improve Strength, Improve Endurance.
3. **Experience Level** — Beginner, Intermediate, Advanced.
4. **Available Equipment** — No Equipment, Dumbbells, Dumbbells & Resistance Bands (explicitly notes resistance-band-specific AI tracking is not currently supported).
5. **Preferred Workout Duration** — 10, 15, 20, or 30 minutes.
6. **Profile Summary** — Selected preferences with quick Edit links, local privacy note, and Finish & Go to Home.

## Lifecycle & Privacy Protections

- Camera permission is **never** requested during onboarding, and `<Camera>` remains unmounted/inactive.
- If a recoverable unfinished workout exists on launch, onboarding is deferred so recovery data is never overwritten or blocked.
- Interrupted onboarding saves per-step progress and resumes cleanly on next launch; completed or skipped onboarding does not reappear unless manually restarted from `ProfileScreen`.
