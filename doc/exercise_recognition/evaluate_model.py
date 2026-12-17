"""
Model Evaluation, UNKNOWN vs Abstention Handling & Threshold Sweep Utilities
(STEP 6.2.2, Tasks 10 & 11).

Distinguishes:
1. Model prediction of the learned `unknown` class.
2. Explicit `ABSTAIN` due to low confidence or insufficient reliable observations.

NOTE: Inference latency measured here is training-computer latency only and
must NEVER be presented as mobile on-device inference latency.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    confusion_matrix,
    precision_recall_fscore_support,
)

from temporal_windows import TemporalWindow
from training_config import ORDERED_CLASSES

ABSTAIN_LABEL = "ABSTAIN"
SUPPORTED_EXERCISES = {"squat", "bicep_curl", "push_up"}


def predict_with_abstention(
    probs: np.ndarray,
    window_coverages: Sequence[float],
    *,
    class_names: Sequence[str] = ORDERED_CLASSES,
    confidence_threshold: float = 0.60,
    min_coverage: float = 0.60,
) -> List[Dict[str, Any]]:
    """
    Produces per-window predictions distinguishing learned `unknown` from
    explicit `ABSTAIN` (low confidence or low tracking coverage).
    """
    results: List[Dict[str, Any]] = []
    for i in range(probs.shape[0]):
        row = probs[i]
        cov = float(window_coverages[i])
        top_idx = int(np.argmax(row))
        top_prob = float(row[top_idx])
        top_class = str(class_names[top_idx])

        if cov < min_coverage:
            decision = ABSTAIN_LABEL
            reason = "insufficient_reliable_observations"
        elif top_prob < confidence_threshold:
            decision = ABSTAIN_LABEL
            reason = "below_confidence_threshold"
        else:
            decision = top_class
            reason = "accepted"

        results.append(
            {
                "decision": decision,
                "rawTopClass": top_class,
                "confidence": round(top_prob, 4),
                "coverage": round(cov, 4),
                "reason": reason,
            }
        )
    return results


def evaluate_predictions(
    y_true_labels: Sequence[str],
    probs: np.ndarray,
    windows: Sequence[TemporalWindow],
    *,
    class_names: Sequence[str] = ORDERED_CLASSES,
    confidence_threshold: float = 0.60,
    min_coverage: float = 0.60,
    model_size_bytes: Optional[int] = None,
    training_pc_latency_ms_per_window: Optional[float] = None,
    is_synthetic_smoke_test: bool = False,
) -> Dict[str, Any]:
    """Computes full classification, UNKNOWN/abstention, and participant-level metrics."""
    class_list = list(class_names)
    class_to_idx = {c: i for i, c in enumerate(class_list)}

    y_true_idx = np.asarray([class_to_idx[lbl] for lbl in y_true_labels], dtype=np.int64)
    y_raw_pred_idx = np.argmax(probs, axis=1)

    acc = float(accuracy_score(y_true_idx, y_raw_pred_idx))
    bal_acc = float(balanced_accuracy_score(y_true_idx, y_raw_pred_idx))
    prec, rec, f1, support = precision_recall_fscore_support(
        y_true_idx,
        y_raw_pred_idx,
        labels=list(range(len(class_list))),
        zero_division=0,
    )
    cm = confusion_matrix(
        y_true_idx, y_raw_pred_idx, labels=list(range(len(class_list)))
    ).tolist()

    per_class: Dict[str, Dict[str, Any]] = {}
    for i, cname in enumerate(class_list):
        per_class[cname] = {
            "precision": round(float(prec[i]), 4),
            "recall": round(float(rec[i]), 4),
            "f1": round(float(f1[i]), 4),
            "support": int(support[i]),
        }
    macro_f1 = round(float(np.mean(f1)), 4)

    # Abstention & UNKNOWN error rates
    coverages = [w.reliable_frame_ratio for w in windows]
    decisions = predict_with_abstention(
        probs,
        coverages,
        class_names=class_list,
        confidence_threshold=confidence_threshold,
        min_coverage=min_coverage,
    )

    unknown_total = 0
    unknown_false_accepted = 0
    supported_total = 0
    supported_false_rejected = 0
    abstain_count = 0

    by_participant: Dict[str, Tuple[int, int]] = defaultdict(lambda: (0, 0))
    by_camera_view: Dict[str, Tuple[int, int]] = defaultdict(lambda: (0, 0))

    for idx, (true_lbl, dec, w) in enumerate(zip(y_true_labels, decisions, windows)):
        pred_dec = dec["decision"]
        if pred_dec == ABSTAIN_LABEL:
            abstain_count += 1

        if true_lbl == "unknown":
            unknown_total += 1
            if pred_dec in SUPPORTED_EXERCISES:
                unknown_false_accepted += 1
        elif true_lbl in SUPPORTED_EXERCISES:
            supported_total += 1
            if pred_dec == "unknown" or pred_dec == ABSTAIN_LABEL:
                supported_false_rejected += 1

        is_raw_correct = 1 if class_list[int(y_raw_pred_idx[idx])] == true_lbl else 0
        c_p, t_p = by_participant[w.participant_id]
        by_participant[w.participant_id] = (c_p + is_raw_correct, t_p + 1)

        c_v, t_v = by_camera_view[w.annotated_camera_view]
        by_camera_view[w.annotated_camera_view] = (c_v + is_raw_correct, t_v + 1)

    return {
        "isSyntheticSmokeTest": is_synthetic_smoke_test,
        "numWindows": len(y_true_labels),
        "accuracy": round(acc, 4),
        "balancedAccuracy": round(bal_acc, 4),
        "macroF1": macro_f1,
        "perClass": per_class,
        "confusionMatrix": {
            "labels": class_list,
            "matrix": cm,
        },
        "confidenceThreshold": confidence_threshold,
        "minCoverage": min_coverage,
        "abstentionRate": round(abstain_count / max(1, len(y_true_labels)), 4),
        "unknownFalseAcceptanceRate": (
            round(unknown_false_accepted / unknown_total, 4)
            if unknown_total > 0
            else None
        ),
        "supportedExerciseFalseRejectionRate": (
            round(supported_false_rejected / supported_total, 4)
            if supported_total > 0
            else None
        ),
        "participantLevelAccuracy": {
            pid: {
                "correct": c,
                "total": t,
                "accuracy": round(c / max(1, t), 4),
            }
            for pid, (c, t) in sorted(by_participant.items())
        },
        "cameraViewAccuracy": {
            view: {
                "correct": c,
                "total": t,
                "accuracy": round(c / max(1, t), 4),
            }
            for view, (c, t) in sorted(by_camera_view.items())
        },
        "savedModelSizeBytes": model_size_bytes,
        "trainingComputerLatencyMsPerWindow": (
            round(training_pc_latency_ms_per_window, 4)
            if training_pc_latency_ms_per_window is not None
            else None
        ),
        "latencyDisclaimer": (
            "Latency measured on the Python training computer only — NOT representative of mobile device latency."
        ),
    }


def sweep_rejection_thresholds(
    y_true_labels: Sequence[str],
    probs: np.ndarray,
    windows: Sequence[TemporalWindow],
    thresholds: Sequence[float] = (0.4, 0.5, 0.6, 0.7, 0.8),
) -> List[Dict[str, Any]]:
    """Evaluates abstention and UNKNOWN trade-offs on validation data."""
    rows: List[Dict[str, Any]] = []
    for thr in thresholds:
        rep = evaluate_predictions(
            y_true_labels, probs, windows, confidence_threshold=float(thr)
        )
        rows.append(
            {
                "threshold": float(thr),
                "abstentionRate": rep["abstentionRate"],
                "unknownFalseAcceptanceRate": rep["unknownFalseAcceptanceRate"],
                "supportedExerciseFalseRejectionRate": rep[
                    "supportedExerciseFalseRejectionRate"
                ],
            }
        )
    return rows
