/**
 * Bicep curl repetition counter based on sequential movement stages (STEP 6.1.2).
 *
 * Counts exactly one repetition for the complete, uninterrupted sequence:
 *     EXTENDED -> CURLING -> CONTRACTED -> LOWERING -> EXTENDED
 *
 * Direct TypeScript port of Python `doc/bicep_curl_counter.py`.
 *
 * NOTE: A counted repetition represents completion of a configured angular
 * movement cycle only. It does NOT establish correct technique, exercise safety,
 * or effective muscle activation.
 */

import {
  ArmSide,
  BicepCurlStage,
  DEFAULT_BICEP_CURL_ARM,
  type BicepCurlStageResult,
} from './bicepCurlStage.ts';

export const BicepCurlRepState = {
  IDLE: 'IDLE',
  CURLING: 'CURLING',
  CONTRACTED: 'CONTRACTED',
  LOWERING: 'LOWERING',
} as const;

export type BicepCurlRepState =
  (typeof BicepCurlRepState)[keyof typeof BicepCurlRepState];

export interface BicepCurlCounterResult {
  reps: number;
  stage: BicepCurlStage;
  repState: BicepCurlRepState;
  isCounting: boolean;
  isReady: boolean;
  repCompleted: boolean;
  selectedArm: ArmSide;
}

export class BicepCurlRepCounter {
  private _selectedArm: ArmSide;
  private _reps: number = 0;
  private _state: BicepCurlRepState = BicepCurlRepState.IDLE;
  private _isReady: boolean = false;
  private _lastStage: BicepCurlStage | null = null;

  constructor(selectedArm: ArmSide = DEFAULT_BICEP_CURL_ARM) {
    if (selectedArm !== ArmSide.LEFT && selectedArm !== ArmSide.RIGHT) {
      throw new Error(`Unsupported selectedArm: ${String(selectedArm)}`);
    }
    this._selectedArm = selectedArm;
  }

  get reps(): number {
    return this._reps;
  }

  get isCounting(): boolean {
    return this._state !== BicepCurlRepState.IDLE;
  }

  get isReady(): boolean {
    return this._isReady;
  }

  get repState(): BicepCurlRepState {
    return this._state;
  }

  get selectedArm(): ArmSide {
    return this._selectedArm;
  }

  /**
   * Abort any incomplete repetition and clear readiness while preserving
   * previously completed repetitions (used on tracking loss, camera switch,
   * or changing the selected arm mid-session).
   */
  abortIncompleteRep(): void {
    this._state = BicepCurlRepState.IDLE;
    this._isReady = false;
    this._lastStage = BicepCurlStage.UNKNOWN;
  }

  /**
   * Switch selected arm (`LEFT` or `RIGHT`). Immediately aborts any incomplete
   * repetition while preserving completed repetitions.
   */
  setSelectedArm(arm: ArmSide): boolean {
    if (arm !== ArmSide.LEFT && arm !== ArmSide.RIGHT) {
      throw new Error(`Unsupported selectedArm: ${String(arm)}`);
    }
    if (arm !== this._selectedArm) {
      this._selectedArm = arm;
      this.abortIncompleteRep();
      return true;
    }
    return false;
  }

  /**
   * Explicit reset clearing completed repetitions and all internal state.
   */
  reset(): void {
    this._reps = 0;
    this._state = BicepCurlRepState.IDLE;
    this._isReady = false;
    this._lastStage = null;
  }

  /**
   * Process the current bicep curl stage and update repetition count if a
   * complete `EXTENDED -> CURLING -> CONTRACTED -> LOWERING -> EXTENDED`
   * cycle finishes.
   */
  update(
    stageInput: BicepCurlStage | BicepCurlStageResult
  ): BicepCurlCounterResult {
    let stage: BicepCurlStage;
    let isDuplicateTimestamp = false;

    if (typeof stageInput === 'object' && stageInput !== null) {
      stage = stageInput.stage;
      isDuplicateTimestamp =
        stageInput.timestampDiscontinuity === 'duplicate';
      if (stageInput.selectedArm !== this._selectedArm) {
        this._selectedArm = stageInput.selectedArm;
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
        isCounting: this._state !== BicepCurlRepState.IDLE,
        isReady: this._isReady,
        repCompleted: false,
        selectedArm: this._selectedArm,
      };
    }

    let repCompleted = false;

    if (stage === BicepCurlStage.UNKNOWN) {
      this.abortIncompleteRep();
      return {
        reps: this._reps,
        stage,
        repState: this._state,
        isCounting: false,
        isReady: false,
        repCompleted: false,
        selectedArm: this._selectedArm,
      };
    }

    const isTransition = stage !== this._lastStage;
    this._lastStage = stage;

    if (isTransition) {
      if (stage === BicepCurlStage.EXTENDED) {
        if (this._state === BicepCurlRepState.LOWERING) {
          this._reps += 1;
          repCompleted = true;
        }
        this._state = BicepCurlRepState.IDLE;
        this._isReady = true;
      } else if (stage === BicepCurlStage.CURLING) {
        if (this._isReady && this._state === BicepCurlRepState.IDLE) {
          this._state = BicepCurlRepState.CURLING;
        } else {
          // Started without prior EXTENDED or reversed mid-lowering
          this._state = BicepCurlRepState.IDLE;
          this._isReady = false;
        }
      } else if (stage === BicepCurlStage.CONTRACTED) {
        if (this._state === BicepCurlRepState.CURLING) {
          this._state = BicepCurlRepState.CONTRACTED;
        } else {
          // Started in CONTRACTED or skipped CURLING
          this._state = BicepCurlRepState.IDLE;
          this._isReady = false;
        }
      } else if (stage === BicepCurlStage.LOWERING) {
        if (this._state === BicepCurlRepState.CONTRACTED) {
          this._state = BicepCurlRepState.LOWERING;
        } else {
          // Partial curl reversal before CONTRACTED or invalid start
          this._state = BicepCurlRepState.IDLE;
          this._isReady = false;
        }
      }
    }

    return {
      reps: this._reps,
      stage,
      repState: this._state,
      isCounting: this._state !== BicepCurlRepState.IDLE,
      isReady: this._isReady,
      repCompleted,
      selectedArm: this._selectedArm,
    };
  }
}
