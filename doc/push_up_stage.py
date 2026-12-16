"""
Rule-based Push-Up Movement Stage Detection state machine (STEP 6.1.3).

Dependency-free Python reference implementation corresponding 1:1 to
`mobile/src/utils/pushUpStage.ts`. Consumes already-smoothed, reliability-
filtered left and right elbow angles (0-180 deg) together with a monotonic
timestamp in seconds and a `PushUpEligibilityStatus` gate, tracks only the
explicitly selected anatomical side (`LEFT` or `RIGHT`, default `LEFT`),
and outputs the confirmed push-up stage (`TOP`, `DESCENDING`, `BOTTOM`,
`ASCENDING`, or `UNKNOWN`).

NOTE: All thresholds in `PushUpStageConfig` are provisional experimental
movement-segmentation parameters, NOT validated fitness technique or safety
standards.
"""

from collections import deque
from dataclasses import dataclass
from enum import Enum
import math
from typing import Deque, Optional, Tuple


class PushUpStage(str, Enum):
    """Supported standard floor push-up movement stages."""

    TOP = "TOP"
    DESCENDING = "DESCENDING"
    BOTTOM = "BOTTOM"
    ASCENDING = "ASCENDING"
    UNKNOWN = "UNKNOWN"


class BodySide(str, Enum):
    """Anatomical body side used for push-up movement tracking."""

    LEFT = "LEFT"
    RIGHT = "RIGHT"


class PushUpEligibilityStatus(str, Enum):
    """Preliminary 2D push-up position eligibility states."""

    ELIGIBLE = "ELIGIBLE"
    NOT_ELIGIBLE = "NOT_ELIGIBLE"
    CANNOT_ASSESS = "CANNOT_ASSESS"


@dataclass
class PushUpStageConfig:
    """
    Provisional engineering configuration for standard floor push-up stage detection.

    - `top_enter_deg` (155°) / `top_exit_deg` (145°): 10° hysteresis band at top
      plank arm extension.
    - `bottom_enter_deg` (95°) / `bottom_exit_deg` (105°): 10° hysteresis band
      at bottom push-up elbow flexion.
    - `min_velocity_deg_per_sec` (10°/s) over `velocity_window_sec` (0.10s):
      separates intentional descending/ascending motion from static plank noise.
    - `slow_transition_margin_deg` (8°): permits slow controlled push-ups once
      clearly past exit thresholds (<=137° descending, >=113° ascending).
    - `min_state_duration_sec` (0.10s): temporal debounce suppressing glitches.
    - `max_frame_gap_sec` (0.50s): resets continuity across stalled frame gaps.
    """

    top_enter_deg: float = 155.0
    top_exit_deg: float = 145.0
    bottom_enter_deg: float = 95.0
    bottom_exit_deg: float = 105.0
    min_velocity_deg_per_sec: float = 10.0
    velocity_window_sec: float = 0.10
    min_state_duration_sec: float = 0.10
    slow_transition_margin_deg: float = 8.0
    max_frame_gap_sec: float = 0.50

    def validate(self) -> None:
        if not (
            self.top_enter_deg
            > self.top_exit_deg
            > self.bottom_exit_deg
            > self.bottom_enter_deg
        ):
            raise ValueError(
                "Thresholds must satisfy top_enter_deg > top_exit_deg > "
                "bottom_exit_deg > bottom_enter_deg."
            )
        if self.min_velocity_deg_per_sec < 0.0:
            raise ValueError("min_velocity_deg_per_sec must be >= 0.")
        if self.velocity_window_sec <= 0.0:
            raise ValueError("velocity_window_sec must be > 0.")
        if self.min_state_duration_sec < 0.0:
            raise ValueError("min_state_duration_sec must be >= 0.")
        if self.slow_transition_margin_deg < 0.0:
            raise ValueError("slow_transition_margin_deg must be >= 0.")
        if self.max_frame_gap_sec <= 0.0:
            raise ValueError("max_frame_gap_sec must be > 0.")


@dataclass
class PushUpStageResult:
    """Output snapshot produced on each update of `PushUpStageDetector`."""

    stage: PushUpStage
    selected_side: BodySide
    active_elbow_angle: Optional[float]
    left_elbow_angle: Optional[float]
    right_elbow_angle: Optional[float]
    elbow_velocity: float
    source: str  # "left", "right", or "none"
    position_eligibility: PushUpEligibilityStatus
    is_position_eligible: bool
    is_timestamp_valid: bool = True
    timestamp_discontinuity: Optional[str] = None


def is_valid_elbow_angle(value: Optional[float]) -> bool:
    """Return True iff `value` is a finite number in [0.0, 180.0]."""
    if value is None or isinstance(value, bool):
        return False
    if not isinstance(value, (int, float)):
        return False
    val = float(value)
    return math.isfinite(val) and 0.0 <= val <= 180.0


def is_valid_timestamp(value: float) -> bool:
    """Return True iff `value` is a finite non-negative timestamp in seconds."""
    if value is None or isinstance(value, bool):
        return False
    if not isinstance(value, (int, float)):
        return False
    val = float(value)
    return math.isfinite(val) and val >= 0.0


