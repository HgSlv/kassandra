import { Bounds } from '../geometry/bounds';
import { Diagram, DiagramNode, nodeBounds } from '../diagram';
import { CameraView } from './camera-view';
import { Point } from '../geometry/transform';
import { LANDSCAPE_FIT_AREA, PORTRAIT_FIT_AREA, PORTRAIT_VIEWPORT } from '../geometry/viewport';

/** Where a diagram is drawn before the camera moves: its point p lands at (x + scale * p.x, y + scale * p.y). */
export interface WorldTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Applies `inner` first, then `outer`. */
export function composeWorldTransforms(outer: WorldTransform, inner: WorldTransform): WorldTransform {
  return { x: outer.x + outer.scale * inner.x, y: outer.y + outer.scale * inner.y, scale: outer.scale * inner.scale };
}

export function worldBounds(transform: WorldTransform, bounds: Bounds): Bounds {
  return {
    x: transform.x + transform.scale * bounds.x,
    y: transform.y + transform.scale * bounds.y,
    width: bounds.width * transform.scale,
    height: bounds.height * transform.scale
  };
}

/** `translate(translate) scale(scale) translate(contentOffset)`, in the parent's coordinates. */
export interface ChildWrapperTransform {
  readonly translate: Point;
  readonly scale: number;
  /** Moves the child's viewBox origin to 0,0, as its own `<svg>` would. */
  readonly contentOffset: Point;
}

export function wrapperAsWorldTransform({ translate, scale, contentOffset }: ChildWrapperTransform): WorldTransform {
  return { x: translate.x + scale * contentOffset.x, y: translate.y + scale * contentOffset.y, scale };
}

export interface ChildPlacement {
  readonly wrapper: ChildWrapperTransform;
  readonly childWorld: WorldTransform;
  /** Drawn behind the child, in its own coordinates, so it covers the node. */
  readonly backdrop: Bounds;
  /** Drawn behind the backdrop to hide the rest of a node whose aspect differs from the child's. */
  readonly cover: Bounds;
}

/** `portrait` is for upright windows, such as a phone's, where the design space fills only a third of the height. */
export interface CameraViews {
  readonly landscape: CameraView;
  readonly portrait: CameraView;
}

export interface TargetView {
  readonly views: CameraViews;
  /** In the target diagram's own coordinates. */
  readonly framedBounds: Bounds;
}

export const CHILD_FIT_RATIO = 0.9;
export const CHILD_CAMERA_FIT_PADDING = 0.95;
export const ROOT_CAMERA_FIT_PADDING = 0.95;
/** Keeps a diagram of one or two nodes from becoming giant. */
export const MAX_ROOT_ZOOM = 3;
export const MIN_CAMERA_SCALE = 0.2;
/** Limits on how large a target's own coordinates are drawn in the design space. */
export const MAX_LEAF_ZOOM = 10;
export const MAX_PARENT_ZOOM = 20;
/** Draws Mermaid's 16px text at about 18px on a phone, where a leaf would otherwise reach 50px. */
export const MAX_PORTRAIT_ZOOM = 3.5;

const centreOf = ({ x, y, width, height }: Bounds): Point => ({ x: x + width / 2, y: y + height / 2 });

export function cameraTranslation({ centerInWorld, centerInDesignSpace, scale }: CameraView): Point {
  return {
    x: centerInDesignSpace.x - centerInWorld.x * scale,
    y: centerInDesignSpace.y - centerInWorld.y * scale
  };
}

type Size = Pick<Bounds, 'width' | 'height'>;

const fitScale = (size: Size, available: Size): number =>
  Math.min(available.width / size.width, available.height / size.height);

const cameraFitScale = (size: Size, area: Size, padding: number): number =>
  fitScale(size, { width: area.width * padding, height: area.height * padding });

const landscapeView = (boundsInWorld: Bounds, scale: number): CameraView => ({
  centerInWorld: centreOf(boundsInWorld),
  centerInDesignSpace: centreOf(LANDSCAPE_FIT_AREA),
  scale
});

