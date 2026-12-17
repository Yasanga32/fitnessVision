# Real-World Exercise Recognition Data Collection Protocol (STEP 6.2.3a)

> **Status**: Protocol prepared for future human data collection. No real participant recordings are collected during STEP 6.2.3a.

---

## 1. Eligibility & Informed Consent
- Consenting adults (18+) only.
- Explain prior to recording: pseudonymous pose landmarks and joint angles only; zero raw video, photos, audio, GPS, or device IDs; local storage only; no automatic uploads; how to delete local data.
- Pseudonymous pose motion sequences are **not** completely anonymous; warn participants before any external export.
- Note that deleting a participant's local data removes recordings, manifest entries, and application-managed `exports/` files, but **cannot** delete copies already transferred outside the app.

---

## 2. Research Mode Build Isolation
- Controlled by `mobile/src/dataset/researchModeConfig.ts` (`resolveResearchModeStatus()`):
  - **Development builds (`__DEV__ === true`)**: enabled unless `EXPO_PUBLIC_ENABLE_RESEARCH_MODE="false"`.
  - **Public production builds (`__DEV__ === false`)**: **disabled by default** at both UI and hook layers unless `EXPO_PUBLIC_ENABLE_RESEARCH_MODE="true"` is explicitly configured for an authorized research build.

---

## 3. Target Collection Coverage
- **Labels**: `squat`, `bicep_curl` (both `LEFT` and `RIGHT` arms), `push_up` (both `LEFT` and `RIGHT` observed sides), and `unknown` (standing, sitting, walking, ordinary arm movement, transitions, unsupported exercises).
- **Diversity**: Multiple adult participants across separate sessions, camera views (`SIDE`, `THREE_QUARTER`, `FRONT`), front/back cameras, varied speeds/ranges, clothing/backgrounds, and naturally occurring tracking interruptions.
- **Technical Split Minimum vs Model Adequacy**: The 3-participant minimum in `split_dataset.py` is strictly a technical requirement to form non-overlapping `train`/`val`/`test` partitions — it is **not** evidence of sufficient training data for production accuracy.

---

## 4. Export & Python Ingestion Workflow
1. In Research Mode, tap **Export All**, **Exp `<participantId>`**, or **Exp** on a single recording and confirm the sensitive-data warning.
2. The app writes a self-contained JSON file (`fitnessVision.dataset.bundle.v1`) under `documentDirectory/fitnessVision_dataset/exports/` and opens the native share sheet (`expo-sharing@13.0.1`).
3. Transfer the JSON file to the research workstation and validate/train with:
   ```powershell
   doc\exercise_recognition\.venv\Scripts\python.exe doc\exercise_recognition\train_random_forest.py --dataset-dir <exported_bundle.json>
   doc\exercise_recognition\.venv\Scripts\python.exe doc\exercise_recognition\train_temporal_cnn.py --dataset-dir <exported_bundle.json>
   ```
