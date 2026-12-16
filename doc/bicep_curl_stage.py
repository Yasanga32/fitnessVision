"""
Rule-based Bicep Curl Movement Stage Detection state machine (STEP 6.1.2).

Dependency-free Python reference implementation corresponding 1:1 to
`mobile/src/utils/bicepCurlStage.ts`. Consumes already-smoothed, reliability-
filtered left and right elbow angles (in degrees, 0-180) with a timestamp in
seconds, tracks only the explicitly selected arm (LEFT or RIGHT) without
averaging or automatic arm substitution, and outputs the confirmed curl stage.

NOTE: All angle and velocity thresholds in `BicepCurlStageConfig` are
provisional initial engineering parameters for movement-phase segmentation
only. They are NOT trainer-validated technique standards and must NOT be
interpreted as proof of exercise safety or effective muscle activation.
"""

from collections import deque
from dataclasses import dataclass
from enum import Enum
import math
from typing import Deque, Optional, Tuple


class BicepCurlStage(str, Enum):
    """Supported bicep curl movement stages."""

    EXTENDED = "EXTENDED"
    CURLING = "CURLING"
    CONTRACTED = "CONTRACTED"
    LOWERING = "LOWERING"
    UNKNOWN = "UNKNOWN"


class ArmSide(str, Enum):
    """Anatomical arm identity for single-arm bicep curl tracking."""

    LEFT = "LEFT"
    RIGHT = "RIGHT"


