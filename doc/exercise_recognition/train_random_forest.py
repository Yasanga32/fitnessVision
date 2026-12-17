"""
Reproducible Random Forest Baseline Trainer (STEP 6.2.2, Tasks 7, 8, 12–14).

Enforces:
- Participant-separated splits BEFORE generating overlapping temporal windows.
- Zero participant overlap, zero recording overlap, and class-coverage checks.
- Training-only feature standardization (no leakage from val/test).
- Explicit `--synthetic-smoke-test` flag required for synthetic runs, stamping
  all artifacts with `SYNTHETIC SMOKE TEST — NOT VALIDATED FOR REAL-WORLD USE`.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dataset_loader import load_and_validate_dataset  # noqa: E402
from evaluate_model import evaluate_predictions, sweep_rejection_thresholds  # noqa: E402
from feature_preprocessing import preprocess_dataset_sequence  # noqa: E402
from model_features import (  # noqa: E402
    TrainOnlyStandardizer,
    extract_random_forest_features,
    get_random_forest_feature_names,
)
from split_dataset import plan_subject_separated_splits  # noqa: E402
from synthetic_smoke_data import build_synthetic_smoke_dataset  # noqa: E402
from temporal_windows import TemporalWindow, generate_temporal_windows  # noqa: E402
from training_config import (  # noqa: E402
    ORDERED_CLASSES,
    SYNTHETIC_BANNER,
    TrainingPipelineConfig,
    build_artifact_manifest,
)


def prepare_partitioned_windows(
    recordings: List[Dict[str, Any]],
    config: TrainingPipelineConfig,
) -> Tuple[bool, Optional[str], Dict[str, List[TemporalWindow]], Dict[str, Any]]:
    """
    Assigns complete participants to train/val/test BEFORE generating overlapping
    temporal windows so zero subject or recording leakage can occur.
    """
    split_plan = plan_subject_separated_splits(
        recordings,
        train_ratio=config.split.train_ratio,
        val_ratio=config.split.val_ratio,
        exclude_synthetic=not config.allow_synthetic_smoke_test,
        exclude_corrupted=True,
    )
    if not split_plan["ok"]:
        return False, split_plan["reason"], {}, split_plan

    rec_by_id = {str(r["recordingId"]): r for r in recordings}
    windows_by_split: Dict[str, List[TemporalWindow]] = {"train": [], "val": [], "test": []}

    for split_name in ("train", "val", "test"):
        for rec_id in split_plan["splits"][split_name]:
            rec = rec_by_id[rec_id]
            prep = preprocess_dataset_sequence(
                rec,
                min_visibility=config.min_landmark_visibility,
                max_velocity_gap_sec=config.max_velocity_gap_sec,
            )
            wins, _ = generate_temporal_windows(rec, prep, config.window)
            windows_by_split[split_name].extend(wins)

    # Leakage & coverage validation
    train_pids = {w.participant_id for w in windows_by_split["train"]}
    val_pids = {w.participant_id for w in windows_by_split["val"]}
    test_pids = {w.participant_id for w in windows_by_split["test"]}
    if not (train_pids.isdisjoint(val_pids) and train_pids.isdisjoint(test_pids) and val_pids.isdisjoint(test_pids)):
        return False, "Participant leakage detected across splits.", {}, split_plan

    train_rids = {w.recording_id for w in windows_by_split["train"]}
    val_rids = {w.recording_id for w in windows_by_split["val"]}
    test_rids = {w.recording_id for w in windows_by_split["test"]}
    if not (train_rids.isdisjoint(val_rids) and train_rids.isdisjoint(test_rids) and val_rids.isdisjoint(test_rids)):
        return False, "Recording leakage detected across splits.", {}, split_plan

    train_classes = {w.label for w in windows_by_split["train"]}
    val_classes = {w.label for w in windows_by_split["val"]}
    if len(train_classes) < 2 or len(windows_by_split["val"]) == 0:
        return (
            False,
            f"Insufficient class coverage for training/validation (train classes={sorted(train_classes)}, val windows={len(windows_by_split['val'])}).",
            {},
            split_plan,
        )

    split_plan["windowCounts"] = {k: len(v) for k, v in windows_by_split.items()}
    split_plan["trainClasses"] = sorted(train_classes)
    split_plan["valClasses"] = sorted(val_classes)
    return True, None, windows_by_split, split_plan


def train_random_forest_pipeline(
    config: TrainingPipelineConfig,
    output_dir: Path,
    *,
    raw_recordings: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    load_res = load_and_validate_dataset(
        Path(config.dataset_path) if config.dataset_path else None,
        raw_recordings=raw_recordings,
        allow_synthetic=config.allow_synthetic_smoke_test,
    )
    if not load_res.ok:
        return {"ok": False, "error": load_res.error}

    ok, err, windows_by_split, split_plan = prepare_partitioned_windows(
        load_res.recordings, config
    )
    if not ok:
        return {"ok": False, "error": err, "splitPlan": split_plan}

    class_to_idx = {c: i for i, c in enumerate(ORDERED_CLASSES)}

    def to_xy(wins: List[TemporalWindow]) -> Tuple[np.ndarray, np.ndarray, List[str]]:
        x = np.stack([extract_random_forest_features(w) for w in wins], axis=0)
        y_labels = [w.label for w in wins]
        y = np.asarray([class_to_idx[lbl] for lbl in y_labels], dtype=np.int64)
        return x, y, y_labels

    x_train_raw, y_train, _ = to_xy(windows_by_split["train"])
    x_val_raw, _, y_val_labels = to_xy(windows_by_split["val"])

    # Fit standardizer on TRAINING split ONLY
    standardizer = TrainOnlyStandardizer().fit(x_train_raw)
    x_train = standardizer.transform(x_train_raw)
    x_val = standardizer.transform(x_val_raw)

    hp = config.random_forest
    clf = RandomForestClassifier(
        n_estimators=hp.n_estimators,
        max_depth=hp.max_depth,
        min_samples_leaf=hp.min_samples_leaf,
        class_weight=hp.class_weight,
        random_state=hp.random_seed,
    )
    clf.fit(x_train, y_train)

    # Align predict_proba columns to full ORDERED_CLASSES even if a class was absent
    def aligned_probs(x_mat: np.ndarray) -> Tuple[np.ndarray, float]:
        t0 = time.perf_counter()
        raw_p = clf.predict_proba(x_mat)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        full_p = np.zeros((x_mat.shape[0], len(ORDERED_CLASSES)), dtype=np.float32)
        for col_i, cls_idx in enumerate(clf.classes_):
            full_p[:, int(cls_idx)] = raw_p[:, col_i]
        return full_p, elapsed_ms / max(1, x_mat.shape[0])

    val_probs, pc_latency_ms = aligned_probs(x_val)

    output_dir.mkdir(parents=True, exist_ok=True)
    model_path = output_dir / "random_forest_model.joblib"
    joblib.dump(clf, model_path)
    model_size = model_path.stat().st_size

    val_report = evaluate_predictions(
        y_val_labels,
        val_probs,
        windows_by_split["val"],
        confidence_threshold=config.evaluation.default_confidence_threshold,
        min_coverage=config.evaluation.min_window_coverage_for_prediction,
        model_size_bytes=model_size,
        training_pc_latency_ms_per_window=pc_latency_ms,
        is_synthetic_smoke_test=config.allow_synthetic_smoke_test,
    )
    val_report["thresholdSweep"] = sweep_rejection_thresholds(
        y_val_labels, val_probs, windows_by_split["val"]
    )
    if config.allow_synthetic_smoke_test:
        val_report["banner"] = SYNTHETIC_BANNER

    manifest = build_artifact_manifest(
        model_architecture="random_forest_baseline",
        model_version="0.1.0-synthetic" if config.allow_synthetic_smoke_test else "0.1.0",
        dataset_version=load_res.schema_version,
        input_shape=[int(x_train.shape[1])],
        output_shape=[len(ORDERED_CLASSES)],
        preprocessing_params={
            "featureNames": get_random_forest_feature_names(),
            "standardizer": standardizer.to_dict(),
        },
        config=config,
        is_synthetic_smoke_test=config.allow_synthetic_smoke_test,
        validation_summary=val_report,
    )

    (output_dir / "split_assignments.json").write_text(
        json.dumps(split_plan, indent=2), encoding="utf-8"
    )
    (output_dir / "validation_report.json").write_text(
        json.dumps(val_report, indent=2), encoding="utf-8"
    )
    (output_dir / "artifact_manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )

    return {
        "ok": True,
        "modelPath": str(model_path),
        "modelSizeBytes": model_size,
        "validationReport": val_report,
        "artifactManifest": manifest,
        "splitPlan": split_plan,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Random Forest exercise recognition baseline.")
    parser.add_argument("--dataset-dir", type=str, default="", help="Exported real-world dataset directory.")
    parser.add_argument("--output-dir", type=str, default="artifacts/random_forest", help="Artifact output dir.")
    parser.add_argument("--synthetic-smoke-test", action="store_true", help="Run development-only synthetic smoke test.")
    args = parser.parse_args()

    cfg = TrainingPipelineConfig(
        dataset_path=args.dataset_dir,
        allow_synthetic_smoke_test=bool(args.synthetic_smoke_test),
    )
    raw_recs = build_synthetic_smoke_dataset(6) if args.synthetic_smoke_test else None
    result = train_random_forest_pipeline(cfg, Path(args.output_dir), raw_recordings=raw_recs)
    print(json.dumps({"ok": result["ok"], "error": result.get("error"), "banner": SYNTHETIC_BANNER if args.synthetic_smoke_test else None}, indent=2))
    if not result["ok"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
