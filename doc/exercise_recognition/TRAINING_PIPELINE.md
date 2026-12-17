# Exercise Recognition Feature Engineering & ML Training Pipeline (STEP 6.2.2)

This document describes the reproducible offline Python training, evaluation, and Python/TypeScript feature-parity pipeline under `doc/exercise_recognition/`. **No trained classifier is deployed into the mobile runtime in this milestone.**

---

## 1. Isolated Python Environment Setup
- **Isolated Virtual Environment**: `doc/exercise_recognition/.venv` (gitignored; separate from any webcam prototype environment and zero ML dependencies added to `mobile/package.json`).
- **Requirements**: `doc/exercise_recognition/requirements-ml.txt` (`numpy`, `scikit-learn`, `tensorflow`).
- **Setup Commands**:
  ```powershell
  python -m venv doc/exercise_recognition/.venv
  doc\exercise_recognition\.venv\Scripts\pip.exe install -r doc/exercise_recognition/requirements-ml.txt
  ```

---

## 2. Feature Specification & Cross-Platform Parity
Defined in `doc/exercise_recognition/feature_spec.json` (`v1.0.0`) and implemented identically in `doc/exercise_recognition/feature_preprocessing.py` and `mobile/src/dataset/featurePreprocessing.ts`:
1. **Aspect-Ratio Projection**: $(x_{\text{px}}, y_{\text{px}}, z_{\text{px}}) = (x \cdot W,\; y \cdot H,\; z \cdot W)$ when frame dimensions $(W, H)$ are valid. Negative relative depth $z$ is preserved and is **not** metric meters.
2. **Body-Relative Centering**: Hip midpoint `(23, 24)` anchor with shoulder midpoint `(11, 12)` fallback.
3. **Isotropic Scaling**: Single scalar $S$ (`torso_length`, fallback `shoulder_width`) applied equally to X, Y, and Z.
4. **Explicit Missing-Value Masks**: Binary `0/1` masks for 33 landmarks and 6 ordered joint angles (`L-Elb`, `R-Elb`, `L-Hip`, `R-Hip`, `L-Knee`, `R-Knee`), plus timestamp-based angular velocities.
5. **Zero Leakage**: Never includes `participantId`, `recordingId`, `sessionId`, `label`, or `diagnosticTrackerStage`.

---

## 3. Temporal Windowing & Participant-Separated Splits
- **Provisional Window Configuration** (`temporal_windows.py`): `15 Hz`, `2.0s` (`30` samples), `0.5s` stride, `max_interpolation_gap_ms = 200ms`, `min_reliable_frame_ratio = 0.60`, causal framing. Disconnected segments separated by long tracking gaps are never joined.
- **Leakage Prevention** (`train_random_forest.py::prepare_partitioned_windows` + `split_dataset.py`): Complete participants are assigned to `train` (70%), `val` (15%), and `test` (15%) **before** generating overlapping windows. `TrainOnlyStandardizer` fits imputation/z-score parameters on `train` only.

---

## 4. Candidate Models
1. **Random Forest Baseline** (`train_random_forest.py`): 50-dim per-window summary features (joint angle stats, angular velocity stats, projected torso orientation, landmark motion stats, reliability ratios). Saved via `joblib` + `artifact_manifest.json`.
2. **Lightweight 1D Temporal CNN** (`train_temporal_cnn.py`): `Input(30, 66) -> Conv1D(24, 5, relu) -> MaxPool1D(2) -> Conv1D(32, 3, relu) -> GlobalAveragePooling1D -> Dropout(0.2) -> Dense(24, relu) -> Dense(4, softmax)` with `EarlyStopping` and balanced class weights. Saved as `.keras` + `artifact_manifest.json`.

---

## 5. UNKNOWN vs Abstention & Evaluation Metrics
`evaluate_model.py` distinguishes learned `unknown` predictions from explicit `ABSTAIN` (when confidence `< threshold` or window coverage `< min_coverage`), and reports accuracy, balanced accuracy, per-class precision/recall/F1, macro F1, confusion matrix, unknown false acceptance rate, supported-exercise false rejection rate, participant-level accuracy, camera-view accuracy, saved model size, and training-computer latency (clearly flagged as non-mobile).

---

## 6. CLI Entry Points
```powershell
# Development-only synthetic smoke tests (artifacts stamped SYNTHETIC SMOKE TEST — NOT VALIDATED FOR REAL-WORLD USE)
doc\exercise_recognition\.venv\Scripts\python.exe doc\exercise_recognition\train_random_forest.py --synthetic-smoke-test --output-dir doc\exercise_recognition\artifacts\rf_smoke
doc\exercise_recognition\.venv\Scripts\python.exe doc\exercise_recognition\train_temporal_cnn.py --synthetic-smoke-test --epochs 4 --output-dir doc\exercise_recognition\artifacts\cnn_smoke

# Future real-world training (accepts either an exported directory OR a self-contained .json export file)
doc\exercise_recognition\.venv\Scripts\python.exe doc\exercise_recognition\train_random_forest.py --dataset-dir <path_to_exported_dir_or_json> --output-dir doc\exercise_recognition\artifacts\rf_real
doc\exercise_recognition\.venv\Scripts\python.exe doc\exercise_recognition\train_temporal_cnn.py --dataset-dir <path_to_exported_dir_or_json> --output-dir doc\exercise_recognition\artifacts\cnn_real
```

---

## 7. Feature Contract Audit & Remaining Mobile Inference Parity (STEP 6.2.3a)
- `feature_spec.json` documents all **50 Random Forest features** and all **66 Temporal CNN per-timestep features** (`[30, 66]`).
- **Important**: The existing 618 Python/TypeScript parity checks cover per-frame preprocessing (`feature_preprocessing.py` vs `featurePreprocessing.ts`) only — they do **not** yet establish full end-to-end model input parity.
- **Remaining operations required before mobile inference deployment**:
  1. Causal 15 Hz timestamp-aware window resampling & `<= 200ms` gap interpolation in TypeScript.
  2. 66-dim CNN sequence tensor assembly & 50-dim RF summary extraction in TypeScript.
  3. Applying `TrainOnlyStandardizer` parameters from `artifact_manifest.json` in TypeScript.
  4. `UNKNOWN` vs `ABSTAIN` confidence/coverage gating & temporal prediction smoothing in TypeScript.
  5. End-to-end window-level Python/TypeScript tensor parity tests.
