"""
Versioned Reproducible Training Configuration & Artifact Manifest Schema
(STEP 6.2.2, Tasks 12 & 13).
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

TRAINING_CONFIG_VERSION = "1.0.0"
FEATURE_SCHEMA_VERSION = "1.0.0"
ARTIFACT_MANIFEST_VERSION = "1.0.0"

ORDERED_CLASSES: Tuple[str, ...] = ("squat", "bicep_curl", "push_up", "unknown")
SYNTHETIC_BANNER = "SYNTHETIC SMOKE TEST — NOT VALIDATED FOR REAL-WORLD USE"


@dataclass
class WindowConfig:
    target_sample_rate_hz: float = 15.0
    window_duration_sec: float = 2.0
    window_stride_sec: float = 0.5
    max_interpolation_gap_ms: float = 200.0
    min_reliable_frame_ratio: float = 0.6
    causal: bool = True

    @property
    def samples_per_window(self) -> int:
        return int(round(self.target_sample_rate_hz * self.window_duration_sec))


@dataclass
class SplitConfig:
    train_ratio: float = 0.70
    val_ratio: float = 0.15
    test_ratio: float = 0.15
    min_participants: int = 3


@dataclass
class RandomForestHyperparams:
    n_estimators: int = 100
    max_depth: Optional[int] = 12
    min_samples_leaf: int = 2
    class_weight: Optional[str] = "balanced"
    random_seed: int = 42


@dataclass
class TemporalCnnHyperparams:
    conv1_filters: int = 24
    conv2_filters: int = 32
    kernel_size: int = 5
    dense_units: int = 24
    dropout_rate: float = 0.2
    learning_rate: float = 1e-3
    batch_size: int = 16
    epochs: int = 25
    early_stopping_patience: int = 5
    random_seed: int = 42


@dataclass
class EvaluationConfig:
    default_confidence_threshold: float = 0.60
    min_window_coverage_for_prediction: float = 0.60


@dataclass
class TrainingPipelineConfig:
    config_version: str = TRAINING_CONFIG_VERSION
    feature_schema_version: str = FEATURE_SCHEMA_VERSION
    dataset_path: str = ""
    supported_labels: Tuple[str, ...] = ORDERED_CLASSES
    min_landmark_visibility: float = 0.5
    max_velocity_gap_sec: float = 0.5
    allow_synthetic_smoke_test: bool = False
    random_seed: int = 42
    window: WindowConfig = field(default_factory=WindowConfig)
    split: SplitConfig = field(default_factory=SplitConfig)
    random_forest: RandomForestHyperparams = field(default_factory=RandomForestHyperparams)
    temporal_cnn: TemporalCnnHyperparams = field(default_factory=TemporalCnnHyperparams)
    evaluation: EvaluationConfig = field(default_factory=EvaluationConfig)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    def save_json(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.to_dict(), indent=2), encoding="utf-8")


def build_artifact_manifest(
    *,
    model_architecture: str,
    model_version: str,
    dataset_version: str,
    input_shape: List[int],
    output_shape: List[int],
    preprocessing_params: Dict[str, Any],
    config: TrainingPipelineConfig,
    is_synthetic_smoke_test: bool,
    validation_summary: Optional[Dict[str, Any]] = None,
    limitations: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Build versioned model artifact metadata (Task 13)."""
    status = (
        SYNTHETIC_BANNER
        if is_synthetic_smoke_test
        else "EXPERIMENTAL_OFFLINE_EVALUATION_ONLY"
    )
    default_limitations = [
        "Trained offline in Python; NOT deployed into the mobile runtime yet.",
        "Training-computer inference latency does not represent mobile device latency.",
        "Confidence thresholds are not calibrated for production until validated on held-out real participants.",
    ]
    if is_synthetic_smoke_test:
        default_limitations.insert(0, SYNTHETIC_BANNER)

    return {
        "artifactManifestVersion": ARTIFACT_MANIFEST_VERSION,
        "modelArchitecture": model_architecture,
        "modelVersion": model_version,
        "datasetVersion": dataset_version,
        "featureSchemaVersion": config.feature_schema_version,
        "classLabelOrdering": list(config.supported_labels),
        "inputShape": input_shape,
        "outputShape": output_shape,
        "preprocessingParameters": preprocessing_params,
        "samplingConfiguration": asdict(config.window),
        "validationStatus": status,
        "isSyntheticSmokeTest": is_synthetic_smoke_test,
        "trainedAtIso": datetime.now(timezone.utc).isoformat(),
        "trainingConfig": config.to_dict(),
        "validationSummary": validation_summary or {},
        "evaluationLimitations": limitations if limitations is not None else default_limitations,
    }
