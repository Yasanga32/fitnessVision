"""
Cross-Platform Test Generator: Python fitnessVision AI Prototype.
Exports exact mathematical outputs from `doc/angles.py` and `doc/smoothing.py`
for comparison against React Native TypeScript implementation.
"""

from dataclasses import dataclass
import json
import os
import sys

# Ensure doc/ is on Python import path
DOC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "doc"))
sys.path.insert(0, DOC_DIR)

from angles import (
    LEFT_ELBOW_JOINT,
    RIGHT_ELBOW_JOINT,
    LEFT_HIP_JOINT,
    RIGHT_HIP_JOINT,
    LEFT_KNEE_JOINT,
    RIGHT_KNEE_JOINT,
    get_joint_angle,
    evaluate_joint_reliability,
)
from smoothing import AngleSmoother


@dataclass
class SimpleLandmark:
    x: float
    y: float
    z: float = 0.0
    visibility: float = 0.95
    presence: float = 0.95


def make_dummy_pose():
    return [SimpleLandmark(x=0.5, y=0.5, z=0.0, visibility=0.95, presence=0.95) for _ in range(33)]


FRAME_WIDTH = 720
FRAME_HEIGHT = 1280

JOINTS = [
    ("L-Elb", LEFT_ELBOW_JOINT, RIGHT_ELBOW_JOINT, True),
    ("R-Elb", RIGHT_ELBOW_JOINT, LEFT_ELBOW_JOINT, False),
    ("L-Hip", LEFT_HIP_JOINT, RIGHT_HIP_JOINT, True),
    ("R-Hip", RIGHT_HIP_JOINT, LEFT_HIP_JOINT, False),
    ("L-Knee", LEFT_KNEE_JOINT, RIGHT_KNEE_JOINT, True),
    ("R-Knee", RIGHT_KNEE_JOINT, LEFT_KNEE_JOINT, False),
]

scenarios = {}

# Scenario 1: Standing Neutral Pose
pose_standing = make_dummy_pose()
# Torso
pose_standing[11] = SimpleLandmark(x=0.60, y=0.25, z=0.0, visibility=0.98) # L-Sh
pose_standing[12] = SimpleLandmark(x=0.40, y=0.25, z=0.0, visibility=0.98) # R-Sh
pose_standing[23] = SimpleLandmark(x=0.58, y=0.50, z=0.0, visibility=0.97) # L-Hip
pose_standing[24] = SimpleLandmark(x=0.42, y=0.50, z=0.0, visibility=0.97) # R-Hip
# Arms
pose_standing[13] = SimpleLandmark(x=0.65, y=0.38, z=0.0, visibility=0.95) # L-Elb
pose_standing[14] = SimpleLandmark(x=0.35, y=0.38, z=0.0, visibility=0.95) # R-Elb
pose_standing[15] = SimpleLandmark(x=0.66, y=0.52, z=0.0, visibility=0.94) # L-Wr
pose_standing[16] = SimpleLandmark(x=0.34, y=0.52, z=0.0, visibility=0.94) # R-Wr
# Legs
pose_standing[25] = SimpleLandmark(x=0.57, y=0.72, z=0.0, visibility=0.96) # L-Kn
pose_standing[26] = SimpleLandmark(x=0.43, y=0.72, z=0.0, visibility=0.96) # R-Kn
pose_standing[27] = SimpleLandmark(x=0.57, y=0.92, z=0.0, visibility=0.95) # L-Ank
pose_standing[28] = SimpleLandmark(x=0.43, y=0.92, z=0.0, visibility=0.95) # R-Ank

# Scenario 2: Squat Bottom Pose (Knees and Hips flexed)
pose_squat = make_dummy_pose()
pose_squat[11] = SimpleLandmark(x=0.62, y=0.42, z=0.0, visibility=0.96) # L-Sh
pose_squat[12] = SimpleLandmark(x=0.38, y=0.42, z=0.0, visibility=0.96) # R-Sh
pose_squat[23] = SimpleLandmark(x=0.59, y=0.62, z=0.0, visibility=0.95) # L-Hip
pose_squat[24] = SimpleLandmark(x=0.41, y=0.62, z=0.0, visibility=0.95) # R-Hip
pose_squat[25] = SimpleLandmark(x=0.66, y=0.63, z=0.0, visibility=0.95) # L-Kn (forward)
pose_squat[26] = SimpleLandmark(x=0.34, y=0.63, z=0.0, visibility=0.95) # R-Kn (forward)
pose_squat[27] = SimpleLandmark(x=0.60, y=0.88, z=0.0, visibility=0.95) # L-Ank
pose_squat[28] = SimpleLandmark(x=0.40, y=0.88, z=0.0, visibility=0.95) # R-Ank
# Elbows forward
pose_squat[13] = SimpleLandmark(x=0.65, y=0.48, z=0.0, visibility=0.95)
pose_squat[14] = SimpleLandmark(x=0.35, y=0.48, z=0.0, visibility=0.95)
pose_squat[15] = SimpleLandmark(x=0.55, y=0.46, z=0.0, visibility=0.95)
pose_squat[16] = SimpleLandmark(x=0.45, y=0.46, z=0.0, visibility=0.95)

