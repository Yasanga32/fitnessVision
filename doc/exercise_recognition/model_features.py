"""
Model Feature Representations & Training-Only Standardization (STEP 6.2.2, Tasks 6 & 7).

Builds:
1. Random Forest fixed-length summary features from `TemporalWindow`s.
2. Temporal CNN `(samples x features)` tensors from `TemporalWindow`s.
3. Training-only imputer & z-score standardizer (NEVER fit on val/test data!).

Zero leakage: never includes `participantId`, `recordingId`, `sessionId`,
`label`, or `diagnosticTrackerStage` as model input features.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from feature_preprocessing import ORDERED_JOINT_KEYS
from temporal_windows import SELECTED_LANDMARK_INDICES, TemporalWindow

CNN_FEATURE_DIM = 66


def _safe_stats(values: List[float]) -> Tuple[float, float, float, float, float]:
    """Returns (mean, min, max, range, std) or NaNs if empty."""
    if not values:
        return (math.nan, math.nan, math.nan, math.nan, math.nan)
    arr = np.asarray(values, dtype=np.float64)
    mn = float(np.min(arr))
    mx = float(np.max(arr))
    return (
        float(np.mean(arr)),
        mn,
        mx,
        mx - mn,
        float(np.std(arr)),
    )


def get_random_forest_feature_names() -> List[str]:
    names: List[str] = []
    # Joint angle stats (6 joints * 5 stats = 30)
    for key in ORDERED_JOINT_KEYS:
        names.extend([
            f"{key}_mean",
            f"{key}_min",
            f"{key}_max",
            f"{key}_range",
            f"{key}_std",
        ])
    # Joint angular velocity stats (6 joints * 2 stats = 12)
    for key in ORDERED_JOINT_KEYS:
        names.extend([f"{key}_vel_abs_mean", f"{key}_vel_std"])
    # Projected body orientation & landmark motion stats (8)
    names.extend([
        "torso_dx_mean",
        "torso_dy_mean",
        "wrist_y_range_mean",
        "knee_y_range_mean",
        "hip_y_range_mean",
        "landmark_motion_std_mean",
        "reliable_frame_ratio",
        "missing_angle_ratio",
    ])
    return names


def extract_random_forest_features(window: TemporalWindow) -> np.ndarray:
    """Extracts a deterministic 50-dim summary vector for one temporal window."""
    seq = window.sequence_features
    feats: List[float] = []

    # 1. Joint angles [48..53]
    total_angle_slots = len(seq) * len(ORDERED_JOINT_KEYS)
    missing_angle_slots = 0
    for j in range(len(ORDERED_JOINT_KEYS)):
        vals = [row[48 + j] for row in seq if row[48 + j] is not None]
        missing_angle_slots += len(seq) - len(vals)
        feats.extend(_safe_stats(vals))

    # 2. Joint angular velocities [60..65]
    for j in range(len(ORDERED_JOINT_KEYS)):
        vals = [row[60 + j] for row in seq if row[60 + j] is not None]
        if vals:
            arr = np.asarray(vals, dtype=np.float64)
            feats.extend([float(np.mean(np.abs(arr))), float(np.std(arr))])
        else:
            feats.extend([math.nan, math.nan])

    # 3. Projected torso orientation (shoulder midpoint [0,1] vs hip midpoint [6,7] in SELECTED_LANDMARK_INDICES)
    # In SELECTED_LANDMARK_INDICES: 0=L_SH(11), 1=R_SH(12), 4=L_WR(15), 5=R_WR(16), 6=L_HIP(23), 7=R_HIP(24), 8=L_KNEE(25), 9=R_KNEE(26)
    torso_dx: List[float] = []
    torso_dy: List[float] = []
    wrist_y: List[float] = []
    knee_y: List[float] = []
    hip_y: List[float] = []
    motion_stds: List[float] = []

    for row in seq:
        lsh_x, lsh_y = row[0 * 3], row[0 * 3 + 1]
        lhp_x, lhp_y = row[6 * 3], row[6 * 3 + 1]
        if lsh_x is not None and lhp_x is not None and lsh_y is not None and lhp_y is not None:
            torso_dx.append(lsh_x - lhp_x)
            torso_dy.append(lsh_y - lhp_y)
        if row[4 * 3 + 1] is not None:
            wrist_y.append(row[4 * 3 + 1])
        if row[8 * 3 + 1] is not None:
            knee_y.append(row[8 * 3 + 1])
        if lhp_y is not None:
            hip_y.append(lhp_y)

    for idx_pos in range(len(SELECTED_LANDMARK_INDICES)):
        ys = [row[idx_pos * 3 + 1] for row in seq if row[idx_pos * 3 + 1] is not None]
        if len(ys) >= 2:
            motion_stds.append(float(np.std(np.asarray(ys, dtype=np.float64))))

    feats.append(float(np.mean(torso_dx)) if torso_dx else math.nan)
    feats.append(float(np.mean(torso_dy)) if torso_dy else math.nan)
    feats.append((max(wrist_y) - min(wrist_y)) if wrist_y else math.nan)
    feats.append((max(knee_y) - min(knee_y)) if knee_y else math.nan)
    feats.append((max(hip_y) - min(hip_y)) if hip_y else math.nan)
    feats.append(float(np.mean(motion_stds)) if motion_stds else math.nan)
    feats.append(float(window.reliable_frame_ratio))
    feats.append(float(missing_angle_slots / max(1, total_angle_slots)))

    return np.asarray(feats, dtype=np.float32)


def extract_cnn_sequence_tensor(window: TemporalWindow) -> np.ndarray:
    """Converts one `TemporalWindow` into `(samples, 66)` float32 array with NaNs for missing values."""
    arr = np.full((len(window.sequence_features), CNN_FEATURE_DIM), np.nan, dtype=np.float32)
    for t, row in enumerate(window.sequence_features):
        for f, val in enumerate(row):
            if val is not None and math.isfinite(val):
                arr[t, f] = float(val)
    return arr


class TrainOnlyStandardizer:
    """
    Fits median/mean imputation and z-score standardization strictly on the
    TRAINING split, then applies those frozen parameters to validation/test.
    """

    def __init__(self) -> None:
        self.means_: Optional[np.ndarray] = None
        self.stds_: Optional[np.ndarray] = None

    def fit(self, x_train: np.ndarray) -> "TrainOnlyStandardizer":
        # Supports 2D (N, F) for RF and 3D (N, T, F) for CNN
        flat = x_train.reshape(-1, x_train.shape[-1]).astype(np.float64)
        means = np.zeros(flat.shape[1], dtype=np.float64)
        stds = np.ones(flat.shape[1], dtype=np.float64)
        for col in range(flat.shape[1]):
            valid = flat[:, col][np.isfinite(flat[:, col])]
            if valid.size > 0:
                means[col] = float(np.mean(valid))
                s = float(np.std(valid))
                stds[col] = s if s > 1e-6 else 1.0
        self.means_ = means.astype(np.float32)
        self.stds_ = stds.astype(np.float32)
        return self

    def transform(self, x: np.ndarray) -> np.ndarray:
        if self.means_ is None or self.stds_ is None:
            raise RuntimeError("TrainOnlyStandardizer must be fit on training data first.")
        out = x.astype(np.float32).copy()
        nan_mask = ~np.isfinite(out)
        if np.any(nan_mask):
            # Broadcast training means to fill missing entries cleanly
            broadcast_means = np.broadcast_to(self.means_, out.shape)
            out[nan_mask] = broadcast_means[nan_mask]
        out = (out - self.means_) / self.stds_
        return out.astype(np.float32)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "means": self.means_.tolist() if self.means_ is not None else [],
            "stds": self.stds_.tolist() if self.stds_ is not None else [],
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "TrainOnlyStandardizer":
        obj = cls()
        obj.means_ = np.asarray(data["means"], dtype=np.float32)
        obj.stds_ = np.asarray(data["stds"], dtype=np.float32)
        return obj
