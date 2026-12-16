"""
Bicep curl repetition counter based on sequential movement stages (STEP 6.1.2).

Counts exactly one repetition for the complete, uninterrupted sequence:
    EXTENDED -> CURLING -> CONTRACTED -> LOWERING -> EXTENDED

Dependency-free Python reference implementation corresponding 1:1 to
`mobile/src/utils/bicepCurlCounter.ts`.

NOTE: A counted repetition represents completion of a configured angular
movement cycle only. It does NOT establish correct technique, exercise safety,
or effective muscle activation.
"""

from dataclasses import dataclass
from enum import Enum
from typing import Optional, Union

from bicep_curl_stage import ArmSide, BicepCurlStage, BicepCurlStageResult


class BicepCurlRepState(str, Enum):
    """Internal states tracking progression through a single bicep curl rep."""

    IDLE = "IDLE"
    CURLING = "CURLING"
    CONTRACTED = "CONTRACTED"
    LOWERING = "LOWERING"


@dataclass
class BicepCurlCounterResult:
    """Snapshot of bicep curl repetition counter state for the current frame."""

    reps: int
    stage: BicepCurlStage
    rep_state: BicepCurlRepState
    is_counting: bool
    is_ready: bool
    rep_completed: bool
    selected_arm: ArmSide


class BicepCurlRepCounter:
    """
    Strict sequential validator counting completed single-arm bicep curls.

    Enforces:
        EXTENDED -> CURLING -> CONTRACTED -> LOWERING -> EXTENDED
    """

    def __init__(self, selected_arm: ArmSide = ArmSide.LEFT) -> None:
        if selected_arm not in (ArmSide.LEFT, ArmSide.RIGHT):
            raise ValueError(f"Unsupported selected_arm: {selected_arm}")
        self._selected_arm: ArmSide = ArmSide(selected_arm)
        self._reps: int = 0
        self._state: BicepCurlRepState = BicepCurlRepState.IDLE
        self._is_ready: bool = False
        self._last_stage: Optional[BicepCurlStage] = None

    @property
    def reps(self) -> int:
        return self._reps

    @property
    def is_counting(self) -> bool:
        return self._state != BicepCurlRepState.IDLE

    @property
    def is_ready(self) -> bool:
        return self._is_ready

    @property
    def rep_state(self) -> BicepCurlRepState:
        return self._state

    @property
    def selected_arm(self) -> ArmSide:
        return self._selected_arm

    def abort_incomplete_rep(self) -> None:
        """
        Abort any in-progress repetition and clear readiness while preserving
        previously completed repetitions (used on tracking loss, camera switch,
        or mid-session arm change).
        """
        self._state = BicepCurlRepState.IDLE
        self._is_ready = False
        self._last_stage = BicepCurlStage.UNKNOWN

    def set_selected_arm(self, arm: ArmSide) -> bool:
        """
        Switch selected arm. Aborts any incomplete repetition while preserving
        completed repetitions. Returns True if arm changed.
        """
        if arm not in (ArmSide.LEFT, ArmSide.RIGHT):
            raise ValueError(f"Unsupported selected_arm: {arm}")
        normalized = ArmSide(arm)
        if normalized != self._selected_arm:
            self._selected_arm = normalized
            self.abort_incomplete_rep()
            return True
        return False

    def reset(self) -> None:
        """Reset repetition count to zero and clear all internal progression."""
        self._reps = 0
        self._state = BicepCurlRepState.IDLE
        self._is_ready = False
        self._last_stage = None

    def update(
        self, stage_input: Union[BicepCurlStage, BicepCurlStageResult]
    ) -> BicepCurlCounterResult:
        is_duplicate_ts = False
        if isinstance(stage_input, BicepCurlStageResult):
            stage = stage_input.stage
            is_duplicate_ts = stage_input.timestamp_discontinuity == "duplicate"
            if stage_input.selected_arm != self._selected_arm:
                self._selected_arm = stage_input.selected_arm
                self.abort_incomplete_rep()
        else:
            stage = BicepCurlStage(stage_input)

        if is_duplicate_ts:
            return BicepCurlCounterResult(
                reps=self._reps,
                stage=stage,
                rep_state=self._state,
                is_counting=(self._state != BicepCurlRepState.IDLE),
                is_ready=self._is_ready,
                rep_completed=False,
                selected_arm=self._selected_arm,
            )

        rep_completed = False

        # Conservative tracking-loss / invalid-measurement handling
        if stage == BicepCurlStage.UNKNOWN:
            self.abort_incomplete_rep()
            return BicepCurlCounterResult(
                reps=self._reps,
                stage=stage,
                rep_state=self._state,
                is_counting=False,
                is_ready=False,
                rep_completed=False,
                selected_arm=self._selected_arm,
            )

        is_transition = stage != self._last_stage
        self._last_stage = stage

        if is_transition:
            if stage == BicepCurlStage.EXTENDED:
                if self._state == BicepCurlRepState.LOWERING:
                    self._reps += 1
                    rep_completed = True
                self._state = BicepCurlRepState.IDLE
                self._is_ready = True

            elif stage == BicepCurlStage.CURLING:
                if self._is_ready and self._state == BicepCurlRepState.IDLE:
                    self._state = BicepCurlRepState.CURLING
                else:
                    # Started without prior EXTENDED or reversed mid-lowering
                    self._state = BicepCurlRepState.IDLE
                    self._is_ready = False

            elif stage == BicepCurlStage.CONTRACTED:
                if self._state == BicepCurlRepState.CURLING:
                    self._state = BicepCurlRepState.CONTRACTED
                else:
                    # Started in CONTRACTED or skipped CURLING
                    self._state = BicepCurlRepState.IDLE
                    self._is_ready = False

            elif stage == BicepCurlStage.LOWERING:
                if self._state == BicepCurlRepState.CONTRACTED:
                    self._state = BicepCurlRepState.LOWERING
                else:
                    # Partial curl reversal before CONTRACTED or invalid start
                    self._state = BicepCurlRepState.IDLE
                    self._is_ready = False

        return BicepCurlCounterResult(
            reps=self._reps,
            stage=stage,
            rep_state=self._state,
            is_counting=(self._state != BicepCurlRepState.IDLE),
            is_ready=self._is_ready,
            rep_completed=rep_completed,
            selected_arm=self._selected_arm,
        )