# Scenario 3: Side-Profile Pose (Left Side Occluded / Far Side)
pose_side = make_dummy_pose()
# Near side (Right) facing camera clearly:
pose_side[12] = SimpleLandmark(x=0.48, y=0.25, z=0.00, visibility=0.95) # R-Sh
pose_side[14] = SimpleLandmark(x=0.46, y=0.38, z=0.00, visibility=0.94) # R-Elb
pose_side[16] = SimpleLandmark(x=0.48, y=0.52, z=0.00, visibility=0.94) # R-Wr
pose_side[24] = SimpleLandmark(x=0.48, y=0.50, z=0.00, visibility=0.95) # R-Hip
pose_side[26] = SimpleLandmark(x=0.47, y=0.72, z=0.00, visibility=0.95) # R-Kn
pose_side[28] = SimpleLandmark(x=0.48, y=0.92, z=0.00, visibility=0.94) # R-Ank

# Far side (Left) collapsed in 2D behind torso, deeper Z, lower visibility:
pose_side[11] = SimpleLandmark(x=0.50, y=0.25, z=0.18, visibility=0.42) # L-Sh (low vis, collapsed prox)
pose_side[13] = SimpleLandmark(x=0.47, y=0.38, z=0.15, visibility=0.35) # L-Elb (low vis, overlap)
pose_side[15] = SimpleLandmark(x=0.49, y=0.52, z=0.15, visibility=0.30) # L-Wr
pose_side[23] = SimpleLandmark(x=0.50, y=0.50, z=0.16, visibility=0.45) # L-Hip
pose_side[25] = SimpleLandmark(x=0.48, y=0.72, z=0.14, visibility=0.40) # L-Kn
pose_side[27] = SimpleLandmark(x=0.49, y=0.92, z=0.14, visibility=0.38) # L-Ank

all_test_poses = {
    "standing": pose_standing,
    "squat_bottom": pose_squat,
    "side_view_occluded": pose_side,
}

test_data = {
    "frame_width": FRAME_WIDTH,
    "frame_height": FRAME_HEIGHT,
    "scenarios": {},
    "smoothing_sequence": [],
}

for name, pose in all_test_poses.items():
    scenario_res = {
        "landmarks": [{"x": lm.x, "y": lm.y, "z": lm.z, "visibility": lm.visibility, "presence": lm.presence} for lm in pose],
        "joints": {},
    }

    for key, joint_trip, opp_trip, align_right in JOINTS:
        joint_data = get_joint_angle(pose, joint_trip, FRAME_WIDTH, FRAME_HEIGHT, min_visibility=0.5)
        reliability = evaluate_joint_reliability(pose, joint_trip, opp_trip, FRAME_WIDTH, FRAME_HEIGHT, min_visibility=0.5)

        scenario_res["joints"][key] = {
            "has_data": joint_data is not None,
            "raw_angle": joint_data[0] if joint_data else None,
            "vertex_px": list(joint_data[1]) if joint_data else None,
            "is_reliable": reliability.is_reliable,
            "reasons": sorted(reliability.reasons),
            "proximal_dist_px": round(reliability.proximal_dist_px, 4),
            "vertex_dist_px": round(reliability.vertex_dist_px, 4),
            "upper_seg_px": round(reliability.upper_seg_px, 4),
            "lower_seg_px": round(reliability.lower_seg_px, 4),
        }

    test_data["scenarios"][name] = scenario_res

# Dynamic Smoothing Sequence (5 consecutive frames)
smoother = AngleSmoother(alpha=0.45)
raw_angles = [174.5, 152.0, 125.3, 98.7, 82.1]
seq_results = []
for raw in raw_angles:
    smoothed = smoother.update("L-Knee", raw)
    seq_results.append({
        "raw": raw,
        "smoothed": round(smoothed, 6),
    })

test_data["smoothing_sequence"] = seq_results

output_path = os.path.join(os.path.dirname(__file__), "expected_python_results.json")
with open(output_path, "w") as f:
    json.dump(test_data, f, indent=2)

print(f"Exported expected Python results to {output_path}")
print(f"Total scenarios: {len(test_data['scenarios'])}, sequence length: {len(seq_results)}")
