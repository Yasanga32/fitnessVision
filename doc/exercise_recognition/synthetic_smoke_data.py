"""
Deterministic Synthetic Multi-Participant Dataset Generator for Development
Smoke Testing ONLY (STEP 6.2.2, Task 14).

Every recording is explicitly tagged `isSynthetic: True`.
NEVER used for real-world accuracy claims or production candidate selection.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List


def _make_synthetic_recording(
    *,
    recording_id: str,
    participant_id: str,
    label: str,
    duration_sec: float = 4.0,
    fps: float = 15.0,
    phase_offset: float = 0.0,
) -> Dict[str, Any]:
    n_frames = int(round(duration_sec * fps)) + 1
    frames: List[Dict[str, Any]] = []

    for i in range(n_frames):
        t_ms = round((i / fps) * 1000.0, 2)
        p = (i / fps) * 2.0 * math.pi * 0.6 + phase_offset

        # Distinct synthetic kinematic patterns per class (for pipeline smoke testing only)
        if label == "squat":
            knee = 135.0 + 40.0 * math.cos(p)
            hip = 140.0 + 35.0 * math.cos(p)
            elbow = 165.0
            sh_y, hip_y = 0.25 + 0.08 * (1 - math.cos(p)), 0.55 + 0.08 * (1 - math.cos(p))
            sh_x, hip_x = 0.50, 0.50
        elif label == "bicep_curl":
            knee = 175.0
            hip = 175.0
            elbow = 105.0 + 55.0 * math.cos(p)
            sh_y, hip_y = 0.25, 0.55
            sh_x, hip_x = 0.50, 0.50
        elif label == "push_up":
            knee = 170.0
            hip = 170.0
            elbow = 125.0 + 35.0 * math.cos(p)
            # Horizontal torso projection
            sh_x, sh_y = 0.30, 0.65 + 0.05 * (1 - math.cos(p))
            hip_x, hip_y = 0.60, 0.65
        else:  # unknown
            knee = 176.0 + 2.0 * math.sin(p)
            hip = 176.0 + 2.0 * math.cos(p)
            elbow = 160.0 + 5.0 * math.sin(p)
            sh_x, sh_y = 0.50, 0.28
            hip_x, hip_y = 0.50, 0.56

        lms = []
        for idx in range(33):
            lx = sh_x if idx in (11, 12, 13, 14, 15, 16) else hip_x
            ly = sh_y if idx in (11, 12) else (hip_y if idx in (23, 24) else 0.75)
            if idx in (11, 13, 15, 23, 25, 27):
                lx -= 0.04
            elif idx in (12, 14, 16, 24, 26, 28):
                lx += 0.04
            lms.append(
                {
                    "index": idx,
                    "x": round(lx, 5),
                    "y": round(ly, 5),
                    "z": -0.08,
                    "visibility": 0.95,
                    "presence": 0.95,
                }
            )

        frames.append(
            {
                "frameIndex": i,
                "timestampMs": t_ms,
                "frameWidth": 720,
                "frameHeight": 1280,
                "trackingStatus": "TRACKING",
                "landmarks": lms,
                "jointAngles": [
                    {"key": "L-Elb", "rawAngleDeg": elbow, "smoothedAngleDeg": elbow, "isReliable": True},
                    {"key": "R-Elb", "rawAngleDeg": elbow, "smoothedAngleDeg": elbow, "isReliable": True},
                    {"key": "L-Hip", "rawAngleDeg": hip, "smoothedAngleDeg": hip, "isReliable": True},
                    {"key": "R-Hip", "rawAngleDeg": hip, "smoothedAngleDeg": hip, "isReliable": True},
                    {"key": "L-Knee", "rawAngleDeg": knee, "smoothedAngleDeg": knee, "isReliable": True},
                    {"key": "R-Knee", "rawAngleDeg": knee, "smoothedAngleDeg": knee, "isReliable": True},
                ],
            }
        )

    return {
        "schemaVersion": "1.0.0",
        "recordingId": recording_id,
        "participantId": participant_id,
        "sessionId": f"SYNTH_S_{participant_id}",
        "label": label,
        "unknownSubtype": "standing" if label == "unknown" else None,
        "exerciseVariant": f"synthetic_{label}",
        "selectedSide": "LEFT" if label in ("bicep_curl", "push_up") else None,
        "annotatedCameraView": "SIDE",
        "coordinateConvention": {
            "origin": "top_left",
            "xDirection": "right",
            "yDirection": "down",
            "normalizedRange": "0_to_1",
            "isMirrored": True,
            "cameraPosition": "front",
        },
        "targetSampleRateHz": fps,
        "maxDurationSec": 30,
        "recordedAtIso": "2026-01-01T00:00:00.000Z",
        "isSynthetic": True,
        "conditionTags": ["synthetic_smoke_test"],
        "frames": frames,
        "qualityReport": {"isCorrupted": False, "isUsableForResearch": True},
    }


def build_synthetic_smoke_dataset(num_participants: int = 6) -> List[Dict[str, Any]]:
    """Creates a 4-class synthetic dataset across `num_participants` synthetic subjects."""
    recordings: List[Dict[str, Any]] = []
    labels = ("squat", "bicep_curl", "push_up", "unknown")
    for p_idx in range(1, num_participants + 1):
        pid = f"SYNTH_P{p_idx:02d}"
        for lbl in labels:
            recordings.append(
                _make_synthetic_recording(
                    recording_id=f"synth_{pid}_{lbl}",
                    participant_id=pid,
                    label=lbl,
                    phase_offset=p_idx * 0.35,
                )
            )
    return recordings
