# Commercial Mobile Application UI & Navigation (STEP 7.1)

## Design System (`src/theme/designSystem.ts`)

- **Theme**: Original dark-charcoal palette (`#0D0F12` primary, `#161A1F` elevated, `#1C2128` cards) with an energetic lime-green accent (`#C4FF2E`) and high-contrast dark text on lime (`#0C1204`).
- **Accessibility**: Minimum `44pt` touch targets (`TouchTarget.minHeight`), explicit accessibility labels/states, and safe-area layout handling.

## Five-Destination Navigation (`src/navigation/appNavigation.ts`)

Zero-dependency, deterministic tab navigation with Android `BackHandler` integration:
1. **Home** (`HomeScreen`) — `fitnessVision` branding, unfinished workout recovery, Quick-Start AI Trainer, Today's Suggested Workout (deterministic local catalog), weekly activity overview, featured programs, and recent activity.
2. **Workouts** (`WorkoutsScreen`) — 6 guided workout templates with equipment/difficulty filters, expandable exercise lists, custom workout builder, and 10-exercise library access.
3. **AI Trainer** (`App.tsx`) — Fullscreen camera preview with toggleable skeleton/angle overlays, pre-exercise readiness setup, live exercise dashboard, visible Manual Complete & Skip Exercise controls, and `__DEV__`-only engineering HUD.
4. **Progress** (`ProgressScreen`) — Real persisted workout totals, training time, AI-tracked vs. manual reps/hold, streaks, and workout history.
5. **Profile** (`ProfileScreen`) — Voice coaching settings, skeleton/angle overlay toggles, local history access, and on-device privacy disclosure (no fake sign-in or subscriptions).

## Camera & Lifecycle Protections

- Camera permission is requested **only** when entering `AI_TRAINER`.
- `<Camera>` mounts and activates **only** when `activeTab === 'AI_TRAINER' && isAppForeground && hasCameraPermission`; browsing all other screens keeps the camera completely inactive.
- Active workout sets block accidental tab switches and Android back-button exits.

## Remaining Demonstration Asset Production

All 10 entries in `src/exercises/exerciseLibraryCatalog.ts` use `ExerciseDemonstrationAsset` with `sourceType: 'PLACEHOLDER'`. Original or properly licensed short looping demonstrations (MP4/Lottie/SVG) are required before public app-store release.
