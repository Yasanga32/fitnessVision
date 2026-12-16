"""
Push-up repetition counter based on sequential movement stages (STEP 6.1.3).

Counts exactly one repetition for the complete, uninterrupted sequence:
    TOP -> DESCENDING -> BOTTOM -> ASCENDING -> TOP

Dependency-free Python reference implementation corresponding 1:1 to
`mobile/src/utils/pushUpCounter.ts`.

NOTE: A counted repetition represents completion of a configured angular
movement cycle only. It does NOT establish correct technique or exercise safety.
"""

from dataclasses import dataclass
from enum import Enum
from typing import Optional, Union

from push_up_stage import BodySide, PushUpStage, PushUpStageResult


class PushUpRepState(str, Enum):
    """Internal states tracking progression through a single push-up cycle."""

    IDLE = "IDLE"
    DESCENDING = "DESCENDING"
    BOTTOM = "BOTTOM"
    ASCENDING = "ASCENDING"


@dataclass
class PushUpCounterResult:
    """Snapshot of push-up repetition counter state for the current frame."""

    reps: int
    stage: PushUpStage
    rep_state: PushUpRepState
    is_counting: bool
    is_ready: bool
    rep_completed: bool
    selected_side: BodySide


class PushUpRepCounter:
    """
    Strict sequential validator counting completed standard floor push-ups.

    Enforces:
        TOP -> DESCENDING -> BOTTOM -> ASCENDING -> TOP
    """

    def __init__(self, selected_side: BodySide = BodySide.LEFT) -> None:
        if selected_side not in (BodySide.LEFT, BodySide.RIGHT):
            raise ValueError(f"Unsupported selected_side: {selected_side}")
        self._selected_side: BodySide = BodySide(selected_side)
        self._reps: int = 0
        self._state: PushUpRepState = PushUpRepState.IDLE
        self._is_ready: bool = False
        self._last_stage: Optional[PushUpStage] = None

    @property
    def reps(self) -> int:
        return self._reps

    @property
    def is_counting(self) -> bool:
        return self._state != PushUpRepState.IDLE

    @property
    def is_ready(self) -> bool:
        return self._is_ready

    @property
    def rep_state(self) -> PushUpRepState:
        return self._state

    @property
    def selected_side(self) -> BodySide:
        return self._selected_side

    def abort_incomplete_rep(self) -> None:
        """
        Abort any in-progress repetition and clear readiness while preserving
        previously completed repetitions (used on tracking loss, position
        eligibility loss, camera switch, pause, or changing tracked side).
        """
        self._state = PushUpRepState.IDLE
        self._is_ready = False
        self._last_stage = PushUpStage.UNKNOWN

    def set_selected_side(self, side: BodySide) -> bool:
        """
        Switch selected anatomical side. Aborts any incomplete cycle while
        preserving completed repetitions. Returns True if side changed.
        """
        if side not in (BodySide.LEFT, BodySide.RIGHT):
            raise ValueError(f"Unsupported selected_side: {side}")
        normalized = BodySide(side)
        if normalized != self._selected_side:
            self._selected_side = normalized
            self.abort_incomplete_rep()
            return True
        return False

    def reset(self) -> None:
        """Explicitly clear repetition count and all internal tracking state."""
        self._reps = 0
        self._state = PushUpRepState.IDLE
        self._is_ready = False
        self._last_stage = None

    def update(
        self, stage_input: Union[PushUpStage, PushUpStageResult]
    ) -> PushUpCounterResult:
        is_duplicate_ts = False
        is_position_eligible = True

        if isinstance(stage_input, PushUpStageResult):
            stage = stage_input.stage
            is_duplicate_ts = stage_input.timestamp_discontinuity == "duplicate"
            is_position_eligible = stage_input.is_position_eligible
            if stage_input.selected_side != self._selected_side:
                self._selected_side = stage_input.selected_side
                self.abort_incomplete_rep()
        else:
            stage = PushUpStage(stage_input)

        if is_duplicate_ts:
            return PushUpCounterResult(
                reps=self._reps,
                stage=stage,
                rep_state=self._state,
                is_counting=(self._state != PushUpRepState.IDLE),
                is_ready=self._is_ready,
                rep_completed=False,
                selected_side=self._selected_side,
            )

        rep_completed = False

        if not is_position_eligible or stage == PushUpStage.UNKNOWN:
            self.abort_incomplete_rep()
            return PushUpCounterResult(
                reps=self._reps,
                stage=PushUpStage.UNKNOWN if not is_position_eligible else stage,
                rep_state=self._state,
                is_counting=False,
                is_ready=False,
                rep_completed=False,
                selected_side=self._selected_side,
            )

        is_transition = stage != self._last_stage
        self._last_stage = stage

        if is_transition:
            if stage == PushUpStage.TOP:
                if self._state == PushUpRepState.ASCENDING:
                    self._reps += 1
                    rep_completed = True
                self._state = PushUpRepState.IDLE
                self._is_ready = True

            elif stage == PushUpStage.DESCENDING:
                if self._is_ready and self._state == PushUpRepState.IDLE:
                    self._state = PushUpRepState.DESCENDING
                else:
                    # Started without prior TOP or reversed mid-ascent
                    self._state = PushUpRepState.IDLE
                    self._is_ready = False

            elif stage == PushUpStage.BOTTOM:
                if self._state == PushUpRepState.DESCENDING:
                    self._state = PushUpRepState.BOTTOM
                else:
                    # Started at BOTTOM or skipped DESCENDING
                    self._state = PushUpRepState.IDLE
                    self._is_ready = False

            elif stage == PushUpStage.ASCENDING:
                if self._state == PushUpRepState.BOTTOM:
                    self._state = PushUpRepState.ASCENDING
                else:
                    # Partial push-up reversal before BOTTOM or invalid start
                    self._state = PushUpRepState.IDLE
                    self._is_ready = False

        return PushUpCounterResult(
            reps=self._reps,
            stage=stage,
            rep_state=self._state,
            is_counting=(self._state != PushUpRepState.IDLE),
            is_ready=self._is_ready,
            rep_completed=rep_completed,
            selected_side=self._selected_side,
        )
