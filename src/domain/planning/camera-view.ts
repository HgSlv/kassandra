import { Point } from '../geometry/transform';

/** A camera target: the world point brought to the screen center, and the zoom applied. */
export interface CameraView {
  readonly center: Point;
  readonly scale: number;
}
