"""
Real-World Torso Inclination Validation & Annotation Tool.

Python reference implementation for recording and evaluating torso inclination
validation sessions against ground-truth reference measurements.
"""

from dataclasses import dataclass
import math
from typing import Dict, List, Optional


@dataclass
class TorsoObservation:
    frame_id: str
    timestamp_sec: float
    stage: str
    measured_raw_angle: Optional[float]
    measured_smoothed_angle: Optional[float]
    reference_angle: Optional[float]
    inferred_view: str
    actual_view: str
    is_reliable: bool
    reasons: List[str]
    camera_position: str = "front"
    ratio: Optional[float] = None
    notes: Optional[str] = None


@dataclass
class StageStabilityMetric:
    sample_count: int
    mean_angle_deg: float
    std_dev_deg: float
    mean_frame_jitter_deg: float


@dataclass
class TorsoValidationSummary:
    total_observations: int
    compared_observations_count: int
    mae_deg: Optional[float]
    rmse_deg: Optional[float]
    max_error_deg: Optional[float]
    view_accuracy_percent: float
    front_rejection_rate_percent: float
    stage_metrics: Dict[str, StageStabilityMetric]


def compute_validation_summary(
    observations: List[TorsoObservation],
) -> TorsoValidationSummary:
    if not observations:
        return TorsoValidationSummary(
            total_observations=0,
            compared_observations_count=0,
            mae_deg=None,
            rmse_deg=None,
            max_error_deg=None,
            view_accuracy_percent=0.0,
            front_rejection_rate_percent=0.0,
            stage_metrics={},
        )

    total_absolute_error = 0.0
    total_squared_error = 0.0
    max_error = 0.0
    compared_count = 0

    correct_view_count = 0
    total_front_count = 0
    correct_front_rejection_count = 0

    stage_groups: Dict[str, List[float]] = {}

    for obs in observations:
        if obs.inferred_view == obs.actual_view:
            correct_view_count += 1

        if obs.actual_view == "FRONT":
            total_front_count += 1
            if not obs.is_reliable:
                correct_front_rejection_count += 1

        measured = (
            obs.measured_smoothed_angle
            if obs.measured_smoothed_angle is not None
            else obs.measured_raw_angle
        )
        if obs.is_reliable and measured is not None and obs.reference_angle is not None:
            err = abs(measured - obs.reference_angle)
            total_absolute_error += err
            total_squared_error += err * err
            if err > max_error:
                max_error = err
            compared_count += 1

        if obs.is_reliable and measured is not None:
            if obs.stage not in stage_groups:
                stage_groups[obs.stage] = []
            stage_groups[obs.stage].append(measured)

    mae = (total_absolute_error / compared_count) if compared_count > 0 else None
    rmse = math.sqrt(total_squared_error / compared_count) if compared_count > 0 else None
    max_err = max_error if compared_count > 0 else None
    view_accuracy = (correct_view_count / len(observations)) * 100.0
    front_rejection_rate = (
        (correct_front_rejection_count / total_front_count) * 100.0
        if total_front_count > 0
        else 100.0
    )

    stage_metrics: Dict[str, StageStabilityMetric] = {}
    for st, angles in stage_groups.items():
        if angles:
            count = len(angles)
            mean = sum(angles) / count
            variance = sum((x - mean) ** 2 for x in angles) / count
            std_dev = math.sqrt(variance)

            jitter_sum = 0.0
            for i in range(1, count):
                jitter_sum += abs(angles[i] - angles[i - 1])
            mean_jitter = jitter_sum / (count - 1) if count > 1 else 0.0

            stage_metrics[st] = StageStabilityMetric(
                sample_count=count,
                mean_angle_deg=round(mean, 2),
                std_dev_deg=round(std_dev, 2),
                mean_frame_jitter_deg=round(mean_jitter, 2),
            )

    return TorsoValidationSummary(
        total_observations=len(observations),
        compared_observations_count=compared_count,
        mae_deg=round(mae, 3) if mae is not None else None,
        rmse_deg=round(rmse, 3) if rmse is not None else None,
        max_error_deg=round(max_err, 3) if max_err is not None else None,
        view_accuracy_percent=round(view_accuracy, 1),
        front_rejection_rate_percent=round(front_rejection_rate, 1),
        stage_metrics=stage_metrics,
    )


def export_observations_as_csv(observations: List[TorsoObservation]) -> str:
    headers = [
        "frame_id",
        "timestamp_sec",
        "camera_position",
        "stage",
        "measured_raw_angle",
        "measured_smoothed_angle",
        "reference_angle",
        "inferred_view",
        "actual_view",
        "is_reliable",
        "ratio",
        "reasons",
        "notes",
    ]

    def escape(v):
        if v is None:
            return ""
        s = str(v)
        if "," in s or '"' in s or "\n" in s:
            return f'"{s.replace(chr(34), chr(34)+chr(34))}"'
        return s

    rows = []
    for obs in observations:
        row = [
            escape(obs.frame_id),
            escape(f"{obs.timestamp_sec:.3f}"),
            escape(obs.camera_position),
            escape(obs.stage),
            escape(f"{obs.measured_raw_angle:.2f}" if obs.measured_raw_angle is not None else ""),
            escape(f"{obs.measured_smoothed_angle:.2f}" if obs.measured_smoothed_angle is not None else ""),
            escape(f"{obs.reference_angle:.2f}" if obs.reference_angle is not None else ""),
            escape(obs.inferred_view),
            escape(obs.actual_view),
            escape("true" if obs.is_reliable else "false"),
            escape(f"{obs.ratio:.3f}" if obs.ratio is not None else ""),
            escape("; ".join(obs.reasons)),
            escape(obs.notes or ""),
        ]
        rows.append(",".join(row))

    return "\n".join([",".join(headers)] + rows)


def export_observations_as_json(
    observations: List[TorsoObservation],
    session_name: str = "session",
    actual_view: str = "SIDE",
) -> str:
    import json
    data = {
        "session_name": session_name,
        "actual_view": actual_view,
        "total_frames": len(observations),
        "observations": [
            {
                "frame_id": o.frame_id,
                "timestamp_sec": o.timestamp_sec,
                "camera_position": o.camera_position,
                "stage": o.stage,
                "measured_raw_angle": o.measured_raw_angle,
                "measured_smoothed_angle": o.measured_smoothed_angle,
                "reference_angle": o.reference_angle,
                "inferred_view": o.inferred_view,
                "actual_view": o.actual_view,
                "is_reliable": o.is_reliable,
                "ratio": o.ratio,
                "reasons": o.reasons,
                "notes": o.notes,
            }
            for o in observations
        ],
    }
    return json.dumps(data, indent=2)

