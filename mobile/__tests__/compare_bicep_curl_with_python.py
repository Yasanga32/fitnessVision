"""
Cross-Platform Bicep Curl Verification Test Generator (STEP 6.1.2).

Runs Python reference `BicepCurlStageDetector` and `BicepCurlRepCounter` across
deterministic movement and edge-case scenarios (complete reps, partial curls,
contracted starts, incomplete lowering, slow/fast speed, boundary noise,
tracking loss & recovery, non-selected arm occlusion, duplicate/gap/out-of-order
timestamps, mid-rep arm switch, and explicit reset) and exports expected frame
outputs to `mobile/__tests__/expected_bicep_curl_results.json`.
"""

import json
import math
import os
import sys

DOC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "doc"))
sys.path.insert(0, DOC_DIR)

from bicep_curl_stage import ArmSide, BicepCurlStageDetector
from bicep_curl_counter import BicepCurlRepCounter


def build_scenarios():
    dt = 1.0 / 30.0  # 30 FPS (~33.333ms)

    def interp_frames(t0, a0, a1, duration_sec, arm="LEFT", other_angle=168.0):
        steps = max(1, int(round(duration_sec / dt)))
        frames = []
        t = t0
        for i in range(steps):
            frac = (i + 1) / float(steps)
            ang = round(a0 + frac * (a1 - a0), 4)
            if arm == "LEFT":
                l_ang, r_ang = ang, other_angle
            else:
                l_ang, r_ang = other_angle, ang
            frames.append(
                {
                    "action": "update",
                    "timestamp_sec": round(t, 4),
                    "left_elbow": l_ang,
                    "right_elbow": r_ang,
                }
            )
            t += dt
        return frames, t

    scenarios = {}

    # Scenario 1: Left arm — 2 valid reps, partial curl, incomplete lowering, tracking loss, recovery rep 3
    f1 = []
    t = 0.0
    # Rep 1 (normal speed, right arm occluded = None)
    seg, t = interp_frames(t, 168.0, 168.0, 0.25, "LEFT", None)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 45.0, 0.80, "LEFT", None)
    f1.extend(seg)
    seg, t = interp_frames(t, 45.0, 45.0, 0.20, "LEFT", None)
    f1.extend(seg)
    seg, t = interp_frames(t, 45.0, 168.0, 0.80, "LEFT", None)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.25, "LEFT", None)
    f1.extend(seg)

    # Partial curl (only to 92 deg, then back down -> must NOT count)
    seg, t = interp_frames(t, 168.0, 92.0, 0.50, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 92.0, 168.0, 0.50, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.20, "LEFT", 165.0)
    f1.extend(seg)

    # Incomplete lowering (up to 46 deg, down to 105 deg, back up to 46 deg, then down to 168 -> 0 count)
    seg, t = interp_frames(t, 168.0, 46.0, 0.65, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 46.0, 46.0, 0.20, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 46.0, 105.0, 0.45, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 105.0, 46.0, 0.45, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 46.0, 46.0, 0.20, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 46.0, 168.0, 0.65, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.25, "LEFT", 165.0)
    f1.extend(seg)

    # Rep 2 (slow controlled movement)
    seg, t = interp_frames(t, 168.0, 48.0, 2.20, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 48.0, 48.0, 0.25, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 48.0, 168.0, 2.20, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.25, "LEFT", 165.0)
    f1.extend(seg)

    # Mid-curl tracking loss on selected arm (right arm still visible -> NO auto-switch!)
    seg, t = interp_frames(t, 168.0, 100.0, 0.40, "LEFT", 165.0)
    f1.extend(seg)
    for _ in range(5):
        f1.append(
            {
                "action": "update",
                "timestamp_sec": round(t, 4),
                "left_elbow": None,
                "right_elbow": 45.0,
            }
        )
        t += dt

    # Recovery + Rep 3 (fast movement)
    seg, t = interp_frames(t, 168.0, 168.0, 0.20, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 44.0, 0.40, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 44.0, 44.0, 0.17, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 44.0, 168.0, 0.40, "LEFT", 165.0)
    f1.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.20, "LEFT", 165.0)
    f1.extend(seg)

    scenarios["left_arm_workout_sequence"] = {
        "initial_arm": "LEFT",
        "events": f1,
    }

    # Scenario 2: Right arm, contracted start, arm switch mid-rep, timestamp anomalies & reset
    f2 = []
    t = 0.0
    # Start in CONTRACTED -> lower to EXTENDED -> 0 reps!
    seg, t = interp_frames(t, 44.0, 44.0, 0.25, "RIGHT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 44.0, 166.0, 0.70, "RIGHT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "RIGHT", None)
    f2.extend(seg)

    # Complete 1 valid RIGHT arm rep
    seg, t = interp_frames(t, 166.0, 46.0, 0.70, "RIGHT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 46.0, 46.0, 0.20, "RIGHT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 46.0, 166.0, 0.70, "RIGHT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "RIGHT", None)
    f2.extend(seg)

    # Duplicate timestamp on completion posture -> must not duplicate count
    last_ts = f2[-1]["timestamp_sec"]
    f2.append(
        {
            "action": "update",
            "timestamp_sec": last_ts,
            "left_elbow": None,
            "right_elbow": 166.0,
        }
    )

    # Start rep 2 on RIGHT, then switch selected arm to LEFT mid-rep -> aborts rep 2, preserves rep=1
    seg, t = interp_frames(t, 166.0, 95.0, 0.45, "RIGHT", 168.0)
    f2.extend(seg)
    f2.append({"action": "set_arm", "arm": "LEFT"})

    # Complete 1 valid LEFT arm rep -> total reps becomes 2
    seg, t = interp_frames(t, 168.0, 168.0, 0.20, "LEFT", 95.0)
    f2.extend(seg)
    seg, t = interp_frames(t, 168.0, 48.0, 0.65, "LEFT", 95.0)
    f2.extend(seg)
    seg, t = interp_frames(t, 48.0, 48.0, 0.20, "LEFT", 95.0)
    f2.extend(seg)
    seg, t = interp_frames(t, 48.0, 168.0, 0.65, "LEFT", 95.0)
    f2.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.20, "LEFT", 95.0)
    f2.extend(seg)

    # Start curling, then excessive timestamp gap (+1.2s) -> aborts cycle!
    seg, t = interp_frames(t, 168.0, 100.0, 0.40, "LEFT", None)
    f2.extend(seg)
    t += 1.20
    seg, t = interp_frames(t, 48.0, 48.0, 0.20, "LEFT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 48.0, 168.0, 0.65, "LEFT", None)
    f2.extend(seg)
    seg, t = interp_frames(t, 168.0, 168.0, 0.20, "LEFT", None)
    f2.extend(seg)

    # Out-of-order timestamp -> resets stage to UNKNOWN
    f2.append(
        {
            "action": "update",
            "timestamp_sec": round(t - 0.50, 4),
            "left_elbow": 168.0,
            "right_elbow": None,
        }
    )

    # Invalid angle tags (NaN / Inf) encoded as special strings for JSON portability
    f2.append(
        {
            "action": "update",
            "timestamp_sec": round(t + 0.10, 4),
            "left_elbow": "NaN",
            "right_elbow": 165.0,
        }
    )
    f2.append(
        {
            "action": "update",
            "timestamp_sec": round(t + 0.20, 4),
            "left_elbow": "Infinity",
            "right_elbow": 165.0,
        }
    )

    # Explicit reset clears reps to 0
    f2.append({"action": "reset"})
    seg, t = interp_frames(t + 0.30, 168.0, 168.0, 0.20, "LEFT", None)
    f2.extend(seg)

    scenarios["lifecycle_and_anomaly_sequence"] = {
        "initial_arm": "RIGHT",
        "events": f2,
    }

    return scenarios


def decode_num(val):
    if val == "NaN":
        return math.nan
    if val == "Infinity":
        return math.inf
    if val == "-Infinity":
        return -math.inf
    return val


def run_generator():
    scenarios = build_scenarios()
    output = {}

    for name, spec in scenarios.items():
        init_arm = ArmSide(spec["initial_arm"])
        detector = BicepCurlStageDetector(selected_arm=init_arm)
        counter = BicepCurlRepCounter(selected_arm=init_arm)
        records = []

        for ev in spec["events"]:
            act = ev["action"]
            if act == "set_arm":
                arm = ArmSide(ev["arm"])
                d_changed = detector.set_selected_arm(arm)
                c_changed = counter.set_selected_arm(arm)
                records.append(
                    {
                        "input": ev,
                        "expected": {
                            "detector_changed": d_changed,
                            "counter_changed": c_changed,
                            "selected_arm": detector.selected_arm.value,
                            "stage": detector.stage.value,
                            "reps": counter.reps,
                            "rep_state": counter.rep_state.value,
                            "is_counting": counter.is_counting,
                            "is_ready": counter.is_ready,
                        },
                    }
                )
            elif act == "reset":
                detector.reset()
                counter.reset()
                records.append(
                    {
                        "input": ev,
                        "expected": {
                            "selected_arm": detector.selected_arm.value,
                            "stage": detector.stage.value,
                            "reps": counter.reps,
                            "rep_state": counter.rep_state.value,
                            "is_counting": counter.is_counting,
                            "is_ready": counter.is_ready,
                        },
                    }
                )
            else:
                l_val = decode_num(ev["left_elbow"])
                r_val = decode_num(ev["right_elbow"])
                ts = decode_num(ev["timestamp_sec"])

                sr = detector.update(l_val, r_val, ts)
                cr = counter.update(sr)

                records.append(
                    {
                        "input": ev,
                        "expected": {
                            "stage": sr.stage.value,
                            "selected_arm": sr.selected_arm.value,
                            "active_elbow_angle": (
                                round(sr.active_elbow_angle, 6)
                                if sr.active_elbow_angle is not None
                                else None
                            ),
                            "left_elbow_angle": (
                                round(sr.left_elbow_angle, 6)
                                if sr.left_elbow_angle is not None
                                else None
                            ),
                            "right_elbow_angle": (
                                round(sr.right_elbow_angle, 6)
                                if sr.right_elbow_angle is not None
                                else None
                            ),
                            "elbow_velocity": round(sr.elbow_velocity, 6),
                            "source": sr.source,
                            "is_timestamp_valid": sr.is_timestamp_valid,
                            "timestamp_discontinuity": sr.timestamp_discontinuity,
                            "reps": cr.reps,
                            "rep_state": cr.rep_state.value,
                            "is_counting": cr.is_counting,
                            "is_ready": cr.is_ready,
                            "rep_completed": cr.rep_completed,
                        },
                    }
                )

        output[name] = {
            "initial_arm": spec["initial_arm"],
            "total_events": len(records),
            "final_reps": counter.reps,
            "records": records,
        }
        print(
            f"Generated {name}: {len(records)} events (final reps={counter.reps})"
        )

    out_path = os.path.join(
        os.path.dirname(__file__), "expected_bicep_curl_results.json"
    )
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)
    print(f"Saved fixture -> {out_path}")


if __name__ == "__main__":
    run_generator()
