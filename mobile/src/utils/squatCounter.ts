/**
 * Squat repetition counter based on sequential movement stages.
 *
 * Counts exactly one repetition for the complete, uninterrupted sequence:
 *     STANDING -> DESCENDING -> BOTTOM -> ASCENDING -> STANDING
 *
 * Direct TypeScript port of Python `doc/squat_counter.py`.
 */

import { SquatStage, SquatStageResult } from './squatStage';

export const RepState = {
  IDLE: 'IDLE',
  DESCENDING: 'DESCENDING',
  BOTTOM: 'BOTTOM',
  ASCENDING: 'ASCENDING',
} as const;

export type RepState = (typeof RepState)[keyof typeof RepState];

export interface SquatCounterResult {
  reps: number;
  stage: SquatStage;
  isCounting: boolean;
  repCompleted: boolean;
}

export class SquatRepCounter {
  private _reps: number = 0;
  private _state: RepState = RepState.IDLE;
  private _isReady: boolean = false;
  private _lastStage: SquatStage | null = null;

  get reps(): number {
    return this._reps;
  }

  get isCounting(): boolean {
    return this._state !== RepState.IDLE;
  }

  get repState(): RepState {
    return this._state;
  }

  get isReady(): boolean {
    return this._isReady;
  }

  reset(): void {
    this._reps = 0;
    this._state = RepState.IDLE;
    this._isReady = false;
    this._lastStage = null;
  }

  /**
   * Process the current squat stage and update rep count if a valid
   * cycle completes.
   */
  update(stageInput: SquatStage | SquatStageResult): SquatCounterResult {
    const stage = typeof stageInput === 'object' && stageInput !== null
      ? stageInput.stage
      : stageInput;

    let repCompleted = false;

    // Conservative tracking-loss handling: any UNKNOWN immediately aborts progress
    if (stage === SquatStage.UNKNOWN) {
      this._state = RepState.IDLE;
      this._isReady = false;
      this._lastStage = SquatStage.UNKNOWN;
      return {
        reps: this._reps,
        stage,
        isCounting: false,
        repCompleted: false,
      };
    }

    // Detect state transitions (ignore repeated state updates)
    const isTransition = stage !== this._lastStage;
    this._lastStage = stage;

    if (isTransition) {
      if (stage === SquatStage.STANDING) {
        if (this._state === RepState.ASCENDING) {
          // Completed full sequence: STANDING -> DESCENDING -> BOTTOM -> ASCENDING -> STANDING
          this._reps += 1;
          repCompleted = true;
        }
        // User is in STANDING, ready for a new rep
        this._state = RepState.IDLE;
        this._isReady = true;
      } else if (stage === SquatStage.DESCENDING) {
        if (this._isReady && this._state === RepState.IDLE) {
          this._state = RepState.DESCENDING;
        } else {
          // Invalid sequence (e.g. descending from ASCENDING or without prior STANDING)
          this._state = RepState.IDLE;
          this._isReady = false;
        }
      } else if (stage === SquatStage.BOTTOM) {
        if (this._state === RepState.DESCENDING) {
          this._state = RepState.BOTTOM;
        } else {
          // Skipped DESCENDING or unexpected jump
          this._state = RepState.IDLE;
          this._isReady = false;
        }
      } else if (stage === SquatStage.ASCENDING) {
        if (this._state === RepState.BOTTOM) {
          this._state = RepState.ASCENDING;
        } else {
          // Incomplete movement (e.g. reversed upward from DESCENDING before hitting BOTTOM)
          this._state = RepState.IDLE;
          this._isReady = false;
        }
      }
    }

    return {
      reps: this._reps,
      stage,
      isCounting: this._state !== RepState.IDLE,
      repCompleted,
    };
  }
}
