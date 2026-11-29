"""
Reusable 2D Torso Inclination Calculation and Camera-View Diagnostics for MediaPipe Pose.

Calculates the 2D inclination angle (in degrees, 0° = vertical upright) of the
shoulder-to-hip torso vector relative to the camera image's vertical axis.

Evaluates camera viewpoint (SIDE, THREE_QUARTER, FRONT) and conservatively flags
measurements as unreliable when monocular 2D projection cannot support meaningful
sagittal plane interpretation (e.g., pure frontal view).
"""

from dataclasses import dataclass
from enum import Enum
import math
from typing import List, Optional, Tuple

Point2D = Tuple[float, float]

LEFT_SHOULDER = 11
RIGHT_SHOULDER = 12
LEFT_HIP = 23
RIGHT_HIP = 24


class CameraView(str, Enum):
    SIDE = "SIDE"
    THREE_QUARTER = "THREE_QUARTER"
    FRONT = "FRONT"
    UNKNOWN = "UNKNOWN"


@dataclass
class TorsoInclinationResult:
    raw_angle: Optional[float]
    smoothed_angle: Optional[float]
    camera_view: CameraView
    is_reliable: bool
    reasons: List[str]
    source: str  # "both", "left", "right", or "none"
    shoulder_px: Optional[Tuple[int, int]]
    hip_px: Optional[Tuple[int, int]]
    ratio: Optional[float] = None
    shoulder_width_px: Optional[float] = None
    torso_length_px: Optional[float] = None
    confidences: Optional[dict] = None


@dataclass
class TorsoClassifierConfig:
    min_visibility: float = 0.5
    min_presence: float = 0.5
    side_view_threshold_ratio: float = 0.28
    three_quarter_threshold_ratio: float = 0.65
    min_torso_length_ratio: float = 0.05


def is_landmark_in_frame(lm, margin: float = 0.0) -> bool:
    return (-margin <= lm.x <= 1.0 + margin) and (-margin <= lm.y <= 1.0 + margin)


def calculate_torso_inclination_angle(hip_px: Point2D, shoulder_px: Point2D) -> float:
    """
    Calculate the 2D inclination angle (in degrees) of a vector from hip to shoulder
    relative to the upward vertical axis (0, -1).
    """
    vx = shoulder_px[0] - hip_px[0]
    vy = shoulder_px[1] - hip_px[1]

    length = math.hypot(vx, vy)
    if length <= 1e-6:
        return 0.0

    # In image coords where y increases downward:
    # Upward vertical vector u = (0, -1)
    # v . u = -vy = hip_px[1] - shoulder_px[1]
    cos_theta = (hip_px[1] - shoulder_px[1]) / length
    cos_theta = max(-1.0, min(1.0, cos_theta))

    return math.degrees(math.acos(cos_theta))


