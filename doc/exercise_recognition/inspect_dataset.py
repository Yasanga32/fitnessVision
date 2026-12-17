"""
Dataset inspection & summary statistics utility (STEP 6.2.1).
Reports label distribution, participant distribution, missing-landmark
statistics, synthetic fixture counts, and recording quality summaries.
"""

from __future__ import annotations

from collections import Counter
from typing import Any, Dict, List


def inspect_recordings(recordings: List[Dict[str, Any]]) -> Dict[str, Any]:
    label_counts: Counter[str] = Counter()
    participant_counts: Counter[str] = Counter()
    total_frames = 0
    no_pose_frames = 0
    missing_landmark_slots = 0
    total_landmark_slots = 0
    synthetic_count = 0
    corrupted_count = 0

    for rec in recordings:
        label_counts[str(rec.get("label", "missing"))] += 1
        participant_counts[str(rec.get("participantId", "missing"))] += 1
        if rec.get("isSynthetic") is True:
            synthetic_count += 1
        qr = rec.get("qualityReport") or {}
        if qr.get("isCorrupted") is True:
            corrupted_count += 1

        for frame in rec.get("frames", []):
            total_frames += 1
            if frame.get("trackingStatus") != "TRACKING" or frame.get("landmarks") is None:
                no_pose_frames += 1
            else:
                for lm in frame["landmarks"]:
                    total_landmark_slots += 1
                    if lm.get("x") is None or lm.get("y") is None:
                        missing_landmark_slots += 1

    missing_landmark_ratio = (
        round(missing_landmark_slots / total_landmark_slots, 4)
        if total_landmark_slots > 0
        else 0.0
    )

    return {
        "totalRecordings": len(recordings),
        "syntheticRecordings": synthetic_count,
        "realRecordings": len(recordings) - synthetic_count,
        "corruptedRecordings": corrupted_count,
        "labelDistribution": dict(label_counts),
        "participantDistribution": dict(participant_counts),
        "uniqueParticipants": len(participant_counts),
        "totalFrames": total_frames,
        "noPoseFrames": no_pose_frames,
        "missingLandmarkRatio": missing_landmark_ratio,
    }