@dataclass
class BicepCurlStageConfig:
    """
    Provisional initial engineering thresholds for bicep curl stage detection.

    Justification of provisional parameters:
    - `extended_enter_deg` (155°) / `extended_exit_deg` (145°): 10° hysteresis
      band near full elbow extension (~160°-175°) allowing natural anatomical
      carrying/resting angle while preventing boundary oscillation.
    - `contracted_enter_deg` (55°) / `contracted_exit_deg` (65°): 10° hysteresis
      band at top elbow flexion (~40°-55°) avoiding premature exit from peak
      contraction jitter.
    - `min_velocity_deg_per_sec` (10°/s) over `velocity_window_sec` (0.10s):
      distinguishes intentional concentric/eccentric motion from static posture
      sub-pixel landmark noise.
    - `slow_transition_margin_deg` (8°): allows very slow controlled curls to
      transition once clearly past exit thresholds (<=137° or >=73°) even when
      instantaneous angular velocity is below 10°/s.
    - `min_state_duration_sec` (0.10s): temporal debounce (~3 frames at 30 FPS)
      suppressing single-frame landmark glitches.
    - `max_frame_gap_sec` (0.50s): invalidates continuity across stalled frame
      deliveries so disconnected segments cannot merge into a valid cycle.
    """

    extended_enter_deg: float = 155.0
    extended_exit_deg: float = 145.0
    contracted_enter_deg: float = 55.0
    contracted_exit_deg: float = 65.0
    min_velocity_deg_per_sec: float = 10.0
    velocity_window_sec: float = 0.10
    min_state_duration_sec: float = 0.10
    slow_transition_margin_deg: float = 8.0
    max_frame_gap_sec: float = 0.50

    def validate(self) -> None:
        if not (
            self.extended_enter_deg
            > self.extended_exit_deg
            > self.contracted_exit_deg
            > self.contracted_enter_deg
        ):
            raise ValueError(
                "Thresholds must satisfy extended_enter_deg > extended_exit_deg > "
                "contracted_exit_deg > contracted_enter_deg."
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
class BicepCurlStageResult:
    """Output snapshot produced on each update of `BicepCurlStageDetector`."""

    stage: BicepCurlStage
    selected_arm: ArmSide
    active_elbow_angle: Optional[float]
    left_elbow_angle: Optional[float]
    right_elbow_angle: Optional[float]
    elbow_velocity: float
    source: str  # "left", "right", or "none"
    is_timestamp_valid: bool = True
    timestamp_discontinuity: Optional[str] = None
    # Discontinuity codes: None, "duplicate", "out_of_order", "gap_reset", "invalid_timestamp"


def is_valid_elbow_angle(value: Optional[float]) -> bool:
    """Return True iff `value` is a finite float/int within [0.0, 180.0]."""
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


class BicepCurlStageDetector:
    """
    Rule-based state machine that classifies single-arm bicep curl stages from
    the explicitly selected arm's reliable smoothed elbow angle over time.
    """

    def __init__(
        self,
        config: Optional[BicepCurlStageConfig] = None,
        selected_arm: ArmSide = ArmSide.LEFT,
    ) -> None:
        self.config = config or BicepCurlStageConfig()
        self.config.validate()
        if selected_arm not in (ArmSide.LEFT, ArmSide.RIGHT):
            raise ValueError(f"Unsupported selected_arm: {selected_arm}")
        self._selected_arm: ArmSide = ArmSide(selected_arm)
        self._stage: BicepCurlStage = BicepCurlStage.UNKNOWN
        self._pending_stage: Optional[BicepCurlStage] = None
        self._pending_since: Optional[float] = None
        self._last_timestamp_sec: Optional[float] = None
        self._last_velocity: float = 0.0
        self._history: Deque[Tuple[float, float]] = deque()

    @property
    def stage(self) -> BicepCurlStage:
        return self._stage

    @property
    def selected_arm(self) -> ArmSide:
        return self._selected_arm

    def reset(self) -> None:
        """Reset state machine to UNKNOWN and clear velocity/timestamp history."""
        self._stage = BicepCurlStage.UNKNOWN
        self._pending_stage = None
        self._pending_since = None
        self._last_timestamp_sec = None
        self._last_velocity = 0.0
        self._history.clear()

    def set_selected_arm(self, arm: ArmSide) -> bool:
        """
        Explicitly switch the tracked arm (LEFT or RIGHT).
        Resets internal stage/history when the selected arm changes.
        Returns True if the selected arm changed, False if unchanged.
        """
        if arm not in (ArmSide.LEFT, ArmSide.RIGHT):
            raise ValueError(f"Unsupported selected_arm: {arm}")
        normalized = ArmSide(arm)
        if normalized != self._selected_arm:
            self._selected_arm = normalized
            self.reset()
            return True
        return False

    def _compute_velocity(self, timestamp_sec: float, angle: float) -> float:
        """Estimate elbow angular velocity (deg/sec) over the lookback window."""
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

    def _evaluate_candidate(self, angle: float, elbow_vel: float) -> BicepCurlStage:
        cfg = self.config
        is_curling_motion = elbow_vel <= -cfg.min_velocity_deg_per_sec
        is_lowering_motion = elbow_vel >= cfg.min_velocity_deg_per_sec

        is_extended_pose = angle >= cfg.extended_enter_deg
        is_contracted_pose = angle <= cfg.contracted_enter_deg

        if self._stage == BicepCurlStage.UNKNOWN:
            if is_extended_pose:
                return BicepCurlStage.EXTENDED
            if is_contracted_pose:
                return BicepCurlStage.CONTRACTED
            if is_curling_motion:
                return BicepCurlStage.CURLING
            if is_lowering_motion:
                return BicepCurlStage.LOWERING
            return BicepCurlStage.UNKNOWN

        if self._stage == BicepCurlStage.EXTENDED:
            exited_extended = angle <= cfg.extended_exit_deg
            deeply_exited = (
                angle <= cfg.extended_exit_deg - cfg.slow_transition_margin_deg
            )
            if exited_extended and (is_curling_motion or deeply_exited):
                return BicepCurlStage.CURLING
            return BicepCurlStage.EXTENDED

        if self._stage == BicepCurlStage.CURLING:
            if is_contracted_pose:
                return BicepCurlStage.CONTRACTED
            if is_extended_pose:
                return BicepCurlStage.EXTENDED
            if is_lowering_motion:
                return BicepCurlStage.LOWERING
            return BicepCurlStage.CURLING

        if self._stage == BicepCurlStage.CONTRACTED:
            exited_contracted = angle >= cfg.contracted_exit_deg
            clearly_exited = (
                angle >= cfg.contracted_exit_deg + cfg.slow_transition_margin_deg
            )
            if exited_contracted and (is_lowering_motion or clearly_exited):
                return BicepCurlStage.LOWERING
            return BicepCurlStage.CONTRACTED

        if self._stage == BicepCurlStage.LOWERING:
            if is_extended_pose:
                return BicepCurlStage.EXTENDED
            if is_contracted_pose:
                return BicepCurlStage.CONTRACTED
            if is_curling_motion:
                return BicepCurlStage.CURLING
            return BicepCurlStage.LOWERING

        return BicepCurlStage.UNKNOWN

    def update(
        self,
        left_elbow_angle: Optional[float],
        right_elbow_angle: Optional[float],
        timestamp_sec: float,
    ) -> BicepCurlStageResult:
        """
        Update the bicep curl stage state machine for the current frame.

        Pass `None` for any arm whose landmarks are missing or unreliable.
        Only the configured `selected_arm` drives stage detection; the opposite
        arm is recorded separately and never substituted.
        """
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

        # 1. Reject non-finite or negative timestamps
        if not is_valid_timestamp(timestamp_sec):
            self.reset()
            return BicepCurlStageResult(
                stage=BicepCurlStage.UNKNOWN,
                selected_arm=self._selected_arm,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                is_timestamp_valid=False,
                timestamp_discontinuity="invalid_timestamp",
            )

        ts = float(timestamp_sec)

        # 2. Reject out-of-order (non-monotonic backward) timestamps
        if self._last_timestamp_sec is not None and ts < self._last_timestamp_sec:
            self.reset()
            return BicepCurlStageResult(
                stage=BicepCurlStage.UNKNOWN,
                selected_arm=self._selected_arm,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                is_timestamp_valid=False,
                timestamp_discontinuity="out_of_order",
            )

        active_angle = (
            valid_left if self._selected_arm == ArmSide.LEFT else valid_right
        )
        active_source = (
            "left" if self._selected_arm == ArmSide.LEFT else "right"
        )

        # 3. Selected arm missing or unreliable -> never fall back to opposite arm
        if active_angle is None:
            self.reset()
            return BicepCurlStageResult(
                stage=BicepCurlStage.UNKNOWN,
                selected_arm=self._selected_arm,
                active_elbow_angle=None,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source="none",
                is_timestamp_valid=True,
                timestamp_discontinuity=None,
            )

        # 4. Duplicate timestamp -> idempotent no-op (preserve confirmed state)
        if self._last_timestamp_sec is not None and ts == self._last_timestamp_sec:
            return BicepCurlStageResult(
                stage=self._stage,
                selected_arm=self._selected_arm,
                active_elbow_angle=active_angle,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=self._last_velocity,
                source=active_source,
                is_timestamp_valid=True,
                timestamp_discontinuity="duplicate",
            )

        # 5. Excessive timestamp gap -> break continuity & emit UNKNOWN on gap frame
        if (
            self._last_timestamp_sec is not None
            and (ts - self._last_timestamp_sec) > self.config.max_frame_gap_sec
        ):
            self._stage = BicepCurlStage.UNKNOWN
            self._pending_stage = None
            self._pending_since = None
            self._history.clear()
            self._last_velocity = 0.0
            self._last_timestamp_sec = ts
            self._history.append((ts, active_angle))

            seed_candidate = self._evaluate_candidate(active_angle, 0.0)
            if seed_candidate != BicepCurlStage.UNKNOWN:
                self._pending_stage = seed_candidate
                self._pending_since = ts

            return BicepCurlStageResult(
                stage=BicepCurlStage.UNKNOWN,
                selected_arm=self._selected_arm,
                active_elbow_angle=active_angle,
                left_elbow_angle=valid_left,
                right_elbow_angle=valid_right,
                elbow_velocity=0.0,
                source=active_source,
                is_timestamp_valid=True,
                timestamp_discontinuity="gap_reset",
            )

        # 6. Normal monotonic frame update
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

        return BicepCurlStageResult(
            stage=self._stage,
            selected_arm=self._selected_arm,
            active_elbow_angle=active_angle,
            left_elbow_angle=valid_left,
            right_elbow_angle=valid_right,
            elbow_velocity=elbow_vel,
            source=active_source,
            is_timestamp_valid=True,
            timestamp_discontinuity=None,
        )
