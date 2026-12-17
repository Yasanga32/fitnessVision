"""
Standard-library schema validator for fitnessVision exercise-recognition
pose sequence datasets (STEP 6.2.1).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Tuple

SUPPORTED_SCHEMA_VERSION = "1.0.0"
SUPPORTED_BUNDLE_FORMAT = "fitnessVision.dataset.bundle.v1"
VALID_LABELS = {"squat", "bicep_curl", "push_up", "unknown"}
VALID_TRACKING_STATUSES = {"TRACKING", "NO_POSE", "TRACKING_LOST", "STALE"}


def validate_recording(recording: Any) -> Tuple[bool, List[str]]:
    """Validate a single DatasetSequence dict against schema v1.0.0."""
    errors: List[str] = []
    if not isinstance(recording, dict):
        return False, ["Recording root must be a JSON object."]

    if recording.get("schemaVersion") != SUPPORTED_SCHEMA_VERSION:
        errors.append(
            f"Unsupported schemaVersion: {recording.get('schemaVersion')!r} "
            f"(expected {SUPPORTED_SCHEMA_VERSION!r})."
        )

    for key in ("recordingId", "participantId", "sessionId", "exerciseVariant"):
        val = recording.get(key)
        if not isinstance(val, str) or not val.strip():
            errors.append(f"Missing or invalid required string field '{key}'.")

    label = recording.get("label")
    if label not in VALID_LABELS:
        errors.append(f"Invalid label {label!r}; expected one of {sorted(VALID_LABELS)}.")

    if not isinstance(recording.get("isSynthetic"), bool):
        errors.append("Field 'isSynthetic' must be a boolean.")

    frames = recording.get("frames")
    if not isinstance(frames, list) or len(frames) == 0:
        errors.append("Field 'frames' must be a non-empty list.")
        return len(errors) == 0, errors

    prev_ts: float | None = None
    for idx, frame in enumerate(frames):
        if not isinstance(frame, dict):
            errors.append(f"Frame {idx} must be an object.")
            continue

        ts = frame.get("timestampMs")
        if not isinstance(ts, (int, float)) or not math.isfinite(ts) or ts < 0:
            errors.append(f"Frame {idx} has invalid timestampMs: {ts!r}.")
        elif prev_ts is not None and ts <= prev_ts:
            errors.append(
                f"Frame {idx} has non-monotonic timestampMs ({ts} <= {prev_ts})."
            )
        if isinstance(ts, (int, float)) and math.isfinite(ts) and ts >= 0:
            prev_ts = float(ts)

        t_status = frame.get("trackingStatus")
        if t_status not in VALID_TRACKING_STATUSES:
            errors.append(f"Frame {idx} has invalid trackingStatus: {t_status!r}.")

        landmarks = frame.get("landmarks")
        if landmarks is not None:
            if not isinstance(landmarks, list):
                errors.append(f"Frame {idx} landmarks must be a list or null.")
            else:
                for lm_i, lm in enumerate(landmarks):
                    if not isinstance(lm, dict):
                        errors.append(f"Frame {idx} landmark {lm_i} must be an object.")
                        continue
                    for coord in ("x", "y", "z"):
                        cv = lm.get(coord)
                        if cv is not None and (
                            not isinstance(cv, (int, float)) or not math.isfinite(cv)
                        ):
                            errors.append(
                                f"Frame {idx} landmark {lm_i} has non-finite {coord}: {cv!r}."
                            )

    return len(errors) == 0, errors


def load_dataset_from_self_contained_json(
    bundle_path: Path,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Load manifest and recordings from a self-contained JSON export file."""
    if not bundle_path.exists():
        raise FileNotFoundError(f"Export file not found: {bundle_path}")

    payload = json.loads(bundle_path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("Self-contained dataset export root must be a JSON object.")
    if payload.get("exportFormat") != SUPPORTED_BUNDLE_FORMAT:
        raise ValueError(
            f"Unsupported exportFormat: {payload.get('exportFormat')!r} "
            f"(expected {SUPPORTED_BUNDLE_FORMAT!r})."
        )
    if payload.get("schemaVersion") != SUPPORTED_SCHEMA_VERSION:
        raise ValueError(
            f"Unsupported bundle schemaVersion: {payload.get('schemaVersion')!r} "
            f"(expected {SUPPORTED_SCHEMA_VERSION!r})."
        )
    manifest = payload.get("manifest")
    recordings = payload.get("recordings")
    if not isinstance(manifest, dict) or not isinstance(recordings, list):
        raise ValueError("Self-contained export must contain 'manifest' object and 'recordings' list.")
    return manifest, recordings


def load_dataset_from_path(
    dataset_path: Path,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Loads either a directory-based dataset export or a self-contained JSON file."""
    if dataset_path.is_file():
        return load_dataset_from_self_contained_json(dataset_path)
    return load_dataset_from_directory(dataset_path)


def load_dataset_from_directory(dataset_dir: Path) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Load manifest.json and all recording JSON files from an exported directory."""
    manifest_path = dataset_dir / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"manifest.json not found in {dataset_dir}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    recordings: List[Dict[str, Any]] = []
    for entry in manifest.get("recordings", []):
        rel = entry.get("relativePath")
        if not rel:
            continue
        rec_path = dataset_dir / rel
        if rec_path.exists():
            recordings.append(json.loads(rec_path.read_text(encoding="utf-8")))
    return manifest, recordings


def validate_dataset(recordings: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Validate a collection of recordings and return a structured report."""
    seen_ids = set()
    valid_count = 0
    invalid_records: List[Dict[str, Any]] = []
    duplicate_ids: List[str] = []

    for rec in recordings:
        rec_id = rec.get("recordingId") if isinstance(rec, dict) else None
        if isinstance(rec_id, str):
            if rec_id in seen_ids:
                duplicate_ids.append(rec_id)
            seen_ids.add(rec_id)

        ok, errs = validate_recording(rec)
        if ok:
            valid_count += 1
        else:
            invalid_records.append({"recordingId": rec_id, "errors": errs})

    return {
        "totalRecordings": len(recordings),
        "validRecordings": valid_count,
        "invalidRecordings": len(invalid_records),
        "duplicateRecordingIds": duplicate_ids,
        "details": invalid_records,
        "ok": len(invalid_records) == 0 and len(duplicate_ids) == 0,
    }
