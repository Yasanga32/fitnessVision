"""
Timestamp-Aware Temporal Window Generation (STEP 6.2.2, Task 5).

Converts variable-length preprocessed recordings into fixed-length temporal
windows (provisional default: 15 Hz, 2.0s = 30 samples, 0.5s stride) while:
- Never interpolating across gaps exceeding `max_interpolation_gap_ms` (default 200ms).
- Never spanning different recordings or exercise labels.
- Never joining disconnected movement segments.
- Preserving explicit missing-value masks and participant/recording provenance.
- Supporting causal windows suitable for future real-time mobile inference.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from feature_preprocessing import ORDERED_JOINT_KEYS
from training_config import WindowConfig

# 12 core upper/lower body landmarks used for temporal sequence features
SELECTED_LANDMARK_INDICES: Tuple[int, ...] = (
    11, 12,  # shoulders
    13, 14,  # elbows
    15, 16,  # wrists
    23, 24,  # hips
    25, 26,  # knees
    27, 28,  # ankles
)


@dataclass
class TemporalWindow:
    recording_id: str
    participant_id: str
    session_id: str
    label: str
    annotated_camera_view: str
    selected_side: Optional[str]
    is_synthetic: bool
    window_index: int
    start_ms: float
    end_ms: float
    reliable_frame_ratio: float
    # Per-timestep resampled features (length = samples_per_window)
    # Each timestep: 12*3 normalized coords (36) + 12 masks (12) + 6 angles (6)
    #                + 6 angle masks (6) + 6 angular velocities (6) = 66 dims
    sequence_features: List[List[Optional[float]]]
    valid_step_mask: List[int]


def _interp_optional(
    v0: Optional[float], v1: Optional[float], alpha: float
) -> Optional[float]:
    if v0 is not None and v1 is not None:
        return v0 + (v1 - v0) * alpha
    if alpha <= 0.5 and v0 is not None:
        return v0
    if alpha > 0.5 and v1 is not None:
        return v1
    return None


def _extract_frame_feature_row(
    frame: Dict[str, Any],
) -> Tuple[List[Optional[float]], int]:
    """
    Produces a deterministic 66-dimensional feature row for one preprocessed frame:
    - [0..35]:  12 selected landmarks * (x, y, z) normalized
    - [36..47]: 12 selected landmark binary masks (0 or 1)
    - [48..53]: 6 ordered joint angles (deg, or None)
    - [54..59]: 6 joint angle binary masks (0 or 1)
    - [60..65]: 6 joint angular velocities (deg/s, or None)
    Returns `(row, is_reliable_step)`.
    """
    lms = frame.get("normalizedLandmarks") or []
    lm_mask = frame.get("landmarkMask") or [0] * 33
    angles = frame.get("jointAnglesDeg") or [None] * len(ORDERED_JOINT_KEYS)
    ang_mask = frame.get("jointAngleMask") or [0] * len(ORDERED_JOINT_KEYS)
    vels = frame.get("jointAngularVelocityDegPerSec") or [None] * len(ORDERED_JOINT_KEYS)

    row: List[Optional[float]] = []
    for idx in SELECTED_LANDMARK_INDICES:
        lm = lms[idx] if idx < len(lms) else {"x": None, "y": None, "z": None}
        row.append(lm.get("x"))
        row.append(lm.get("y"))
        row.append(lm.get("z"))
    for idx in SELECTED_LANDMARK_INDICES:
        row.append(float(lm_mask[idx]) if idx < len(lm_mask) else 0.0)
    for j in range(len(ORDERED_JOINT_KEYS)):
        row.append(angles[j] if j < len(angles) else None)
    for j in range(len(ORDERED_JOINT_KEYS)):
        row.append(float(ang_mask[j]) if j < len(ang_mask) else 0.0)
    for j in range(len(ORDERED_JOINT_KEYS)):
        row.append(vels[j] if j < len(vels) else None)

    is_reliable = 1 if (frame.get("scaleValid") is True or sum(ang_mask) > 0) else 0
    return row, is_reliable


def _empty_feature_row() -> List[Optional[float]]:
    row: List[Optional[float]] = [None] * 66
    # Mask slots are explicitly 0.0 (not None)
    for i in range(36, 48):
        row[i] = 0.0
    for i in range(54, 60):
        row[i] = 0.0
    return row


def generate_temporal_windows(
    recording: Dict[str, Any],
    preprocessed: Dict[str, Any],
    config: WindowConfig,
) -> Tuple[List[TemporalWindow], Dict[str, int]]:
    """
    Generates timestamp-resampled fixed-length windows from a single recording.
    Splits the recording into contiguous segments whenever a gap exceeds
    `config.max_interpolation_gap_ms` so disconnected segments are never joined.
    """
    frames = preprocessed.get("frames") or []
    stats = {"totalCandidateWindows": 0, "acceptedWindows": 0, "rejectedLowCoverage": 0}
    if len(frames) < 2:
        return [], stats

    # Split into contiguous segments separated by long tracking gaps
    segments: List[List[Dict[str, Any]]] = []
    current_seg: List[Dict[str, Any]] = [frames[0]]
    for i in range(1, len(frames)):
        gap_ms = float(frames[i]["timestampMs"]) - float(frames[i - 1]["timestampMs"])
        if gap_ms > config.max_interpolation_gap_ms:
            segments.append(current_seg)
            current_seg = [frames[i]]
        else:
            current_seg.append(frames[i])
    segments.append(current_seg)

    window_ms = config.window_duration_sec * 1000.0
    stride_ms = config.window_stride_sec * 1000.0
    n_samples = config.samples_per_window
    step_ms = window_ms / max(1, n_samples - 1) if n_samples > 1 else window_ms

    windows: List[TemporalWindow] = []
    window_index = 0

    for seg in segments:
        if len(seg) < 2:
            continue
        seg_start = float(seg[0]["timestampMs"])
        seg_end = float(seg[-1]["timestampMs"])
        if seg_end - seg_start < window_ms:
            continue

        # Pre-extract feature rows for this segment
        seg_ts = [float(f["timestampMs"]) for f in seg]
        seg_rows_and_rel = [_extract_frame_feature_row(f) for f in seg]

        w_start = seg_start
        while w_start + window_ms <= seg_end + 1e-6:
            stats["totalCandidateWindows"] += 1
            seq_rows: List[List[Optional[float]]] = []
            valid_mask: List[int] = []

            cursor = 0
            for s in range(n_samples):
                target_t = w_start + s * step_ms
                while cursor + 1 < len(seg_ts) and seg_ts[cursor + 1] < target_t:
                    cursor += 1

                t0 = seg_ts[cursor]
                if cursor + 1 < len(seg_ts):
                    t1 = seg_ts[cursor + 1]
                    gap = t1 - t0
                    if gap <= 0 or gap > config.max_interpolation_gap_ms:
                        seq_rows.append(_empty_feature_row())
                        valid_mask.append(0)
                        continue
                    alpha = max(0.0, min(1.0, (target_t - t0) / gap))
                    r0, rel0 = seg_rows_and_rel[cursor]
                    r1, rel1 = seg_rows_and_rel[cursor + 1]
                    if rel0 == 0 and rel1 == 0:
                        seq_rows.append(_empty_feature_row())
                        valid_mask.append(0)
                    else:
                        interp_row: List[Optional[float]] = []
                        for k in range(len(r0)):
                            # Masks stay crisp 0/1
                            if (36 <= k < 48) or (54 <= k < 60):
                                m0 = r0[k] or 0.0
                                m1 = r1[k] or 0.0
                                interp_row.append(1.0 if (m0 >= 0.5 and m1 >= 0.5) else 0.0)
                            else:
                                interp_row.append(_interp_optional(r0[k], r1[k], alpha))
                        seq_rows.append(interp_row)
                        valid_mask.append(1 if (rel0 == 1 or rel1 == 1) else 0)
                else:
                    r0, rel0 = seg_rows_and_rel[cursor]
                    seq_rows.append(list(r0) if rel0 else _empty_feature_row())
                    valid_mask.append(rel0)

            reliable_ratio = sum(valid_mask) / max(1, n_samples)
            if reliable_ratio >= config.min_reliable_frame_ratio:
                windows.append(
                    TemporalWindow(
                        recording_id=str(recording["recordingId"]),
                        participant_id=str(recording["participantId"]),
                        session_id=str(recording["sessionId"]),
                        label=str(recording["label"]),
                        annotated_camera_view=str(recording.get("annotatedCameraView", "UNKNOWN")),
                        selected_side=recording.get("selectedSide"),
                        is_synthetic=bool(recording.get("isSynthetic", False)),
                        window_index=window_index,
                        start_ms=round(w_start, 2),
                        end_ms=round(w_start + window_ms, 2),
                        reliable_frame_ratio=round(reliable_ratio, 4),
                        sequence_features=seq_rows,
                        valid_step_mask=valid_mask,
                    )
                )
                window_index += 1
                stats["acceptedWindows"] += 1
            else:
                stats["rejectedLowCoverage"] += 1

            w_start += stride_ms

    return windows, stats
