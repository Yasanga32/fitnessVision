"""
Reference Measurement Evaluation Tool (STEP 5.3).

Python CLI for parsing observation JSON/CSV, matching reference annotations,
and computing validation metrics (MAE, RMSE, view accuracy).
"""

import json
import math
import os
import sys
from typing import Dict, List, Optional

# Add doc/ to path to import torso_validation
DOC_DIR = os.path.dirname(__file__)
sys.path.insert(0, DOC_DIR)

from torso_validation import (
    TorsoObservation,
    TorsoValidationSummary,
    compute_validation_summary,
)


def parse_observations_from_json(json_str: str) -> List[TorsoObservation]:
    data = json.loads(json_str)
    items = data if isinstance(data, list) else data.get("observations", [])
    result = []
    for o in items:
        result.append(
            TorsoObservation(
                frame_id=str(o.get("frame_id", "")),
                timestamp_sec=float(o.get("timestamp_sec", 0.0)),
                stage=o.get("stage", "UNKNOWN"),
                measured_raw_angle=o.get("measured_raw_angle"),
                measured_smoothed_angle=o.get("measured_smoothed_angle"),
                reference_angle=o.get("reference_angle"),
                inferred_view=o.get("inferred_view", "UNKNOWN"),
                actual_view=o.get("actual_view", "SIDE"),
                is_reliable=bool(o.get("is_reliable", False)),
                reasons=o.get("reasons", []),
                camera_position=o.get("camera_position", "front"),
                ratio=o.get("ratio"),
                notes=o.get("notes"),
            )
        )
    return result


def parse_observations_from_csv(csv_str: str) -> List[TorsoObservation]:
    lines = [l.strip() for l in csv_str.strip().splitlines() if l.strip()]
    if len(lines) <= 1:
        return []

    result = []
    for line in lines[1:]:
        cols = line.split(",")
        if len(cols) < 10:
            continue

        raw = float(cols[4]) if cols[4] and cols[4] != "null" else None
        smooth = float(cols[5]) if cols[5] and cols[5] != "null" else None
        ref = float(cols[6]) if cols[6] and cols[6] != "null" else None
        ratio = float(cols[10]) if cols[10] and cols[10] != "null" else None

        result.append(
            TorsoObservation(
                frame_id=cols[0],
                timestamp_sec=float(cols[1]),
                camera_position=cols[2] if cols[2] in ["front", "back"] else "front",
                stage=cols[3],
                measured_raw_angle=raw,
                measured_smoothed_angle=smooth,
                reference_angle=ref,
                inferred_view=cols[7],
                actual_view=cols[8] if cols[8] else "SIDE",
                is_reliable=cols[9].lower() == "true",
                ratio=ratio,
                reasons=[r.strip() for r in cols[11].split(";") if r.strip()],
                notes=cols[12] if len(cols) > 12 else None,
            )
        )
    return result


def pair_observations_with_reference(
    observations: List[TorsoObservation],
    reference_annotations: List[dict],
    tolerance_sec: float = 0.066,
) -> List[TorsoObservation]:
    paired = []
    for obs in observations:
        closest = None
        min_diff = float("inf")
        for ref in reference_annotations:
            diff = abs(ref["timestamp_sec"] - obs.timestamp_sec)
            if diff <= tolerance_sec and diff < min_diff:
                min_diff = diff
                closest = ref

        if closest:
            paired.append(
                TorsoObservation(
                    frame_id=obs.frame_id,
                    timestamp_sec=obs.timestamp_sec,
                    stage=obs.stage,
                    measured_raw_angle=obs.measured_raw_angle,
                    measured_smoothed_angle=obs.measured_smoothed_angle,
                    reference_angle=closest["reference_angle"],
                    inferred_view=obs.inferred_view,
                    actual_view=closest.get("actual_view", obs.actual_view),
                    is_reliable=obs.is_reliable,
                    reasons=obs.reasons,
                    camera_position=obs.camera_position,
                    ratio=obs.ratio,
                    notes=closest.get("notes", obs.notes),
                )
            )
        else:
            paired.append(obs)
    return paired

