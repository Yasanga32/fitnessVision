"""
Reusable Dataset Loader for Exported fitnessVision Pose Sequence Datasets
(STEP 6.2.2, Task 3).

Reuses `validate_dataset.py` rather than duplicating schema checks.
Excludes synthetic recordings by default unless `allow_synthetic=True` is
explicitly passed in development-only smoke-test mode.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from validate_dataset import (
    SUPPORTED_SCHEMA_VERSION,
    VALID_LABELS,
    load_dataset_from_path,
    validate_dataset,
)


@dataclass
class DatasetLoadResult:
    ok: bool
    recordings: List[Dict[str, Any]]
    excluded_synthetic_count: int
    excluded_corrupted_count: int
    schema_version: str
    error: Optional[str] = None
    validation_report: Optional[Dict[str, Any]] = None


def load_and_validate_dataset(
    dataset_dir: Optional[Path] = None,
    *,
    raw_recordings: Optional[List[Dict[str, Any]]] = None,
    allow_synthetic: bool = False,
    exclude_corrupted: bool = True,
) -> DatasetLoadResult:
    """
    Loads recordings either from an exported dataset directory (`manifest.json`
    + `recordings/*.json`) or an in-memory list of recording dicts, validates
    schema & uniqueness, and filters synthetic/corrupted entries safely.
    """
    if dataset_dir is None and raw_recordings is None:
        return DatasetLoadResult(
            ok=False,
            recordings=[],
            excluded_synthetic_count=0,
            excluded_corrupted_count=0,
            schema_version=SUPPORTED_SCHEMA_VERSION,
            error="No dataset directory or recordings provided. Production model training is deferred until real-world data is collected.",
        )

    recordings: List[Dict[str, Any]]
    schema_version = SUPPORTED_SCHEMA_VERSION

    if raw_recordings is not None:
        recordings = list(raw_recordings)
    else:
        assert dataset_dir is not None
        if not dataset_dir.exists():
            return DatasetLoadResult(
                ok=False,
                recordings=[],
                excluded_synthetic_count=0,
                excluded_corrupted_count=0,
                schema_version=schema_version,
                error=(
                    f"Dataset directory '{dataset_dir}' does not exist. "
                    "Production model training is deferred until real-world recordings are collected."
                ),
            )
        try:
            manifest, recordings = load_dataset_from_path(dataset_dir)
            if manifest.get("schemaVersion") != SUPPORTED_SCHEMA_VERSION:
                return DatasetLoadResult(
                    ok=False,
                    recordings=[],
                    excluded_synthetic_count=0,
                    excluded_corrupted_count=0,
                    schema_version=str(manifest.get("schemaVersion")),
                    error=(
                        f"Unsupported manifest schemaVersion: {manifest.get('schemaVersion')!r} "
                        f"(expected {SUPPORTED_SCHEMA_VERSION!r})."
                    ),
                )
        except (FileNotFoundError, ValueError, json.JSONDecodeError, OSError) as exc:
            return DatasetLoadResult(
                ok=False,
                recordings=[],
                excluded_synthetic_count=0,
                excluded_corrupted_count=0,
                schema_version=schema_version,
                error=f"Failed to load dataset: {exc}",
            )

    if len(recordings) == 0:
        return DatasetLoadResult(
            ok=False,
            recordings=[],
            excluded_synthetic_count=0,
            excluded_corrupted_count=0,
            schema_version=schema_version,
            error="Dataset contains zero recordings. Production model training is deferred until real-world recordings are collected.",
        )

    validation = validate_dataset(recordings)
    if len(validation["duplicateRecordingIds"]) > 0:
        return DatasetLoadResult(
            ok=False,
            recordings=[],
            excluded_synthetic_count=0,
            excluded_corrupted_count=0,
            schema_version=schema_version,
            error=f"Duplicate recording IDs detected: {validation['duplicateRecordingIds']}.",
            validation_report=validation,
        )

    invalid_ids = {d["recordingId"] for d in validation["details"]}
    if not exclude_corrupted and len(invalid_ids) > 0:
        return DatasetLoadResult(
            ok=False,
            recordings=[],
            excluded_synthetic_count=0,
            excluded_corrupted_count=len(invalid_ids),
            schema_version=schema_version,
            error=f"Dataset contains {len(invalid_ids)} corrupted or unsupported recording(s).",
            validation_report=validation,
        )

    filtered: List[Dict[str, Any]] = []
    excluded_synthetic = 0
    excluded_corrupted = 0

    for rec in recordings:
        rec_id = rec.get("recordingId")
        qr = rec.get("qualityReport") or {}
        is_corrupt = (rec_id in invalid_ids) or (qr.get("isCorrupted") is True)
        if is_corrupt:
            excluded_corrupted += 1
            continue

        if rec.get("label") not in VALID_LABELS:
            excluded_corrupted += 1
            continue

        if rec.get("isSynthetic") is True and not allow_synthetic:
            excluded_synthetic += 1
            continue

        filtered.append(rec)

    if len(filtered) == 0:
        reason = (
            "All recordings were synthetic and excluded because allow_synthetic=False."
            if excluded_synthetic > 0 and excluded_corrupted == 0
            else "No valid usable recordings remain after validation and filtering."
        )
        return DatasetLoadResult(
            ok=False,
            recordings=[],
            excluded_synthetic_count=excluded_synthetic,
            excluded_corrupted_count=excluded_corrupted,
            schema_version=schema_version,
            error=reason,
            validation_report=validation,
        )

    return DatasetLoadResult(
        ok=True,
        recordings=filtered,
        excluded_synthetic_count=excluded_synthetic,
        excluded_corrupted_count=excluded_corrupted,
        schema_version=schema_version,
        validation_report=validation,
    )