function portraitView(boundsInWorld: Bounds, worldScale: number, fitArea: Bounds, padding: number): CameraView {
  const scale = Math.min(cameraFitScale(boundsInWorld, fitArea, padding), MAX_PORTRAIT_ZOOM / worldScale);
  const windowCentre = centreOf(PORTRAIT_VIEWPORT);
  const topmostCentreYInFitArea = fitArea.y + (boundsInWorld.height * scale) / 2;
  return {
    centerInWorld: centreOf(boundsInWorld),
    centerInDesignSpace: { x: windowCentre.x, y: Math.max(windowCentre.y, topmostCentreYInFitArea) },
    scale
  };
}

/** The root `<svg>` draws its viewBox origin at the world origin. */
export function rootWorldTransform(root: Diagram): WorldTransform {
  return { x: -root.viewBox.x, y: -root.viewBox.y, scale: 1 };
}

export function placeChild(node: DiagramNode, child: Diagram, parent: WorldTransform): ChildPlacement {
  const frame = nodeBounds(node);
  const { viewBox } = child;
  const childScale = fitScale(viewBox, frame) * CHILD_FIT_RATIO;

  const wrapper = {
    translate: {
      x: frame.x + (frame.width - viewBox.width * childScale) / 2,
      y: frame.y + (frame.height - viewBox.height * childScale) / 2
    },
    scale: childScale,
    contentOffset: { x: -viewBox.x, y: -viewBox.y }
  };

  return {
    wrapper,
    childWorld: composeWorldTransforms(parent, wrapperAsWorldTransform(wrapper)),
    backdrop: { x: viewBox.x, y: viewBox.y, width: viewBox.width, height: viewBox.height },
    cover: {
      x: viewBox.x - (frame.width / childScale - viewBox.width) / 2,
      y: viewBox.y - (frame.height / childScale - viewBox.height) / 2,
      width: frame.width / childScale,
      height: frame.height / childScale
    }
  };
}

/** The viewBox holds titles outside the content shapes, and nodes drawn as paths are not content shapes. */
function framedBoundsOf(target: Diagram): Bounds {
  return Bounds.enclosing([target.viewBox, target.contentBounds, ...target.nodes.map(nodeBounds)]) ?? target.viewBox;
}

export function frameTarget(target: Diagram, targetWorld: WorldTransform, targetHasChildren: boolean): TargetView {
  const framedBounds = framedBoundsOf(target);
  const boundsInWorld = worldBounds(targetWorld, framedBounds);
  const maxZoom = targetHasChildren ? MAX_PARENT_ZOOM : MAX_LEAF_ZOOM;
  const scale = Math.max(
    MIN_CAMERA_SCALE,
    Math.min(cameraFitScale(boundsInWorld, LANDSCAPE_FIT_AREA, CHILD_CAMERA_FIT_PADDING), maxZoom / targetWorld.scale)
  );
  return {
    views: {
      landscape: landscapeView(boundsInWorld, scale),
      portrait: portraitView(boundsInWorld, targetWorld.scale, PORTRAIT_FIT_AREA, CHILD_CAMERA_FIT_PADDING)
    },
    framedBounds
  };
}

/** Frames only the viewBox: the root's `<svg>` clips to it. */
export function frameRoot(root: Diagram): CameraViews {
  const rootWorld = rootWorldTransform(root);
  const viewBoxInWorld = worldBounds(rootWorld, root.viewBox);
  return {
    landscape: landscapeView(
      viewBoxInWorld,
      Math.min(MAX_ROOT_ZOOM, cameraFitScale(viewBoxInWorld, LANDSCAPE_FIT_AREA, ROOT_CAMERA_FIT_PADDING))
    ),
    portrait: portraitView(viewBoxInWorld, rootWorld.scale, PORTRAIT_VIEWPORT, ROOT_CAMERA_FIT_PADDING)
  };
}
