"""
Cross-Platform Push-Up Verification Test Generator (STEP 6.1.3).

Runs Python reference `PushUpStageDetector` and `PushUpRepCounter` across
deterministic movement, position-eligibility gating, and lifecycle scenarios,
verifies independently specified ground-truth repetition counts, and exports
frame-by-frame expectations to `mobile/__tests__/expected_push_up_results.json`.
"""

import json
import math
import os
import sys

DOC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "doc"))
sys.path.insert(0, DOC_DIR)

from push_up_stage import (
    BodySide,
    PushUpEligibilityStatus,
    PushUpStageDetector,
)
from push_up_counter import PushUpRepCounter


def build_scenarios():
    dt = 1.0 / 30.0  # 30 FPS

    def interp_frames(
        t0,
        a0,
        a1,
        duration_sec,
        side="LEFT",
        other_angle=166.0,
        eligibility="ELIGIBLE",
    ):
        steps = max(1, int(round(duration_sec / dt)))
        frames = []
        t = t0
        for i in range(steps):
            frac = (i + 1) / float(steps)
            ang = round(a0 + frac * (a1 - a0), 4)
            if side == "LEFT":
                l_ang, r_ang = ang, other_angle
            else:
                l_ang, r_ang = other_angle, ang
            frames.append(
                {
                    "action": "update",
                    "timestamp_sec": round(t, 4),
                    "left_elbow": l_ang,
                    "right_elbow": r_ang,
                    "position_eligibility": eligibility,
                }
            )
            t += dt
        return frames, t

    scenarios = {}

    # Scenario 1: Left side — 3 independently expected valid reps across mixed
    # speeds, interleaved with partial rep, standing elbow flexion (NOT_ELIGIBLE),
    # mid-rep eligibility drop, incomplete ascent, and tracking loss.
    f1 = []
    t = 0.0

    # Standing elbow flexion (NOT_ELIGIBLE) -> 0 reps despite full 166->85->166 elbow arc!
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "LEFT", None, "NOT_ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 85.0, 0.55, "LEFT", None, "NOT_ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 85.0, 85.0, 0.20, "LEFT", None, "NOT_ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 85.0, 166.0, 0.55, "LEFT", None, "NOT_ELIGIBLE")
    f1.extend(seg)

    # Valid Rep 1 (normal speed, right side occluded = None) -> reps becomes 1
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 86.0, 0.65, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 86.0, 86.0, 0.20, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 86.0, 166.0, 0.65, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)

    # Partial push-up (only descends to 118 deg > 95 deg) -> reps remains 1
    seg, t = interp_frames(t, 166.0, 118.0, 0.45, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 118.0, 166.0, 0.45, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)

    # Incomplete ascent (bottom 86 -> 125 -> 86 -> 166) -> reps remains 1
    seg, t = interp_frames(t, 166.0, 86.0, 0.55, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 86.0, 86.0, 0.20, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 86.0, 125.0, 0.40, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 125.0, 86.0, 0.40, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 86.0, 86.0, 0.20, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 86.0, 166.0, 0.55, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)

    # Mid-rep position eligibility drop (CANNOT_ASSESS at bottom) -> aborts rep, reps remains 1
    seg, t = interp_frames(t, 166.0, 88.0, 0.55, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 88.0, 88.0, 0.15, "LEFT", 165.0, "CANNOT_ASSESS")
    f1.extend(seg)
    seg, t = interp_frames(t, 88.0, 166.0, 0.55, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)

    # Valid Rep 2 (slow controlled tempo) -> reps becomes 2
    seg, t = interp_frames(t, 166.0, 88.0, 1.80, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 88.0, 88.0, 0.25, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 88.0, 166.0, 1.80, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "LEFT", 165.0, "ELIGIBLE")
    f1.extend(seg)

    # Valid Rep 3 (fast tempo) -> reps becomes 3
    seg, t = interp_frames(t, 166.0, 85.0, 0.36, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 85.0, 85.0, 0.17, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 85.0, 166.0, 0.36, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "LEFT", None, "ELIGIBLE")
    f1.extend(seg)

    scenarios["left_side_push_up_workout"] = {
        "initial_side": "LEFT",
        "independent_expected_final_reps": 3,
        "events": f1,
    }

    # Scenario 2: Right side, bottom start, mid-rep side switch, duplicate/gap/out-of-order
    # timestamps, NaN/Inf inputs, and explicit reset -> independent expected pre-reset reps=2, final=0
    f2 = []
    t = 0.0

    # Start at BOTTOM -> ascend to TOP -> 0 reps!
    seg, t = interp_frames(t, 86.0, 86.0, 0.25, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 86.0, 166.0, 0.55, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.25, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)

    # Valid RIGHT side Rep 1 -> reps becomes 1
    seg, t = interp_frames(t, 166.0, 86.0, 0.55, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 86.0, 86.0, 0.20, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 86.0, 166.0, 0.55, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "RIGHT", None, "ELIGIBLE")
    f2.extend(seg)

    # Duplicate timestamp on TOP -> must not duplicate rep
    f2.append(
        {
            "action": "update",
            "timestamp_sec": f2[-1]["timestamp_sec"],
            "left_elbow": None,
            "right_elbow": 166.0,
            "position_eligibility": "ELIGIBLE",
        }
    )

    # Start rep 2 on RIGHT, switch side to LEFT mid-descent -> aborts incomplete rep, preserves reps=1
    seg, t = interp_frames(t, 166.0, 118.0, 0.40, "RIGHT", 166.0, "ELIGIBLE")
    f2.extend(seg)
    f2.append({"action": "set_side", "side": "LEFT"})

    # Complete valid LEFT side Rep -> reps becomes 2
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "LEFT", 118.0, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 86.0, 0.55, "LEFT", 118.0, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 86.0, 86.0, 0.20, "LEFT", 118.0, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 86.0, 166.0, 0.55, "LEFT", 118.0, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "LEFT", 118.0, "ELIGIBLE")
    f2.extend(seg)

    # Start descending, then +1.1s frame gap -> aborts rep, reps stays 2
    seg, t = interp_frames(t, 166.0, 115.0, 0.35, "LEFT", None, "ELIGIBLE")
    f2.extend(seg)
    t += 1.10
    seg, t = interp_frames(t, 86.0, 86.0, 0.20, "LEFT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 86.0, 166.0, 0.55, "LEFT", None, "ELIGIBLE")
    f2.extend(seg)
    seg, t = interp_frames(t, 166.0, 166.0, 0.20, "LEFT", None, "ELIGIBLE")
    f2.extend(seg)

    # Out-of-order timestamp + NaN + Infinity
    f2.append(
        {
            "action": "update",
            "timestamp_sec": round(t - 0.40, 4),
            "left_elbow": 166.0,
            "right_elbow": None,
            "position_eligibility": "ELIGIBLE",
        }
    )
    f2.append(
        {
            "action": "update",
            "timestamp_sec": round(t + 0.10, 4),
            "left_elbow": "NaN",
            "right_elbow": 166.0,
            "position_eligibility": "ELIGIBLE",
        }
    )
    f2.append(
        {
            "action": "update",
            "timestamp_sec": round(t + 0.20, 4),
            "left_elbow": "Infinity",
            "right_elbow": 166.0,
            "position_eligibility": "ELIGIBLE",
        }
    )

    # Explicit reset -> reps becomes 0
    f2.append({"action": "reset"})
    seg, t = interp_frames(t + 0.30, 166.0, 166.0, 0.20, "LEFT", None, "ELIGIBLE")
    f2.extend(seg)

    scenarios["push_up_lifecycle_and_anomalies"] = {
        "initial_side": "RIGHT",
        "independent_expected_pre_reset_reps": 2,
        "independent_expected_final_reps": 0,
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
        init_side = BodySide(spec["initial_side"])
        detector = PushUpStageDetector(selected_side=init_side)
        counter = PushUpRepCounter(selected_side=init_side)
        records = []
        pre_reset_reps = None

        for ev in spec["events"]:
            act = ev["action"]
            if act == "set_side":
                side = BodySide(ev["side"])
                d_changed = detector.set_selected_side(side)
                c_changed = counter.set_selected_side(side)
                records.append(
                    {
                        "input": ev,
                        "expected": {
                            "detector_changed": d_changed,
                            "counter_changed": c_changed,
                            "selected_side": detector.selected_side.value,
                            "stage": detector.stage.value,
                            "reps": counter.reps,
                            "rep_state": counter.rep_state.value,
                            "is_counting": counter.is_counting,
                            "is_ready": counter.is_ready,
                        },
                    }
                )
            elif act == "reset":
                pre_reset_reps = counter.reps
                detector.reset()
                counter.reset()
                records.append(
                    {
                        "input": ev,
                        "expected": {
                            "selected_side": detector.selected_side.value,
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
                elig = PushUpEligibilityStatus(ev["position_eligibility"])

                sr = detector.update(l_val, r_val, ts, elig)
                cr = counter.update(sr)

                records.append(
                    {
                        "input": ev,
                        "expected": {
                            "stage": sr.stage.value,
                            "selected_side": sr.selected_side.value,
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
                            "position_eligibility": sr.position_eligibility.value,
                            "is_position_eligible": sr.is_position_eligible,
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

        # Verify independent ground-truth repetition counts
        if "independent_expected_pre_reset_reps" in spec:
            assert (
                pre_reset_reps == spec["independent_expected_pre_reset_reps"]
            ), f"{name}: pre-reset reps {pre_reset_reps} != {spec['independent_expected_pre_reset_reps']}"
        assert (
            counter.reps == spec["independent_expected_final_reps"]
        ), f"{name}: final reps {counter.reps} != {spec['independent_expected_final_reps']}"

        output[name] = {
            "initial_side": spec["initial_side"],
            "independent_expected_pre_reset_reps": spec.get(
                "independent_expected_pre_reset_reps"
            ),
            "independent_expected_final_reps": spec[
                "independent_expected_final_reps"
            ],
            "total_events": len(records),
            "records": records,
        }
        print(
            f"Generated {name}: {len(records)} events "
            f"(independent expected final reps={counter.reps} VERIFIED)"
        )

    out_path = os.path.join(
        os.path.dirname(__file__), "expected_push_up_results.json"
    )
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)
    print(f"Saved fixture -> {out_path}")


if __name__ == "__main__":
    run_generator()
