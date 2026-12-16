/**
 * Standard floor push-up repetition counter based on sequential movement stages
 * (STEP 6.1.3).
 *
 * Counts exactly one repetition for the complete, uninterrupted sequence:
 *     TOP -> DESCENDING -> BOTTOM -> ASCENDING -> TOP
 *
 * Direct TypeScript port of Python `doc/push_up_counter.py`.
 *
 * NOTE: A counted repetition represents completion of a configured angular
 * movement cycle only. It does NOT establish correct technique or exercise safety.
 */

import { AnatomicalSide } from '../types/exercise.ts';
import {
  DEFAULT_PUSH_UP_SIDE,
  PushUpStage,
  type PushUpStageResult,
} from './pushUpStage.ts';

export const PushUpRepState = {
  IDLE: 'IDLE',
  DESCENDING: 'DESCENDING',
  BOTTOM: 'BOTTOM',
  ASCENDING: 'ASCENDING',
} as const;

export type PushUpRepState =
  (typeof PushUpRepState)[keyof typeof PushUpRepState];

export interface PushUpCounterResult {
  reps: number;
  stage: PushUpStage;
  repState: PushUpRepState;
  isCounting: boolean;
  isReady: boolean;
  repCompleted: boolean;
  selectedSide: AnatomicalSide;
}

export class PushUpRepCounter {
  private _selectedSide: AnatomicalSide;
  private _reps: number = 0;
  private _state: PushUpRepState = PushUpRepState.IDLE;
  private _isReady: boolean = false;
  private _lastStage: PushUpStage | null = null;

  constructor(selectedSide: AnatomicalSide = DEFAULT_PUSH_UP_SIDE) {
    if (
      selectedSide !== AnatomicalSide.LEFT &&
      selectedSide !== AnatomicalSide.RIGHT
    ) {
      throw new Error(`Unsupported selectedSide: ${String(selectedSide)}`);
    }
    this._selectedSide = selectedSide;
  }

  get reps(): number {
    return this._reps;
  }

  get isCounting(): boolean {
    return this._state !== PushUpRepState.IDLE;
  }

  get isReady(): boolean {
    return this._isReady;
  }

  get repState(): PushUpRepState {
    return this._state;
  }

  get selectedSide(): AnatomicalSide {
    return this._selectedSide;
  }

  /**
   * Abort any incomplete push-up cycle and clear readiness while preserving
   * previously completed repetitions (used on tracking loss, position
   * eligibility loss, camera switch, pause, or changing tracked side).
   */
  abortIncompleteRep(): void {
    this._state = PushUpRepState.IDLE;
    this._isReady = false;
    this._lastStage = PushUpStage.UNKNOWN;
  }

  /**
   * Switch tracked anatomical side (`LEFT` or `RIGHT`). Aborts any incomplete
   * cycle while preserving completed repetitions.
   */
  setSelectedSide(side: AnatomicalSide): boolean {
    if (side !== AnatomicalSide.LEFT && side !== AnatomicalSide.RIGHT) {
      throw new Error(`Unsupported selectedSide: ${String(side)}`);
    }
    if (side !== this._selectedSide) {
      this._selectedSide = side;
      this.abortIncompleteRep();
      return true;
    }
    return false;
  }

  /**
   * Explicitly clear repetition count and internal tracking state.
   */
  reset(): void {
    this._reps = 0;
    this._state = PushUpRepState.IDLE;
    this._isReady = false;
    this._lastStage = null;
  }

  update(stageInput: PushUpStage | PushUpStageResult): PushUpCounterResult {
    let stage: PushUpStage;
    let isDuplicateTimestamp = false;
    let isPositionEligible = true;

    if (typeof stageInput === 'object' && stageInput !== null) {
      stage = stageInput.stage;
      isDuplicateTimestamp =
        stageInput.timestampDiscontinuity === 'duplicate';
      isPositionEligible = stageInput.isPositionEligible;
      if (stageInput.selectedSide !== this._selectedSide) {
        this._selectedSide = stageInput.selectedSide;
        this.abortIncompleteRep();
      }
    } else {
      stage = stageInput;
    }

    if (isDuplicateTimestamp) {
      return {
        reps: this._reps,
        stage,
        repState: this._state,
        isCounting: this._state !== PushUpRepState.IDLE,
        isReady: this._isReady,
        repCompleted: false,
        selectedSide: this._selectedSide,
      };
    }

    let repCompleted = false;

    if (!isPositionEligible || stage === PushUpStage.UNKNOWN) {
      this.abortIncompleteRep();
      return {
        reps: this._reps,
        stage: !isPositionEligible ? PushUpStage.UNKNOWN : stage,
        repState: this._state,
        isCounting: false,
        isReady: false,
        repCompleted: false,
        selectedSide: this._selectedSide,
      };
    }

    const isTransition = stage !== this._lastStage;
    this._lastStage = stage;

    if (isTransition) {
      if (stage === PushUpStage.TOP) {
        if (this._state === PushUpRepState.ASCENDING) {
          this._reps += 1;
          repCompleted = true;
        }
        this._state = PushUpRepState.IDLE;
        this._isReady = true;
      } else if (stage === PushUpStage.DESCENDING) {
        if (this._isReady && this._state === PushUpRepState.IDLE) {
          this._state = PushUpRepState.DESCENDING;
        } else {
          // Started without prior TOP or reversed mid-ascent
          this._state = PushUpRepState.IDLE;
          this._isReady = false;
        }
      } else if (stage === PushUpStage.BOTTOM) {
        if (this._state === PushUpRepState.DESCENDING) {
          this._state = PushUpRepState.BOTTOM;
        } else {
          // Started at BOTTOM or skipped DESCENDING
          this._state = PushUpRepState.IDLE;
          this._isReady = false;
        }
      } else if (stage === PushUpStage.ASCENDING) {
        if (this._state === PushUpRepState.BOTTOM) {
          this._state = PushUpRepState.ASCENDING;
        } else {
          // Partial push-up reversal before BOTTOM or invalid start
          this._state = PushUpRepState.IDLE;
          this._isReady = false;
        }
      }
    }

    return {
      reps: this._reps,
      stage,
      repState: this._state,
      isCounting: this._state !== PushUpRepState.IDLE,
      isReady: this._isReady,
      repCompleted,
      selectedSide: this._selectedSide,
    };
  }
}
