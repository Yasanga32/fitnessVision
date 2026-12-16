"""
Unit tests for Python reference PushUpStageDetector and PushUpRepCounter
(STEP 6.1.3).
"""

import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from push_up_stage import (
    BodySide,
    PushUpEligibilityStatus,
    PushUpStage,
    PushUpStageDetector,
)
from push_up_counter import (
    PushUpRepCounter,
    PushUpRepState,
)


def test_complete_single_and_multiple_push_ups():
    counter = PushUpRepCounter()
    for expected in range(1, 4):
        top = counter.update(PushUpStage.TOP)
        assert top.is_ready
        assert not top.is_counting
        assert counter.update(PushUpStage.DESCENDING).is_counting
        assert counter.update(PushUpStage.BOTTOM).is_counting
        assert counter.update(PushUpStage.ASCENDING).is_counting
        done = counter.update(PushUpStage.TOP)
        assert done.reps == expected
        assert done.rep_completed
        assert not done.is_counting


def test_partial_bottom_start_and_incomplete_ascent_rejected():
    counter = PushUpRepCounter()
    # Starting at BOTTOM does not count
    counter.update(PushUpStage.BOTTOM)
    counter.update(PushUpStage.ASCENDING)
    res = counter.update(PushUpStage.TOP)
    assert res.reps == 0
    assert not res.rep_completed
    assert res.is_ready

    # Partial push-up (reversing before BOTTOM)
    counter.update(PushUpStage.DESCENDING)
    counter.update(PushUpStage.ASCENDING)
    res2 = counter.update(PushUpStage.TOP)
    assert res2.reps == 0
    assert not res2.rep_completed

    # Incomplete ascent (re-descending before returning to TOP)
    counter.update(PushUpStage.DESCENDING)
    counter.update(PushUpStage.BOTTOM)
    counter.update(PushUpStage.ASCENDING)
    aborted = counter.update(PushUpStage.DESCENDING)
    assert not aborted.is_counting
    assert not aborted.is_ready
    counter.update(PushUpStage.BOTTOM)
    counter.update(PushUpStage.ASCENDING)
    res3 = counter.update(PushUpStage.TOP)
    assert res3.reps == 0
    assert not res3.rep_completed


def test_skipped_stages_rejected():
    counter = PushUpRepCounter()
    counter.update(PushUpStage.TOP)
    counter.update(PushUpStage.BOTTOM)
    counter.update(PushUpStage.ASCENDING)
    assert counter.update(PushUpStage.TOP).reps == 0


def test_eligibility_loss_and_side_switch_abort_incomplete_rep():
    detector = PushUpStageDetector(selected_side=BodySide.LEFT)
    counter = PushUpRepCounter(selected_side=BodySide.LEFT)

    # Complete 1 valid push-up
    t = 0.0
    dt = 1.0 / 30.0
    for angle in (
        [165.0] * 6
        + [150.0, 138.0, 126.0, 114.0, 102.0, 90.0]
        + [86.0] * 5
        + [100.0, 114.0, 128.0, 142.0, 156.0]
        + [165.0] * 6
    ):
        sr = detector.update(angle, None, t, PushUpEligibilityStatus.ELIGIBLE)
        counter.update(sr)
        t += dt
    assert counter.reps == 1

    # Start rep 2 descent, then lose position eligibility (e.g. standing up)
    for angle in [142.0, 132.0, 122.0, 115.0]:
        sr = detector.update(angle, None, t, PushUpEligibilityStatus.ELIGIBLE)
        counter.update(sr)
        t += dt
    assert counter.is_counting

    inelig_sr = detector.update(
        88.0, None, t, PushUpEligibilityStatus.NOT_ELIGIBLE
    )
    inelig_cr = counter.update(inelig_sr)
    assert inelig_sr.stage == PushUpStage.UNKNOWN
    assert not inelig_sr.is_position_eligible
    assert inelig_cr.reps == 1
    assert not inelig_cr.is_counting
    assert not inelig_cr.is_ready

    # Re-establish TOP, start rep 2, then switch side mid-rep
    t += dt
    for angle in [165.0] * 6 + [140.0, 130.0, 120.0, 112.0]:
        counter.update(
            detector.update(angle, 165.0, t, PushUpEligibilityStatus.ELIGIBLE)
        )
        t += dt
    assert counter.is_counting
    assert detector.set_selected_side(BodySide.RIGHT)
    assert counter.set_selected_side(BodySide.RIGHT)
    assert counter.reps == 1
    assert counter.rep_state == PushUpRepState.IDLE
    assert not counter.is_ready


def test_timestamp_anomalies_and_invalid_inputs():
    detector = PushUpStageDetector(selected_side=BodySide.LEFT)
    t = 0.0
    for _ in range(5):
        detector.update(166.0, None, t, PushUpEligibilityStatus.ELIGIBLE)
        t += 0.04
    assert detector.stage == PushUpStage.TOP

    # Duplicate timestamp
    dup = detector.update(166.0, None, t - 0.04, PushUpEligibilityStatus.ELIGIBLE)
    assert dup.timestamp_discontinuity == "duplicate"
    assert dup.stage == PushUpStage.TOP

    # NaN on selected side while right side is valid -> must NOT fall back
    nan_res = detector.update(
        math.nan, 166.0, t, PushUpEligibilityStatus.ELIGIBLE
    )
    assert nan_res.stage == PushUpStage.UNKNOWN
    assert nan_res.active_elbow_angle is None
    assert nan_res.right_elbow_angle == 166.0

    # Excessive frame gap
    t = 2.0
    for _ in range(5):
        detector.update(166.0, None, t, PushUpEligibilityStatus.ELIGIBLE)
        t += 0.04
    assert detector.stage == PushUpStage.TOP
    gap = detector.update(
        130.0, None, t + 0.80, PushUpEligibilityStatus.ELIGIBLE
    )
    assert gap.stage == PushUpStage.UNKNOWN
    assert gap.timestamp_discontinuity == "gap_reset"

    # Out-of-order timestamp
    ooo = detector.update(
        166.0, None, t + 0.30, PushUpEligibilityStatus.ELIGIBLE
    )
    assert ooo.stage == PushUpStage.UNKNOWN
    assert ooo.timestamp_discontinuity == "out_of_order"


if __name__ == "__main__":
    test_complete_single_and_multiple_push_ups()
    test_partial_bottom_start_and_incomplete_ascent_rejected()
    test_skipped_stages_rejected()
    test_eligibility_loss_and_side_switch_abort_incomplete_rep()
    test_timestamp_anomalies_and_invalid_inputs()
    print("ALL PUSH-UP PYTHON REFERENCE TESTS PASSED!")
