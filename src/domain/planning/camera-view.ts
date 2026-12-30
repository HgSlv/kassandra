import { Point } from '../geometry/transform';

/** The world point brought to the screen centre, and the zoom applied. */
export interface CameraView {
  readonly center: Point;
  readonly scale: number;
}
