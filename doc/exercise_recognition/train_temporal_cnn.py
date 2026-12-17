"""
Lightweight 1D Temporal CNN Trainer (STEP 6.2.2, Tasks 9, 12–14).

Architecture (mobile-optimization friendly):
  Input(samples=30, features=66)
    -> Conv1D(24, kernel=5, padding='same', activation='relu')
    -> MaxPooling1D(pool_size=2)
    -> Conv1D(32, kernel=3, padding='same', activation='relu')
    -> GlobalAveragePooling1D()
    -> Dropout(0.2)
    -> Dense(24, activation='relu')
    -> Dense(4, activation='softmax')

Enforces participant-separated splits, training-only standardization, early
stopping on validation data, and explicit synthetic smoke-test marking.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dataset_loader import load_and_validate_dataset  # noqa: E402
from evaluate_model import evaluate_predictions, sweep_rejection_thresholds  # noqa: E402
from model_features import (  # noqa: E402
    CNN_FEATURE_DIM,
    TrainOnlyStandardizer,
    extract_cnn_sequence_tensor,
)
from synthetic_smoke_data import build_synthetic_smoke_dataset  # noqa: E402
from temporal_windows import TemporalWindow  # noqa: E402
from train_random_forest import prepare_partitioned_windows  # noqa: E402
from training_config import (  # noqa: E402
    ORDERED_CLASSES,
    SYNTHETIC_BANNER,
    TrainingPipelineConfig,
    build_artifact_manifest,
)


def build_lightweight_temporal_cnn(
    input_shape: Tuple[int, int],
    num_classes: int,
    config: TrainingPipelineConfig,
):
    import tensorflow as tf  # Lazy import so non-TF modules remain lightweight

    hp = config.temporal_cnn
    tf.keras.utils.set_random_seed(hp.random_seed)

    inputs = tf.keras.Input(shape=input_shape, name="pose_sequence")
    x = tf.keras.layers.Conv1D(
        hp.conv1_filters, hp.kernel_size, padding="same", activation="relu"
    )(inputs)
    x = tf.keras.layers.MaxPooling1D(pool_size=2)(x)
    x = tf.keras.layers.Conv1D(
        hp.conv2_filters, 3, padding="same", activation="relu"
    )(x)
    x = tf.keras.layers.GlobalAveragePooling1D()(x)
    x = tf.keras.layers.Dropout(hp.dropout_rate)(x)
    x = tf.keras.layers.Dense(hp.dense_units, activation="relu")(x)
    outputs = tf.keras.layers.Dense(num_classes, activation="softmax", name="exercise_probs")(x)

    model = tf.keras.Model(inputs=inputs, outputs=outputs, name="lightweight_temporal_cnn_1d")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=hp.learning_rate),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"],
    )
    return model


def _compute_balanced_class_weights(y: np.ndarray, num_classes: int) -> Dict[int, float]:
    total = len(y)
    weights: Dict[int, float] = {}
    present = 0
    counts = np.bincount(y, minlength=num_classes)
    for c in counts:
        if c > 0:
            present += 1
    for i in range(num_classes):
        if counts[i] > 0 and present > 0:
            weights[i] = float(total / (present * counts[i]))
        else:
            weights[i] = 1.0
    return weights


def train_temporal_cnn_pipeline(
    config: TrainingPipelineConfig,
    output_dir: Path,
    *,
    raw_recordings: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    import tensorflow as tf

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
        x = np.stack([extract_cnn_sequence_tensor(w) for w in wins], axis=0)
        y_labels = [w.label for w in wins]
        y = np.asarray([class_to_idx[lbl] for lbl in y_labels], dtype=np.int64)
        return x, y, y_labels

    x_train_raw, y_train, _ = to_xy(windows_by_split["train"])
    x_val_raw, y_val, y_val_labels = to_xy(windows_by_split["val"])

    # Fit standardizer strictly on TRAINING split
    standardizer = TrainOnlyStandardizer().fit(x_train_raw)
    x_train = standardizer.transform(x_train_raw)
    x_val = standardizer.transform(x_val_raw)

    input_shape = (int(x_train.shape[1]), int(x_train.shape[2]))
    assert input_shape[1] == CNN_FEATURE_DIM

    model = build_lightweight_temporal_cnn(input_shape, len(ORDERED_CLASSES), config)
    hp = config.temporal_cnn
    callbacks = [
        tf.keras.callbacks.EarlyStopping(
            monitor="val_loss",
            patience=hp.early_stopping_patience,
            restore_best_weights=True,
        )
    ]

    history = model.fit(
        x_train,
        y_train,
        validation_data=(x_val, y_val),
        epochs=hp.epochs,
        batch_size=hp.batch_size,
        class_weight=_compute_balanced_class_weights(y_train, len(ORDERED_CLASSES)),
        callbacks=callbacks,
        verbose=0,
    )

    t0 = time.perf_counter()
    val_probs = model.predict(x_val, verbose=0)
    pc_latency_ms = ((time.perf_counter() - t0) * 1000.0) / max(1, x_val.shape[0])

    output_dir.mkdir(parents=True, exist_ok=True)
    model_path = output_dir / "temporal_cnn_model.keras"
    model.save(model_path)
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
        model_architecture="lightweight_temporal_cnn_1d",
        model_version="0.1.0-synthetic" if config.allow_synthetic_smoke_test else "0.1.0",
        dataset_version=load_res.schema_version,
        input_shape=list(input_shape),
        output_shape=[len(ORDERED_CLASSES)],
        preprocessing_params={"standardizer": standardizer.to_dict()},
        config=config,
        is_synthetic_smoke_test=config.allow_synthetic_smoke_test,
        validation_summary=val_report,
    )

    history_dict = {k: [float(v) for v in vals] for k, vals in history.history.items()}
    (output_dir / "training_history.json").write_text(
        json.dumps(history_dict, indent=2), encoding="utf-8"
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
        "parameterCount": int(model.count_params()),
        "validationReport": val_report,
        "artifactManifest": manifest,
        "splitPlan": split_plan,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train lightweight 1D Temporal CNN classifier.")
    parser.add_argument("--dataset-dir", type=str, default="", help="Exported real-world dataset directory.")
    parser.add_argument("--output-dir", type=str, default="artifacts/temporal_cnn", help="Artifact output dir.")
    parser.add_argument("--synthetic-smoke-test", action="store_true", help="Run development-only synthetic smoke test.")
    parser.add_argument("--epochs", type=int, default=8, help="Number of training epochs.")
    args = parser.parse_args()

    cfg = TrainingPipelineConfig(
        dataset_path=args.dataset_dir,
        allow_synthetic_smoke_test=bool(args.synthetic_smoke_test),
    )
    cfg.temporal_cnn.epochs = args.epochs
    raw_recs = build_synthetic_smoke_dataset(6) if args.synthetic_smoke_test else None
    result = train_temporal_cnn_pipeline(cfg, Path(args.output_dir), raw_recordings=raw_recs)
    print(json.dumps({"ok": result["ok"], "error": result.get("error"), "banner": SYNTHETIC_BANNER if args.synthetic_smoke_test else None}, indent=2))
    if not result["ok"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
