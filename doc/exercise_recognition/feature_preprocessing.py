"""
Python Feature Preprocessing matching TypeScript `featurePreprocessing.ts` 1:1
(STEP 6.2.2, Tasks 4 & 15).

Implements:
- Aspect-ratio-aware Euclidean pixel projection `(x*W, y*H, z*W)` when frame
  dimensions `(W, H)` are available (negative Z preserved, NOT physical meters).
- Body-relative centering (`hip_midpoint`, fallback `shoulder_midpoint`).
- Isotropic scale normalization (`torso_length`, fallback `shoulder_width`).
- Explicit binary missing-value masks (`33` landmarks + `6` joint angles).
- Timestamp-based angular velocities across continuous frames.
- Non-destructive: never mutates original recording dicts.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

LEFT_SHOULDER_IDX = 11
RIGHT_SHOULDER_IDX = 12
LEFT_HIP_IDX = 23
RIGHT_HIP_IDX = 24
TOTAL_MEDIAPIPE_LANDMARKS = 33
MIN_SCALE_EPSILON = 1e-4

ORDERED_JOINT_KEYS: Tuple[str, ...] = (
    "L-Elb",
    "R-Elb",
    "L-Hip",
    "R-Hip",
    "L-Knee",
    "R-Knee",
)


def _is_finite_num(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def _get_projected_valid_landmark(
    landmarks: Optional[List[Dict[str, Any]]],
    idx: int,
    min_visibility: float,
    scale_x: float,
    scale_y: float,
) -> Optional[Tuple[float, float, Optional[float]]]:
    if not landmarks or idx >= len(landmarks):
        return None
    lm = landmarks[idx]
    if not isinstance(lm, dict):
        return None
    x_raw = lm.get("x")
    y_raw = lm.get("y")
    if not _is_finite_num(x_raw) or not _is_finite_num(y_raw):
        return None
    vis = lm.get("visibility")
    if vis is not None and _is_finite_num(vis) and float(vis) < min_visibility:
        return None
    z_raw = lm.get("z")
    z_proj = float(z_raw) * scale_x if _is_finite_num(z_raw) else None
    return float(x_raw) * scale_x, float(y_raw) * scale_y, z_proj


def _midpoint(
    a: Optional[Tuple[float, float, Optional[float]]],
    b: Optional[Tuple[float, float, Optional[float]]],
) -> Optional[Tuple[float, float]]:
    if a is not None and b is not None:
        return ((a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0)
    if a is not None:
        return (a[0], a[1])
    if b is not None:
        return (b[0], b[1])
    return None


def _dist_2d(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def preprocess_dataset_sequence(
    sequence: Dict[str, Any],
    *,
    min_visibility: float = 0.5,
    max_velocity_gap_sec: float = 0.5,
) -> Dict[str, Any]:
    """
    Mirrors `mobile/src/dataset/featurePreprocessing.ts::preprocessDatasetSequence`
    for deterministic cross-platform feature parity.
    """
    raw_frames = sequence.get("frames") or []
    ordered_frames = sorted(raw_frames, key=lambda f: float(f.get("timestampMs", 0.0)))

    output_frames: List[Dict[str, Any]] = []

    for i, f in enumerate(ordered_frames):
        w = f.get("frameWidth")
        h = f.get("frameHeight")
        has_dims = _is_finite_num(w) and _is_finite_num(h) and float(w) > 0 and float(h) > 0

        scale_x = float(w) if has_dims else 1.0
        scale_y = float(h) if has_dims else 1.0
        coord_space = "pixel_aspect_corrected" if has_dims else "normalized_fallback"
        aspect_ratio = round(float(w) / float(h), 4) if has_dims else None

        lms = f.get("landmarks")
        l_sh = _get_projected_valid_landmark(lms, LEFT_SHOULDER_IDX, min_visibility, scale_x, scale_y)
        r_sh = _get_projected_valid_landmark(lms, RIGHT_SHOULDER_IDX, min_visibility, scale_x, scale_y)
        l_hip = _get_projected_valid_landmark(lms, LEFT_HIP_IDX, min_visibility, scale_x, scale_y)
        r_hip = _get_projected_valid_landmark(lms, RIGHT_HIP_IDX, min_visibility, scale_x, scale_y)

        sh_mid = _midpoint(l_sh, r_sh)
        hip_mid = _midpoint(l_hip, r_hip)

        anchor: Optional[Tuple[float, float]] = None
        anchor_source = "none"
        if hip_mid is not None:
            anchor = hip_mid
            anchor_source = "hip_midpoint"
        elif sh_mid is not None:
            anchor = sh_mid
            anchor_source = "shoulder_midpoint"

        min_scale = (
            MIN_SCALE_EPSILON * max(scale_x, scale_y) if has_dims else MIN_SCALE_EPSILON
        )
        scale_val: Optional[float] = None
        scale_source = "none"
        if sh_mid is not None and hip_mid is not None:
            torso_len = _dist_2d(sh_mid, hip_mid)
            if math.isfinite(torso_len) and torso_len >= min_scale:
                scale_val = torso_len
                scale_source = "torso_length"
        if scale_val is None and l_sh is not None and r_sh is not None:
            sh_width = _dist_2d((l_sh[0], l_sh[1]), (r_sh[0], r_sh[1]))
            if math.isfinite(sh_width) and sh_width >= min_scale:
                scale_val = sh_width
                scale_source = "shoulder_width"

        scale_valid = anchor is not None and scale_val is not None
        normalized_landmarks: List[Dict[str, Any]] = []
        landmark_mask: List[int] = []

        for idx in range(TOTAL_MEDIAPIPE_LANDMARKS):
            valid_lm = _get_projected_valid_landmark(lms, idx, min_visibility, scale_x, scale_y)
            if scale_valid and valid_lm is not None and anchor is not None and scale_val is not None:
                normalized_landmarks.append(
                    {
                        "index": idx,
                        "x": (valid_lm[0] - anchor[0]) / scale_val,
                        "y": (valid_lm[1] - anchor[1]) / scale_val,
                        "z": (valid_lm[2] / scale_val) if valid_lm[2] is not None else None,
                    }
                )
                landmark_mask.append(1)
            else:
                normalized_landmarks.append({"index": idx, "x": None, "y": None, "z": None})
                landmark_mask.append(0)

        angle_by_key = {a.get("key"): a for a in (f.get("jointAngles") or []) if isinstance(a, dict)}
        joint_angles_deg: List[Optional[float]] = []
        joint_angle_mask: List[int] = []
        for key in ORDERED_JOINT_KEYS:
            sample = angle_by_key.get(key)
            if (
                sample is not None
                and sample.get("isReliable") is True
                and _is_finite_num(sample.get("smoothedAngleDeg"))
            ):
                joint_angles_deg.append(float(sample["smoothedAngleDeg"]))
                joint_angle_mask.append(1)
            else:
                joint_angles_deg.append(None)
                joint_angle_mask.append(0)

        prev_out = output_frames[i - 1] if i > 0 else None
        curr_ts = float(f.get("timestampMs", 0.0))
        dt_sec = (curr_ts - float(prev_out["timestampMs"])) / 1000.0 if prev_out is not None else 0.0
        joint_velocities: List[Optional[float]] = []
        for j_idx in range(len(ORDERED_JOINT_KEYS)):
            if prev_out is None or dt_sec <= 0.0 or dt_sec > max_velocity_gap_sec:
                joint_velocities.append(None)
            else:
                curr_ang = joint_angles_deg[j_idx]
                prev_ang = prev_out["jointAnglesDeg"][j_idx]
                if curr_ang is None or prev_ang is None:
                    joint_velocities.append(None)
                else:
                    joint_velocities.append(round((curr_ang - prev_ang) / dt_sec, 2))

        output_frames.append(
            {
                "frameIndex": int(f.get("frameIndex", i)),
                "timestampMs": curr_ts,
                "coordinateSpaceUsed": coord_space,
                "aspectRatio": aspect_ratio,
                "anchorSource": anchor_source,
                "scaleSource": scale_source,
                "scaleValue": scale_val,
                "scaleValid": scale_valid,
                "normalizedLandmarks": normalized_landmarks,
                "landmarkMask": landmark_mask,
                "jointAnglesDeg": joint_angles_deg,
                "jointAngleMask": joint_angle_mask,
                "jointAngularVelocityDegPerSec": joint_velocities,
            }
        )

    return {
        "recordingId": sequence.get("recordingId", ""),
        "coordinateConvention": dict(sequence.get("coordinateConvention") or {}),
        "orderedJointKeys": list(ORDERED_JOINT_KEYS),
        "frames": output_frames,
    }
