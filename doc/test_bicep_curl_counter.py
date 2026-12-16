"""
Unit tests for Python reference BicepCurlStageDetector and BicepCurlRepCounter
(STEP 6.1.2).
"""

import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bicep_curl_stage import (
    ArmSide,
    BicepCurlStage,
    BicepCurlStageDetector,
)
from bicep_curl_counter import (
    BicepCurlRepCounter,
    BicepCurlRepState,
)


def test_valid_single_and_multiple_reps():
    counter = BicepCurlRepCounter()
    for expected in range(1, 4):
        res = counter.update(BicepCurlStage.EXTENDED)
        assert res.is_ready
        assert not res.is_counting
        assert counter.update(BicepCurlStage.CURLING).is_counting
        assert counter.update(BicepCurlStage.CONTRACTED).is_counting
        assert counter.update(BicepCurlStage.LOWERING).is_counting
        done = counter.update(BicepCurlStage.EXTENDED)
        assert done.reps == expected
        assert done.rep_completed
        assert not done.is_counting


def test_partial_and_contracted_start_rejected():
    counter = BicepCurlRepCounter()
    # Starting in CONTRACTED does not count
    counter.update(BicepCurlStage.CONTRACTED)
    counter.update(BicepCurlStage.LOWERING)
    res = counter.update(BicepCurlStage.EXTENDED)
    assert res.reps == 0
    assert not res.rep_completed
    assert res.is_ready  # Now armed after reaching EXTENDED

    # Partial curl (reversing before CONTRACTED)
    counter.update(BicepCurlStage.CURLING)
    counter.update(BicepCurlStage.LOWERING)
    res2 = counter.update(BicepCurlStage.EXTENDED)
    assert res2.reps == 0
    assert not res2.rep_completed


def test_incomplete_lowering_and_skipped_stages_rejected():
    counter = BicepCurlRepCounter()
    counter.update(BicepCurlStage.EXTENDED)
    counter.update(BicepCurlStage.CURLING)
    counter.update(BicepCurlStage.CONTRACTED)
    counter.update(BicepCurlStage.LOWERING)
    # Re-curling before returning to EXTENDED aborts cycle
    aborted = counter.update(BicepCurlStage.CURLING)
    assert not aborted.is_counting
    assert not aborted.is_ready
    counter.update(BicepCurlStage.CONTRACTED)
    counter.update(BicepCurlStage.LOWERING)
    end = counter.update(BicepCurlStage.EXTENDED)
    assert end.reps == 0
    assert not end.rep_completed

    # Skipped CURLING (EXTENDED -> CONTRACTED)
    counter.update(BicepCurlStage.CONTRACTED)
    counter.update(BicepCurlStage.LOWERING)
    skipped = counter.update(BicepCurlStage.EXTENDED)
    assert skipped.reps == 0


def test_tracking_loss_and_arm_switch_abort_in_progress():
    counter = BicepCurlRepCounter(selected_arm=ArmSide.LEFT)
    for st in (
        BicepCurlStage.EXTENDED,
        BicepCurlStage.CURLING,
        BicepCurlStage.CONTRACTED,
        BicepCurlStage.LOWERING,
        BicepCurlStage.EXTENDED,
    ):
        counter.update(st)
    assert counter.reps == 1

    # Start rep 2, then lose tracking
    counter.update(BicepCurlStage.CURLING)
    lost = counter.update(BicepCurlStage.UNKNOWN)
    assert lost.reps == 1
    assert not lost.is_counting
    assert not lost.is_ready

    # Re-arm and start rep 2, then switch arm mid-rep
    counter.update(BicepCurlStage.EXTENDED)
    counter.update(BicepCurlStage.CURLING)
    counter.update(BicepCurlStage.CONTRACTED)
    changed = counter.set_selected_arm(ArmSide.RIGHT)
    assert changed
    assert counter.reps == 1
    assert counter.rep_state == BicepCurlRepState.IDLE
    assert not counter.is_ready


def test_detector_arm_isolation_and_timestamps():
    detector = BicepCurlStageDetector(selected_arm=ArmSide.LEFT)
    counter = BicepCurlRepCounter(selected_arm=ArmSide.LEFT)

    # Hold EXTENDED with right arm missing (None) -> still works for LEFT
    t = 0.0
    for _ in range(4):
        sr = detector.update(165.0, None, t)
        counter.update(sr)
        t += 0.05
    assert detector.stage == BicepCurlStage.EXTENDED

    # Duplicate timestamp does not advance or break
    dup = detector.update(165.0, None, t - 0.05)
    assert dup.timestamp_discontinuity == "duplicate"
    assert dup.stage == BicepCurlStage.EXTENDED

    # NaN on selected arm while opposite arm is valid -> must NOT fall back
    nan_res = detector.update(math.nan, 165.0, t)
    assert nan_res.stage == BicepCurlStage.UNKNOWN
    assert nan_res.active_elbow_angle is None
    assert nan_res.right_elbow_angle == 165.0

    # Excessive timestamp gap resets stage to UNKNOWN
    t = 1.0
    for _ in range(4):
        detector.update(165.0, 165.0, t)
        t += 0.05
    assert detector.stage == BicepCurlStage.EXTENDED
    gap = detector.update(130.0, 165.0, t + 1.0)
    assert gap.stage == BicepCurlStage.UNKNOWN
    assert gap.timestamp_discontinuity == "gap_reset"

    # Out-of-order timestamp resets stage to UNKNOWN
    ooo = detector.update(165.0, 165.0, t + 0.5)
    assert ooo.stage == BicepCurlStage.UNKNOWN
    assert ooo.timestamp_discontinuity == "out_of_order"


if __name__ == "__main__":
    test_valid_single_and_multiple_reps()
    test_partial_and_contracted_start_rejected()
    test_incomplete_lowering_and_skipped_stages_rejected()
    test_tracking_loss_and_arm_switch_abort_in_progress()
    test_detector_arm_isolation_and_timestamps()
    print("ALL BICEP CURL PYTHON REFERENCE TESTS PASSED!")
