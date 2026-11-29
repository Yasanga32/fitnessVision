/**
 * Core type definitions for MediaPipe Pose detection in React Native.
 */

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
  presence?: number;
}

export interface Dims {
  width: number;
  height: number;
}
