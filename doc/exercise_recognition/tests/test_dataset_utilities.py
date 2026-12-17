"""
Standard-library unit tests for doc/exercise_recognition dataset utilities (STEP 6.2.1).
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from inspect_dataset import inspect_recordings  # noqa: E402
from split_dataset import plan_subject_separated_splits  # noqa: E402
from validate_dataset import validate_dataset, validate_recording  # noqa: E402


def make_rec(
    rec_id: str,
    pid: str,
    label: str = "squat",
    *,
    is_synthetic: bool = False,
    corrupt_ts: bool = False,
) -> dict:
    frames = []
    for i in range(5):
        ts = 50 if (corrupt_ts and i == 3) else i * 67
        frames.append(
            {
                "frameIndex": i,
                "timestampMs": ts,
                "frameWidth": 720,
                "frameHeight": 1280,
                "trackingStatus": "TRACKING",
                "landmarks": [
                    {"index": 0, "x": 0.5, "y": 0.3, "z": 0.0, "visibility": 0.9, "presence": 0.9}
                ],
                "jointAngles": [],
            }
        )
    return {
        "schemaVersion": "1.0.0",
        "recordingId": rec_id,
        "participantId": pid,
        "sessionId": f"S_{pid}",
        "label": label,
        "exerciseVariant": "bodyweight_squat",
        "isSynthetic": is_synthetic,
        "frames": frames,
        "qualityReport": {"isCorrupted": corrupt_ts, "isUsableForResearch": not corrupt_ts},
    }


def run_tests() -> None:
    # 1. Valid recording passes
    r1 = make_rec("rec_1", "P001", "squat")
    ok, errs = validate_recording(r1)
    assert ok and len(errs) == 0, f"Expected valid recording, got {errs}"

    # 2. Corrupt timestamp rejected
    r_bad = make_rec("rec_bad", "P002", "squat", corrupt_ts=True)
    ok_bad, errs_bad = validate_recording(r_bad)
    assert not ok_bad and len(errs_bad) > 0, "Corrupt timestamp must fail validation"

    # 3. Duplicate recordingId detected
    dup_report = validate_dataset([r1, r1])
    assert not dup_report["ok"] and "rec_1" in dup_report["duplicateRecordingIds"]

    # 4. Inspection summary
    r2 = make_rec("rec_2", "P002", "bicep_curl", is_synthetic=True)
    summary = inspect_recordings([r1, r2])
    assert summary["totalRecordings"] == 2
    assert summary["syntheticRecordings"] == 1
    assert summary["realRecordings"] == 1
    assert summary["labelDistribution"]["squat"] == 1
    assert summary["labelDistribution"]["bicep_curl"] == 1

    # 5. Insufficient participants (< 3) reports limitation instead of misleading split
    too_few = plan_subject_separated_splits([r1, make_rec("rec_3", "P002", "push_up")])
    assert not too_few["ok"]
    assert "Insufficient unique participants" in too_few["reason"]

    # 6. Subject-separated splits keep all recordings of a participant in one split
    recs = [
        make_rec("r1", "P001", "squat"),
        make_rec("r2", "P001", "push_up"),
        make_rec("r3", "P002", "bicep_curl"),
        make_rec("r4", "P003", "unknown"),
        make_rec("r5", "P004", "squat"),
        make_rec("r6", "P005", "push_up"),
        make_rec("r_synth", "SYNTH_1", "squat", is_synthetic=True),
    ]
    plan = plan_subject_separated_splits(recs)
    assert plan["ok"], f"Expected valid split plan, got {plan}"
    assert plan["excludedSynthetic"] == 1
    p_train = set(plan["participantsBySplit"]["train"])
    p_val = set(plan["participantsBySplit"]["val"])
    p_test = set(plan["participantsBySplit"]["test"])
    assert p_train.isdisjoint(p_val)
    assert p_train.isdisjoint(p_test)
    assert p_val.isdisjoint(p_test)
    # P001 has r1 and r2 -> both must be in the same split
    for split_recs in plan["splits"].values():
        if "r1" in split_recs:
            assert "r2" in split_recs, "Recordings from same participant must stay together"

    print("ALL EXERCISE RECOGNITION PYTHON DATASET TESTS PASSED!")


if __name__ == "__main__":
    run_tests()
