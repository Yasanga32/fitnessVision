"""
Cross-Platform Squat Verification Test Generator.
Runs Python `SquatStageDetector` and `SquatRepCounter` over realistic,
time-stamped squat movement sequences and exports results to JSON.
"""

import json
import os
import sys

# Ensure `doc` directory is in sys.path
DOC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "doc"))
sys.path.insert(0, DOC_DIR)

from squat_stage import SquatStageDetector
from squat_counter import SquatRepCounter


def generate_frames():
    frames = []
    t = 0.0
    dt = 0.03333333333333333  # 30 FPS (~33.3ms)

    def add_segment(start_knee, end_knee, start_hip, end_hip, duration_sec, side_mode="both"):
        nonlocal t
        steps = max(1, int(round(duration_sec / dt)))
        for i in range(steps):
            frac = i / float(steps)
            k = start_knee + frac * (end_knee - start_knee)
            h = start_hip + frac * (end_hip - start_hip)

            if side_mode == "both":
                lk, rk, lh, rh = k, k, h, h
            elif side_mode == "left_only":
                lk, rk, lh, rh = k, None, h, None
            elif side_mode == "none":
                lk, rk, lh, rh = None, None, None, None

            frames.append({
                "timestamp_sec": round(t, 4),
                "left_knee": lk,
                "right_knee": rk,
                "left_hip": lh,
                "right_hip": rh,
            })
            t += dt

    # === SEQUENCE 1: Two Complete Consecutive Squats ===
    # 1. Initial Standing (0.5s)
    add_segment(172.0, 172.0, 168.0, 168.0, 0.5)
    # 2. Rep 1 Descent (0.8s) -> drops to bottom (102° knee, 112° hip)
    add_segment(172.0, 102.0, 168.0, 112.0, 0.8)
    # 3. Rep 1 Bottom Pause (0.3s)
    add_segment(102.0, 100.0, 112.0, 110.0, 0.3)
    # 4. Rep 1 Ascent (0.8s) -> rises to standing (172° knee, 168° hip)
    add_segment(100.0, 172.0, 110.0, 168.0, 0.8)
    # 5. Standing Pause between reps (0.5s) -> completes Rep 1
    add_segment(172.0, 172.0, 168.0, 168.0, 0.5)

    # 6. Rep 2 Descent (0.7s) -> drops to bottom
    add_segment(172.0, 98.0, 168.0, 108.0, 0.7)
    # 7. Rep 2 Bottom Pause (0.25s)
    add_segment(98.0, 98.0, 108.0, 108.0, 0.25)
    # 8. Rep 2 Ascent (0.75s) -> rises to standing
    add_segment(98.0, 172.0, 108.0, 168.0, 0.75)
    # 9. Standing Pause (0.4s) -> completes Rep 2
    add_segment(172.0, 172.0, 168.0, 168.0, 0.4)

    # === SEQUENCE 2: Partial Squat (Reverse before bottom) ===
    # Descend to knee 130°, hip 140° (did NOT reach bottom thresholds 115°/125°)
    add_segment(172.0, 130.0, 168.0, 140.0, 0.6)
    # Reverses up to standing without reaching bottom
    add_segment(130.0, 172.0, 140.0, 168.0, 0.6)
    add_segment(172.0, 172.0, 168.0, 168.0, 0.4)

    # === SEQUENCE 3: Tracking Loss Interruption Mid-Rep ===
    # Descends into bottom
    add_segment(172.0, 105.0, 168.0, 115.0, 0.6)
    # Tracking lost for 0.4s
    add_segment(0, 0, 0, 0, 0.4, side_mode="none")
    # Resumes standing
    add_segment(172.0, 172.0, 168.0, 168.0, 0.5)

    # === SEQUENCE 4: Single-Side Tracking (Left side only, e.g. Side Profile) ===
    # Full clean squat using left leg only
    add_segment(172.0, 102.0, 168.0, 112.0, 0.7, side_mode="left_only")
    add_segment(102.0, 102.0, 112.0, 112.0, 0.25, side_mode="left_only")
    add_segment(102.0, 172.0, 112.0, 168.0, 0.75, side_mode="left_only")
    add_segment(172.0, 172.0, 168.0, 168.0, 0.4, side_mode="left_only")

    return frames


input_frames = generate_frames()

detector = SquatStageDetector()
counter = SquatRepCounter()

results = []

for f in input_frames:
    t = f["timestamp_sec"]
    lk = f["left_knee"]
    rk = f["right_knee"]
    lh = f["left_hip"]
    rh = f["right_hip"]

    stage_res = detector.update(lk, rk, lh, rh, t)
    counter_res = counter.update(stage_res)

    results.append({
        "input": f,
        "expected": {
            "stage": stage_res.stage.value,
            "knee_angle": round(stage_res.knee_angle, 4) if stage_res.knee_angle is not None else None,
            "hip_angle": round(stage_res.hip_angle, 4) if stage_res.hip_angle is not None else None,
            "knee_velocity": round(stage_res.knee_velocity, 4),
            "hip_velocity": round(stage_res.hip_velocity, 4),
            "source": stage_res.source,
            "reps": counter_res.reps,
            "is_counting": counter_res.is_counting,
            "rep_completed": counter_res.rep_completed,
        }
    })

out_path = os.path.join(os.path.dirname(__file__), "expected_squat_results.json")
with open(out_path, "w") as fp:
    json.dump(results, fp, indent=2)

print(f"Generated {len(results)} timestamped test frames in {out_path}")
print(f"Final Rep Count: {counter.reps}")
