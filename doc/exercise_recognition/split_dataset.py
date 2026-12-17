"""
Subject-separated train / validation / test split planner (STEP 6.2.1).

Strictly enforces participant-level separation:
- All recordings (and any future augmented derivatives) from the same
  `participantId` stay inside ONE partition.
- Never splits overlapping windows from the same recording across partitions.
- Explicitly reports insufficient participants instead of fabricating a
  misleading evaluation split.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from typing import Any, Dict, List


def plan_subject_separated_splits(
    recordings: List[Dict[str, Any]],
    *,
    train_ratio: float = 0.7,
    val_ratio: float = 0.15,
    exclude_synthetic: bool = True,
    exclude_corrupted: bool = True,
) -> Dict[str, Any]:
    eligible: List[Dict[str, Any]] = []
    excluded_synthetic = 0
    excluded_corrupted = 0

    for rec in recordings:
        if exclude_synthetic and rec.get("isSynthetic") is True:
            excluded_synthetic += 1
            continue
        qr = rec.get("qualityReport") or {}
        if exclude_corrupted and qr.get("isCorrupted") is True:
            excluded_corrupted += 1
            continue
        eligible.append(rec)

    by_participant: Dict[str, List[str]] = defaultdict(list)
    for rec in eligible:
        pid = str(rec["participantId"])
        by_participant[pid].append(str(rec["recordingId"]))

    participants = sorted(by_participant.keys())
    if len(participants) < 3:
        return {
            "ok": False,
            "reason": (
                f"Insufficient unique participants ({len(participants)}) to form "
                "subject-separated train/validation/test splits (minimum 3 required)."
            ),
            "uniqueParticipants": len(participants),
            "excludedSynthetic": excluded_synthetic,
            "excludedCorrupted": excluded_corrupted,
            "splits": {"train": [], "val": [], "test": []},
            "participantsBySplit": {"train": [], "val": [], "test": []},
        }

    # Deterministic order via stable SHA-256 hash of participantId
    ordered = sorted(
        participants,
        key=lambda p: hashlib.sha256(p.encode("utf-8")).hexdigest(),
    )

    n = len(ordered)
    n_train = max(1, int(round(n * train_ratio)))
    n_val = max(1, int(round(n * val_ratio)))
    if n_train + n_val >= n:
        n_train = max(1, n - 2)
        n_val = 1

    train_p = ordered[:n_train]
    val_p = ordered[n_train : n_train + n_val]
    test_p = ordered[n_train + n_val :]

    splits = {
        "train": [rid for p in train_p for rid in by_participant[p]],
        "val": [rid for p in val_p for rid in by_participant[p]],
        "test": [rid for p in test_p for rid in by_participant[p]],
    }

    # Defensive assertion: zero participant overlap across splits
    assert set(train_p).isdisjoint(val_p)
    assert set(train_p).isdisjoint(test_p)
    assert set(val_p).isdisjoint(test_p)

    return {
        "ok": True,
        "uniqueParticipants": n,
        "excludedSynthetic": excluded_synthetic,
        "excludedCorrupted": excluded_corrupted,
        "splits": splits,
        "participantsBySplit": {
            "train": train_p,
            "val": val_p,
            "test": test_p,
        },
    }
