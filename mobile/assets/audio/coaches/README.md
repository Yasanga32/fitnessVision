# Pre-Generated Coach Audio Assets

Place studio-generated, appropriately licensed `.mp3` or `.m4a` voice clips in the structure below:

```text
assets/audio/coaches/
├── alex/
│   ├── previews/
│   │   ├── preview_motivational.mp3
│   │   ├── preview_friendly.mp3
│   │   ├── preview_focused.mp3
│   │   └── preview_balanced.mp3
│   ├── rep_counts/        (rep_01.mp3 .. rep_20.mp3)
│   ├── form_corrections/  (elbows_steady.mp3, control_movement.mp3, ...)
│   ├── motivation/        (halfway.mp3, final_reps.mp3, great_pace.mp3)
│   └── workout_events/    (workout_intro.mp3, set_complete.mp3, rest_10s.mp3, ...)
└── maya/
    ├── previews/
    ├── rep_counts/
    ├── form_corrections/
    ├── motivation/
    └── workout_events/
```

Once generated, register each clip in `mobile/src/coach/coachAudioManifest.ts` using `defaultCoachAudioManifest.registerBundledAudioSource(coachId, assetKey, require('../../assets/audio/coaches/...'))`.

Until real audio files are registered, `CoachAudioManifestResolver` explicitly returns `sourceKind: 'development_tts_fallback'` (`isFallbackVoice: true`) and never references nonexistent files.
