import { Point } from '../geometry/transform';

export interface CameraView {
  readonly centerInWorld: Point;
  readonly centerInDesignSpace: Point;
  readonly scale: number;
}