def measure_torso_inclination(
    pose,
    frame_width: int,
    frame_height: int,
    smoother=None,
    config: Optional[TorsoClassifierConfig] = None,
) -> TorsoInclinationResult:
    cfg = config or TorsoClassifierConfig()

    if not pose or len(pose) < 33 or frame_width <= 0 or frame_height <= 0:
        if smoother:
            smoother.reset("Torso")
        return TorsoInclinationResult(
            raw_angle=None,
            smoothed_angle=None,
            camera_view=CameraView.UNKNOWN,
            is_reliable=False,
            reasons=["tracking loss"],
            source="none",
            shoulder_px=None,
            hip_px=None,
        )

    l_sh = pose[LEFT_SHOULDER]
    r_sh = pose[RIGHT_SHOULDER]
    l_hip = pose[LEFT_HIP]
    r_hip = pose[RIGHT_HIP]

    def is_lm_valid(lm) -> bool:
        if lm is None:
            return False
        vis = getattr(lm, "visibility", 1.0)
        pres = getattr(lm, "presence", 1.0)
        if vis is None:
            vis = 1.0
        if pres is None:
            pres = 1.0
        return (
            vis >= cfg.min_visibility
            and pres >= cfg.min_presence
            and is_landmark_in_frame(lm)
        )

    left_valid = is_lm_valid(l_sh) and is_lm_valid(l_hip)
    right_valid = is_lm_valid(r_sh) and is_lm_valid(r_hip)

    if not left_valid and not right_valid:
        if smoother:
            smoother.reset("Torso")
        return TorsoInclinationResult(
            raw_angle=None,
            smoothed_angle=None,
            camera_view=CameraView.UNKNOWN,
            is_reliable=False,
            reasons=["low visibility or out of frame"],
            source="none",
            shoulder_px=None,
            hip_px=None,
        )

    def to_px(lm) -> Point2D:
        return (lm.x * frame_width, lm.y * frame_height)

    reasons: List[str] = []

    if left_valid and right_valid:
        source = "both"
        l_sh_px = to_px(l_sh)
        r_sh_px = to_px(r_sh)
        l_hip_px = to_px(l_hip)
        r_hip_px = to_px(r_hip)

        shoulder_px = (
            0.5 * (l_sh_px[0] + r_sh_px[0]),
            0.5 * (l_sh_px[1] + r_sh_px[1]),
        )
        hip_px = (
            0.5 * (l_hip_px[0] + r_hip_px[0]),
            0.5 * (l_hip_px[1] + r_hip_px[1]),
        )

        shoulder_w = math.hypot(l_sh_px[0] - r_sh_px[0], l_sh_px[1] - r_sh_px[1])
        torso_l = math.hypot(shoulder_px[0] - hip_px[0], shoulder_px[1] - hip_px[1])

        if torso_l < frame_width * cfg.min_torso_length_ratio:
            reasons.append("foreshortened")

        ratio = shoulder_w / torso_l if torso_l > 1e-4 else 1.0

        if ratio < cfg.side_view_threshold_ratio:
            camera_view = CameraView.SIDE
        elif ratio < cfg.three_quarter_threshold_ratio:
            camera_view = CameraView.THREE_QUARTER
        else:
            camera_view = CameraView.FRONT
            reasons.append("frontal view: sagittal inclination cannot be measured in 2D")

    elif left_valid:
        source = "left"
        camera_view = CameraView.SIDE
        shoulder_px = to_px(l_sh)
        hip_px = to_px(l_hip)
        shoulder_w = None
        torso_l = math.hypot(shoulder_px[0] - hip_px[0], shoulder_px[1] - hip_px[1])
        ratio = None
        if torso_l < frame_width * cfg.min_torso_length_ratio:
            reasons.append("foreshortened")
    else:
        source = "right"
        camera_view = CameraView.SIDE
        shoulder_px = to_px(r_sh)
        hip_px = to_px(r_hip)
        shoulder_w = None
        torso_l = math.hypot(shoulder_px[0] - hip_px[0], shoulder_px[1] - hip_px[1])
        ratio = None
        if torso_l < frame_width * cfg.min_torso_length_ratio:
            reasons.append("foreshortened")

    raw_angle = calculate_torso_inclination_angle(hip_px, shoulder_px)
    is_reliable = len(reasons) == 0

    smoothed_angle = None
    if smoother is not None:
        if is_reliable:
            smoothed_angle = smoother.update("Torso", raw_angle)
        else:
            smoother.reset("Torso")

    l_vis = getattr(l_sh, "visibility", 0.0) if l_sh else 0.0
    r_vis = getattr(r_sh, "visibility", 0.0) if r_sh else 0.0
    l_h_vis = getattr(l_hip, "visibility", 0.0) if l_hip else 0.0
    r_h_vis = getattr(r_hip, "visibility", 0.0) if r_hip else 0.0

    confidences = {
        "l_sh_vis": l_vis,
        "r_sh_vis": r_vis,
        "l_hip_vis": l_h_vis,
        "r_hip_vis": r_h_vis,
        "avg_confidence": (l_vis + r_vis + l_h_vis + r_h_vis) / 4.0,
    }

    return TorsoInclinationResult(
        raw_angle=raw_angle,
        smoothed_angle=smoothed_angle,
        camera_view=camera_view,
        is_reliable=is_reliable,
        reasons=reasons,
        source=source,
        shoulder_px=(int(shoulder_px[0]), int(shoulder_px[1])),
        hip_px=(int(hip_px[0]), int(hip_px[1])),
        ratio=round(ratio, 3) if ratio is not None else None,
        shoulder_width_px=round(shoulder_w, 1) if shoulder_w is not None else None,
        torso_length_px=round(torso_l, 1) if torso_l is not None else None,
        confidences=confidences,
    )
