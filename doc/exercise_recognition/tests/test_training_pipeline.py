"""
Comprehensive Automated Test Suite for STEP 6.2.2:
Feature Engineering, Temporal Windows, Leakage Prevention, Random Forest,
Lightweight Temporal CNN, UNKNOWN/Abstention & Synthetic Smoke Testing.

Run with the isolated ML virtual environment:
  doc\\exercise_recognition\\.venv\\Scripts\\python.exe -B doc/exercise_recognition/tests/test_training_pipeline.py
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

import joblib
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dataset_loader import load_and_validate_dataset  # noqa: E402
from evaluate_model import ABSTAIN_LABEL, predict_with_abstention  # noqa: E402
from feature_preprocessing import preprocess_dataset_sequence  # noqa: E402
from model_features import (  # noqa: E402
    CNN_FEATURE_DIM,
    TrainOnlyStandardizer,
    extract_cnn_sequence_tensor,
    extract_random_forest_features,
    get_random_forest_feature_names,
)
from synthetic_smoke_data import build_synthetic_smoke_dataset  # noqa: E402
from temporal_windows import generate_temporal_windows  # noqa: E402
from train_random_forest import (  # noqa: E402
    prepare_partitioned_windows,
    train_random_forest_pipeline,
)
from train_temporal_cnn import train_temporal_cnn_pipeline  # noqa: E402
from training_config import (  # noqa: E402
    ORDERED_CLASSES,
    SYNTHETIC_BANNER,
    TrainingPipelineConfig,
    WindowConfig,
)


def test_dataset_loading_and_filtering() -> None:
    synth = build_synthetic_smoke_dataset(4)

    # Default excludes synthetic data
    res_real_only = load_and_validate_dataset(raw_recordings=synth, allow_synthetic=False)
    assert not res_real_only.ok, "Synthetic-only dataset must fail when allow_synthetic=False"
    assert res_real_only.excluded_synthetic_count == len(synth)

    # Empty / missing directory clearly explains training is deferred
    res_missing = load_and_validate_dataset(Path("nonexistent_real_dataset_dir_xyz"))
    assert not res_missing.ok and "deferred" in (res_missing.error or "").lower()

    # Duplicate recordingId rejected
    dup_res = load_and_validate_dataset(
        raw_recordings=[synth[0], synth[0]], allow_synthetic=True
    )
    assert not dup_res.ok and "Duplicate" in (dup_res.error or "")

    # Unsupported schema version rejected
    bad_schema = dict(synth[0])
    bad_schema["schemaVersion"] = "9.9.9"
    bad_res = load_and_validate_dataset(
        raw_recordings=[bad_schema], allow_synthetic=True, exclude_corrupted=False
    )
    assert not bad_res.ok


def test_preprocessing_aspect_ratio_and_negative_z() -> None:
    def make_aspect_seq(w: int, h: int) -> dict:
        lms = [
            {"index": i, "x": 300 / w, "y": 400 / h, "z": -0.15, "visibility": 0.95, "presence": 0.95}
            for i in range(33)
        ]
        lms[11] = {"index": 11, "x": 260 / w, "y": 200 / h, "z": -0.10, "visibility": 0.95, "presence": 0.95}
        lms[12] = {"index": 12, "x": 340 / w, "y": 200 / h, "z": -0.10, "visibility": 0.95, "presence": 0.95}
        lms[23] = {"index": 23, "x": 270 / w, "y": 400 / h, "z": -0.05, "visibility": 0.95, "presence": 0.95}
        lms[24] = {"index": 24, "x": 330 / w, "y": 400 / h, "z": -0.05, "visibility": 0.95, "presence": 0.95}
        lms[15] = {"index": 15, "x": 400 / w, "y": 200 / h, "z": -0.25, "visibility": 0.95, "presence": 0.95}
        return {
            "recordingId": f"aspect_{w}x{h}",
            "coordinateConvention": {"origin": "top_left", "isMirrored": True},
            "frames": [
                {
                    "frameIndex": 0,
                    "timestampMs": 0.0,
                    "frameWidth": w,
                    "frameHeight": h,
                    "trackingStatus": "TRACKING",
                    "landmarks": lms,
                    "jointAngles": [
                        {"key": "L-Elb", "rawAngleDeg": 90.0, "smoothedAngleDeg": 90.0, "isReliable": True}
                    ],
                },
                {
                    "frameIndex": 1,
                    "timestampMs": 100.0,
                    "frameWidth": w,
                    "frameHeight": h,
                    "trackingStatus": "TRACKING",
                    "landmarks": lms,
                    "jointAngles": [
                        {"key": "L-Elb", "rawAngleDeg": 100.0, "smoothedAngleDeg": 100.0, "isReliable": True}
                    ],
                },
            ],
        }

    p = preprocess_dataset_sequence(make_aspect_seq(720, 1280))
    l = preprocess_dataset_sequence(make_aspect_seq(1280, 720))

    assert p["frames"][0]["coordinateSpaceUsed"] == "pixel_aspect_corrected"
    assert abs(p["frames"][0]["normalizedLandmarks"][15]["x"] - 0.5) < 1e-6
    assert abs(l["frames"][0]["normalizedLandmarks"][15]["x"] - 0.5) < 1e-6
    assert abs(p["frames"][0]["normalizedLandmarks"][15]["y"] - (-1.0)) < 1e-6
    assert abs(l["frames"][0]["normalizedLandmarks"][15]["y"] - (-1.0)) < 1e-6
    assert p["frames"][0]["normalizedLandmarks"][15]["z"] < 0, "Negative Z must be preserved"
    assert p["frames"][1]["jointAngularVelocityDegPerSec"][0] == 100.0


def test_temporal_windows_and_gap_splitting() -> None:
    synth = build_synthetic_smoke_dataset(1)
    rec = synth[0]
    # Inject a 1500ms tracking gap in the middle -> must NOT interpolate across it
    rec_gapped = json.loads(json.dumps(rec))
    for f in rec_gapped["frames"]:
        if f["frameIndex"] >= 30:
            f["timestampMs"] += 1500.0
    prep = preprocess_dataset_sequence(rec_gapped)
    wcfg = WindowConfig(
        target_sample_rate_hz=15.0,
        window_duration_sec=1.5,
        window_stride_sec=0.5,
        max_interpolation_gap_ms=200.0,
    )
    windows, stats = generate_temporal_windows(rec_gapped, prep, wcfg)
    assert stats["acceptedWindows"] >= 2
    for w in windows:
        # No window may span across the 1500ms gap (~1933ms .. 3500ms)
        assert not (w.start_ms < 2000.0 and w.end_ms > 3400.0), (
            f"Window [{w.start_ms}, {w.end_ms}] illegally spanned long tracking gap"
        )
        assert len(w.sequence_features) == wcfg.samples_per_window
        assert extract_cnn_sequence_tensor(w).shape == (wcfg.samples_per_window, CNN_FEATURE_DIM)
        assert extract_random_forest_features(w).shape == (len(get_random_forest_feature_names()),)


def test_leakage_prevention_and_train_only_standardizer() -> None:
    synth = build_synthetic_smoke_dataset(6)
    cfg = TrainingPipelineConfig(allow_synthetic_smoke_test=True)
    ok, err, windows_by_split, split_plan = prepare_partitioned_windows(synth, cfg)
    assert ok, f"Expected valid partitioned windows, got {err}"

    p_train = {w.participant_id for w in windows_by_split["train"]}
    p_val = {w.participant_id for w in windows_by_split["val"]}
    p_test = {w.participant_id for w in windows_by_split["test"]}
    assert p_train.isdisjoint(p_val) and p_train.isdisjoint(p_test) and p_val.isdisjoint(p_test)

    # Verify TrainOnlyStandardizer fits strictly on training data (not val outliers)
    x_tr = np.array([[10.0, 20.0], [12.0, 22.0]], dtype=np.float32)
    x_va = np.array([[9999.0, np.nan]], dtype=np.float32)
    std = TrainOnlyStandardizer().fit(x_tr)
    assert abs(float(std.means_[0]) - 11.0) < 1e-5
    va_out = std.transform(x_va)
    assert np.isfinite(va_out).all(), "NaN in val must be imputed with training mean"
    assert abs(float(va_out[0, 1]) - 0.0) < 1e-5, "Imputed training mean standardizes to 0"


def test_unknown_vs_abstention() -> None:
    probs = np.array(
        [
            [0.10, 0.10, 0.05, 0.75],  # High-confidence learned UNKNOWN
            [0.35, 0.30, 0.20, 0.15],  # Low confidence -> ABSTAIN
            [0.92, 0.03, 0.03, 0.02],  # High confidence squat, but low coverage -> ABSTAIN
            [0.90, 0.04, 0.03, 0.03],  # Accepted squat
        ],
        dtype=np.float32,
    )
    coverages = [0.95, 0.95, 0.40, 0.95]
    decisions = predict_with_abstention(
        probs, coverages, confidence_threshold=0.60, min_coverage=0.60
    )
    assert decisions[0]["decision"] == "unknown"
    assert decisions[1]["decision"] == ABSTAIN_LABEL and decisions[1]["reason"] == "below_confidence_threshold"
    assert decisions[2]["decision"] == ABSTAIN_LABEL and decisions[2]["reason"] == "insufficient_reliable_observations"
    assert decisions[3]["decision"] == "squat"


def test_synthetic_smoke_training_rf_and_cnn() -> None:
    synth = build_synthetic_smoke_dataset(6)
    with tempfile.TemporaryDirectory() as tmp_str:
        tmp = Path(tmp_str)

        # 1. Random Forest smoke test
        rf_cfg = TrainingPipelineConfig(allow_synthetic_smoke_test=True)
        rf_cfg.random_forest.n_estimators = 20
        rf_dir = tmp / "rf"
        rf_res = train_random_forest_pipeline(rf_cfg, rf_dir, raw_recordings=synth)
        assert rf_res["ok"], f"RF smoke test failed: {rf_res}"
        assert rf_res["artifactManifest"]["validationStatus"] == SYNTHETIC_BANNER
        assert rf_res["artifactManifest"]["isSyntheticSmokeTest"] is True
        assert rf_res["artifactManifest"]["classLabelOrdering"] == list(ORDERED_CLASSES)
        # Reload saved RF artifact
        loaded_rf = joblib.load(rf_res["modelPath"])
        assert loaded_rf is not None

        # 2. Lightweight 1D Temporal CNN smoke test
        cnn_cfg = TrainingPipelineConfig(allow_synthetic_smoke_test=True)
        cnn_cfg.temporal_cnn.epochs = 3
        cnn_dir = tmp / "cnn"
        cnn_res = train_temporal_cnn_pipeline(cnn_cfg, cnn_dir, raw_recordings=synth)
        assert cnn_res["ok"], f"CNN smoke test failed: {cnn_res}"
        assert cnn_res["artifactManifest"]["validationStatus"] == SYNTHETIC_BANNER
        assert cnn_res["artifactManifest"]["inputShape"] == [30, CNN_FEATURE_DIM]
        assert cnn_res["artifactManifest"]["outputShape"] == [4]
        assert cnn_res["parameterCount"] < 50_000, "CNN must stay lightweight for mobile optimization"

        import tensorflow as tf
        loaded_cnn = tf.keras.models.load_model(cnn_res["modelPath"])
        sample_in = np.zeros((1, 30, CNN_FEATURE_DIM), dtype=np.float32)
        sample_out = loaded_cnn.predict(sample_in, verbose=0)
        assert sample_out.shape == (1, 4)


def test_feature_spec_and_self_contained_bundle_import() -> None:
    # 1. Feature contract audit consistency: feature_spec.json matches model_features.py 1:1
    spec = json.loads((ROOT / "feature_spec.json").read_text(encoding="utf-8"))
    assert spec["randomForestInput"]["featureNames50"] == get_random_forest_feature_names()
    assert spec["temporalCnnInput"]["tensorShape"] == [30, CNN_FEATURE_DIM]
    assert sum(s["count"] for s in spec["temporalCnnInput"]["featureLayout66"]) == CNN_FEATURE_DIM

    # 2. Self-contained JSON export file import & rejection of bad exportFormat
    synth = build_synthetic_smoke_dataset(3)
    with tempfile.TemporaryDirectory() as tmp_str:
        bundle_path = Path(tmp_str) / "bundle.json"
        bundle_payload = {
            "exportFormat": "fitnessVision.dataset.bundle.v1",
            "schemaVersion": "1.0.0",
            "manifest": {
                "schemaVersion": "1.0.0",
                "updatedAtIso": "2026-01-01T00:00:00.000Z",
                "totalRecordings": len(synth),
                "recordings": [],
            },
            "recordings": synth,
        }
        bundle_path.write_text(json.dumps(bundle_payload), encoding="utf-8")
        res = load_and_validate_dataset(bundle_path, allow_synthetic=True)
        assert res.ok and len(res.recordings) == len(synth)

        bad_path = Path(tmp_str) / "bad_bundle.json"
        bad_payload = dict(bundle_payload)
        bad_payload["exportFormat"] = "unsupported.format.v9"
        bad_path.write_text(json.dumps(bad_payload), encoding="utf-8")
        bad_res = load_and_validate_dataset(bad_path, allow_synthetic=True)
        assert not bad_res.ok


def main() -> None:
    test_dataset_loading_and_filtering()
    test_preprocessing_aspect_ratio_and_negative_z()
    test_temporal_windows_and_gap_splitting()
    test_leakage_prevention_and_train_only_standardizer()
    test_unknown_vs_abstention()
    test_synthetic_smoke_training_rf_and_cnn()
    test_feature_spec_and_self_contained_bundle_import()
    print("ALL STEP 6.2.2 ML TRAINING PIPELINE TESTS PASSED!")


if __name__ == "__main__":
    main()