class PushUpStageDetector:
    """
    Rule-based state machine classifying standard floor push-up stages from
    the selected anatomical side's reliable smoothed elbow angle and position
    eligibility gate.
    """

    def __init__(
        self,
        config: Optional[PushUpStageConfig] = None,
        selected_side: BodySide = BodySide.LEFT,
    ) -> None:
        self.config = config or PushUpStageConfig()
        self.config.validate()
        if selected_side not in (BodySide.LEFT, BodySide.RIGHT):
            raise ValueError(f"Unsupported selected_side: {selected_side}")
        self._selected_side: BodySide = BodySide(selected_side)
        self._stage: PushUpStage = PushUpStage.UNKNOWN
        self._pending_stage: Optional[PushUpStage] = None
        self._pending_since: Optional[float] = None
        self._last_timestamp_sec: Optional[float] = None
        self._last_velocity: float = 0.0
        self._history: Deque[Tuple[float, float]] = deque()

    @property
    def stage(self) -> PushUpStage:
        return self._stage

    @property
    def selected_side(self) -> BodySide:
        return self._selected_side

    def reset(self) -> None:
        """Reset state machine to UNKNOWN and clear velocity/timestamp history."""
        self._stage = PushUpStage.UNKNOWN
        self._pending_stage = None
        self._pending_since = None
        self._last_timestamp_sec = None
        self._last_velocity = 0.0
        self._history.clear()

    def set_selected_side(self, side: BodySide) -> bool:
        """
        Switch tracked anatomical side (`LEFT` or `RIGHT`).
        Resets internal stage/history when side changes. Returns True if changed.
        """
        if side not in (BodySide.LEFT, BodySide.RIGHT):
            raise ValueError(f"Unsupported selected_side: {side}")
        normalized = BodySide(side)
        if normalized != self._selected_side:
            self._selected_side = normalized
            self.reset()
            return True
        return False

    def _compute_velocity(self, timestamp_sec: float, angle: float) -> float:
        self._history.append((timestamp_sec, angle))

        cutoff = timestamp_sec - max(self.config.velocity_window_sec * 2.0, 0.05)
        while len(self._history) > 2 and self._history[0][0] < cutoff:
            self._history.popleft()

        target_time = timestamp_sec - self.config.velocity_window_sec
        ref_t, ref_angle = self._history[0]
        for sample_t, sample_angle in self._history:
            if sample_t <= target_time:
                ref_t, ref_angle = sample_t, sample_angle
            else:
                break

        dt = timestamp_sec - ref_t
        if dt <= 1e-6:
            return 0.0
        return (angle - ref_angle) / dt

    def _evaluate_candidate(self, angle: float, elbow_vel: float) -> PushUpStage:
        cfg = self.config
        is_descending_motion = elbow_vel <= -cfg.min_velocity_deg_per_sec
        is_ascending_motion = elbow_vel >= cfg.min_velocity_deg_per_sec

        is_top_pose = angle >= cfg.top_enter_deg
        is_bottom_pose = angle <= cfg.bottom_enter_deg

        if self._stage == PushUpStage.UNKNOWN:
            if is_top_pose:
                return PushUpStage.TOP
            if is_bottom_pose:
                return PushUpStage.BOTTOM
            if is_descending_motion:
                return PushUpStage.DESCENDING
            if is_ascending_motion:
                return PushUpStage.ASCENDING
            return PushUpStage.UNKNOWN

        if self._stage == PushUpStage.TOP:
            exited_top = angle <= cfg.top_exit_deg
            deeply_exited = (
                angle <= cfg.top_exit_deg - cfg.slow_transition_margin_deg
            )
            if exited_top and (is_descending_motion or deeply_exited):
                return PushUpStage.DESCENDING
            return PushUpStage.TOP

        if self._stage == PushUpStage.DESCENDING:
            if is_bottom_pose:
                return PushUpStage.BOTTOM
            if is_top_pose:
                return PushUpStage.TOP
            if is_ascending_motion:
                return PushUpStage.ASCENDING
            return PushUpStage.DESCENDING

        if self._stage == PushUpStage.BOTTOM:
            exited_bottom = angle >= cfg.bottom_exit_deg
            clearly_exited = (
                angle >= cfg.bottom_exit_deg + cfg.slow_transition_margin_deg
            )
            if exited_bottom and (is_ascending_motion or clearly_exited):
                return PushUpStage.ASCENDING
            return PushUpStage.BOTTOM

        if self._stage == PushUpStage.ASCENDING:
            if is_top_pose:
                return PushUpStage.TOP
            if is_bottom_pose:
                return PushUpStage.BOTTOM
            if is_descending_motion:
                return PushUpStage.DESCENDING
            return PushUpStage.ASCENDING

        return PushUpStage.UNKNOWN

    def update(
        self,
        left_elbow_angle: Optional[float],
        right_elbow_angle: Optional[float],
        timestamp_sec: float,
        position_eligibility: PushUpEligibilityStatus = PushUpEligibilityStatus.ELIGIBLE,
    ) -> PushUpStageResult:
        valid_left = (
            float(left_elbow_angle)
            if is_valid_elbow_angle(left_elbow_angle)
            else None
        )
        valid_right = (
            float(right_elbow_angle)
            if is_valid_elbow_angle(right_elbow_angle)
            else None
        )
        elig = PushUpEligibilityStatus(position_eligibility)
        is_eligible = elig == PushUpEligibilityStatus.ELIGIBLE

        # 1. Invalid timestamp
        if not is_valid_timestamp(timestamp_sec):
            self.reset()
            return PushUpStageResult(
                stage=PushUpStage.UNKNOWN,
                selected_side=self._selected_side,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                position_eligibility=elig,
                is_position_eligible=is_eligible,
                is_timestamp_valid=False,
                timestamp_discontinuity="invalid_timestamp",
            )

        ts = float(timestamp_sec)

        # 2. Out-of-order timestamp
        if self._last_timestamp_sec is not None and ts < self._last_timestamp_sec:
            self.reset()
            return PushUpStageResult(
                stage=PushUpStage.UNKNOWN,
                selected_side=self._selected_side,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                position_eligibility=elig,
                is_position_eligible=is_eligible,
                is_timestamp_valid=False,
                timestamp_discontinuity="out_of_order",
            )

        # 3. Position eligibility gate: ineligible or unassessable posture resets stage
        if not is_eligible:
            self.reset()
            return PushUpStageResult(
                stage=PushUpStage.UNKNOWN,
                selected_side=self._selected_side,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                position_eligibility=elig,
                is_position_eligible=False,
                is_timestamp_valid=True,
                timestamp_discontinuity=None,
            )

        active_angle = (
            valid_left if self._selected_side == BodySide.LEFT else valid_right
        )
        active_source = (
            "left" if self._selected_side == BodySide.LEFT else "right"
        )

        # 4. Missing or unreliable selected-side elbow measurement (no opposite-side fallback)
        if active_angle is None:
            self.reset()
            return PushUpStageResult(
                stage=PushUpStage.UNKNOWN,
                selected_side=self._selected_side,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                position_eligibility=elig,
                is_position_eligible=True,
                is_timestamp_valid=True,
                timestamp_discontinuity=None,
            )

        # 5. Duplicate timestamp -> idempotent no-op
        if self._last_timestamp_sec is not None and ts == self._last_timestamp_sec:
            return PushUpStageResult(
                stage=self._stage,
                selected_side=self._selected_side,
                active_elbow_angle=active_angle,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=self._last_velocity,
                source=active_source,
                position_eligibility=elig,
                is_position_eligible=True,
                is_timestamp_valid=True,
                timestamp_discontinuity="duplicate",
            )

        # 6. Excessive frame gap -> break continuity & emit UNKNOWN on gap frame
        if (
            self._last_timestamp_sec is not None
            and (ts - self._last_timestamp_sec) > self.config.max_frame_gap_sec
        ):
            self._stage = PushUpStage.UNKNOWN
            self._pending_stage = None
            self._pending_since = None
            self._history.clear()
            self._last_velocity = 0.0
            self._last_timestamp_sec = ts
            self._history.append((ts, active_angle))

            seed_candidate = self._evaluate_candidate(active_angle, 0.0)
            if seed_candidate != PushUpStage.UNKNOWN:
                self._pending_stage = seed_candidate
                self._pending_since = ts

            return PushUpStageResult(
                stage=PushUpStage.UNKNOWN,
                selected_side=self._selected_side,
                active_elbow_angle=active_angle,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source=active_source,
                position_eligibility=elig,
                is_position_eligible=True,
                is_timestamp_valid=True,
                timestamp_discontinuity="gap_reset",
            )

        # 7. Normal monotonic update
        self._last_timestamp_sec = ts
        elbow_vel = self._compute_velocity(ts, active_angle)
        self._last_velocity = elbow_vel
        candidate = self._evaluate_candidate(active_angle, elbow_vel)

        if candidate == self._stage:
            self._pending_stage = None
            self._pending_since = None
        else:
            if candidate != self._pending_stage:
                self._pending_stage = candidate
                self._pending_since = ts
                if self.config.min_state_duration_sec <= 0.0:
                    self._stage = candidate
                    self._pending_stage = None
                    self._pending_since = None
            elif (
                self._pending_since is not None
                and (ts - self._pending_since)
                >= self.config.min_state_duration_sec - 1e-9
            ):
                self._stage = candidate
                self._pending_stage = None
                self._pending_since = None

        return PushUpStageResult(
            stage=self._stage,
            selected_side=self._selected_side,
            active_elbow_angle=active_angle,
            left_elbow_angle=valid_left,
            right_elbow_angle=valid_right,
            elbow_velocity=elbow_vel,
            source=active_source,
            position_eligibility=elig,
            is_position_eligible=True,
            is_timestamp_valid=True,
            timestamp_discontinuity=None,
        )
