"""
Generate expected Torso Inclination results from Python doc/torso_inclination.py
and save to mobile/__tests__/expected_python_torso_results.json for automated
cross-platform verification against mobile/src/utils/torsoInclination.ts.
"""

from dataclasses import asdict
import json
import math
import os
import sys

# Add doc/ to path to import reference implementation
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DOC_DIR = os.path.join(ROOT_DIR, "doc")
sys.path.insert(0, DOC_DIR)

from torso_inclination import (
    measure_torso_inclination,
    CameraView,
    LEFT_SHOULDER,
    RIGHT_SHOULDER,
    LEFT_HIP,
    RIGHT_HIP,
)
from smoothing import AngleSmoother


class Landmark:
    def __init__(self, x=0.5, y=0.5, z=0.0, visibility=0.95, presence=0.95):
        self.x = x
        self.y = y
        self.z = z
        self.visibility = visibility
        self.presence = presence

    def to_dict(self):
        return {
            "x": self.x,
            "y": self.y,
            "z": self.z,
            "visibility": self.visibility,
            "presence": self.presence,
        }


def make_dummy_pose():
    return [Landmark() for _ in range(33)]


def main():
    W = 720
    H = 1280

    output = {
        "frame_width": W,
        "frame_height": H,
        "scenarios": {},
        "sequence": [],
    }

    smoother = AngleSmoother(alpha=0.45)

    def build_pose(
        lean_deg,
        torso_l_px=320,
        shoulder_w_px=40,
        hip_x_px=360,
        hip_y_px=750,
        vis_l=0.95,
        vis_r=0.95,
        out_of_frame=False,
    ):
        pose = make_dummy_pose()
        rad = math.radians(lean_deg)

        half_sh_w = shoulder_w_px / 2.0
        sh_mid_x = hip_x_px + torso_l_px * math.sin(rad)
        sh_mid_y = hip_y_px - torso_l_px * math.cos(rad)

        l_sh_x = (sh_mid_x - half_sh_w) / W
        r_sh_x = (sh_mid_x + half_sh_w) / W
        sh_y = sh_mid_y / H

        l_hip_x = (hip_x_px - 8) / W
        r_hip_x = (hip_x_px + 8) / W
        hip_y = hip_y_px / H

        if out_of_frame:
            l_sh_x = -0.15

        pose[LEFT_SHOULDER] = Landmark(l_sh_x, sh_y, 0.0, vis_l, 0.95)
        pose[RIGHT_SHOULDER] = Landmark(r_sh_x, sh_y, 0.0, vis_r, 0.95)
        pose[LEFT_HIP] = Landmark(l_hip_x, hip_y, 0.0, vis_l, 0.95)
        pose[RIGHT_HIP] = Landmark(r_hip_x, hip_y, 0.0, vis_r, 0.95)

        return pose

    # 1. Scenarios
    scenarios = [
        ("standing_upright_side", 0.0, 320, 30, 0.95, 0.95, False),
        ("standing_forward_15_side", 15.0, 320, 30, 0.95, 0.95, False),
        ("squat_descent_30_side", 30.0, 320, 30, 0.95, 0.95, False),
        ("squat_bottom_45_side", 45.0, 320, 30, 0.95, 0.95, False),
        ("standing_three_quarter_25", 25.0, 320, 140, 0.95, 0.95, False),
        ("squat_bottom_three_quarter_40", 40.0, 320, 140, 0.95, 0.95, False),
        ("standing_frontal_view", 0.0, 320, 260, 0.95, 0.95, False),
        ("squat_bottom_frontal_view", 35.0, 320, 260, 0.95, 0.95, False),
        ("left_occluded_side_view", 20.0, 320, 30, 0.15, 0.95, False),
        ("both_occluded", 20.0, 320, 30, 0.15, 0.15, False),
        ("out_of_frame", 20.0, 320, 30, 0.95, 0.95, True),
        ("foreshortened_torso", 20.0, 20, 10, 0.95, 0.95, False),  # 20px < 0.05 * 720 = 36px
    ]

    for name, lean, torso_l, sh_w, vis_l, vis_r, oof in scenarios:
        pose = build_pose(
            lean_deg=lean,
            torso_l_px=torso_l,
            shoulder_w_px=sh_w,
            vis_l=vis_l,
            vis_r=vis_r,
            out_of_frame=oof,
        )
        res = measure_torso_inclination(pose, W, H)
        output["scenarios"][name] = {
            "landmarks": [lm.to_dict() for lm in pose],
            "expected": {
                "raw_angle": res.raw_angle,
                "camera_view": res.camera_view.value,
                "is_reliable": res.is_reliable,
                "reasons": res.reasons,
                "source": res.source,
                "shoulder_px": res.shoulder_px,
                "hip_px": res.hip_px,
            },
        }

    # Tracking loss scenario
    res_tl = measure_torso_inclination([], W, H)
    output["scenarios"]["tracking_loss"] = {
        "landmarks": [],
        "expected": {
            "raw_angle": res_tl.raw_angle,
            "camera_view": res_tl.camera_view.value,
            "is_reliable": res_tl.is_reliable,
            "reasons": res_tl.reasons,
            "source": res_tl.source,
            "shoulder_px": res_tl.shoulder_px,
            "hip_px": res_tl.hip_px,
        },
    }

    # 2. Dynamic sequence with temporal smoothing & recovery
    seq_leans = [
        # Upright
        0.0, 0.0, 0.0,
        # Descent
        5.0, 10.0, 18.0, 25.0,
        # Bottom
        32.0, 35.0, 35.0,
        # Tracking loss (empty pose)
        None,
        # Ascent recovery
        28.0, 20.0, 12.0, 5.0, 0.0,
    ]

    smoother.reset_all()

    for idx, lean in enumerate(seq_leans):
        if lean is None:
            pose = []
            res = measure_torso_inclination(pose, W, H, smoother=smoother)
            lms_dict = []
        else:
            pose = build_pose(lean_deg=lean, torso_l_px=320, shoulder_w_px=35)
            res = measure_torso_inclination(pose, W, H, smoother=smoother)
            lms_dict = [lm.to_dict() for lm in pose]

        output["sequence"].append({
            "frame_idx": idx,
            "lean_input": lean,
            "landmarks": lms_dict,
            "expected": {
                "raw_angle": res.raw_angle,
                "smoothed_angle": res.smoothed_angle,
                "camera_view": res.camera_view.value,
                "is_reliable": res.is_reliable,
                "reasons": res.reasons,
                "source": res.source,
                "shoulder_px": res.shoulder_px,
                "hip_px": res.hip_px,
            },
        })

    out_path = os.path.join(os.path.dirname(__file__), "expected_python_torso_results.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)

    print(f"Generated {out_path} with {len(scenarios) + 1} scenarios and {len(seq_leans)} sequential frames.")


if __name__ == "__main__":
    main()
