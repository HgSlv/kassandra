import { Point } from '../geometry/transform';

/** The world point `center` is drawn at `screenCenter`, in the design space, with the zoom applied. */
export interface CameraView {
  readonly center: Point;
  readonly screenCenter: Point;
  readonly scale: number;
}
