import { Bounds } from './bounds';
import { Diagram, DiagramNode, nodeBounds } from './diagram';
import { Frame } from './frame';
import { normalizeName } from './link-resolver';
import { Point } from './shape';
import { DESIGN_FIT_AREA, DESIGN_VIEWPORT, fitArea, Viewport } from './viewport';

/**
 * Uniform scale plus translation, as the wrappers and the root `<svg>` apply them: a point p of
 * the diagram's own coordinates lands at (x + scale * p.x, y + scale * p.y) in the outer system.
 * Relative to world (camera) space, it is where the diagram is drawn before the camera moves.
 */
export interface WorldTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** The transform that applies `inner` first, then `outer`. */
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

/**
 * Transform of the wrapper group that places a child diagram inside its parent node:
 * `translate(translate) scale(scale) translate(contentOffset)`, in the parent's coordinates.
 */
export interface ChildWrapperTransform {
  readonly translate: Point;
  readonly scale: number;
  /** Moves the child's viewBox origin to 0,0, as its own `<svg>` would. */
  readonly contentOffset: Point;
}

export function wrapperAsWorldTransform({ translate, scale, contentOffset }: ChildWrapperTransform): WorldTransform {
  return { x: translate.x + scale * contentOffset.x, y: translate.y + scale * contentOffset.y, scale };
}

/** Where a child diagram sits inside the node of its parent that links to it. */
export interface ChildPlacement {
  /** Scale of the child's coordinates relative to its parent's. */
  readonly childScale: number;
  readonly wrapper: ChildWrapperTransform;
  /** The child's coordinates in world space: the parent's world transform composed with the wrapper's. */
  readonly childWorld: WorldTransform;
  /** The child's own frame, its viewBox, in its own coordinates: drawn behind it so it covers the node. */
  readonly backdrop: Bounds;
  /**
   * The whole node frame, in the child's own coordinates: drawn behind the backdrop so a child whose
   * aspect differs from its node's hides the rest of the node (its label) when revealed.
   */
  readonly cover: Bounds;
}

/** A camera frame and the bounds of the target diagram it frames, in that diagram's own coordinates. */
export interface TargetFrame {
  readonly frame: Frame;
  readonly framedBounds: Bounds;
}

export const CHILD_FIT_RATIO = 0.9;
export const CHILD_CAMERA_FIT_PADDING = 0.95;
export const ROOT_CAMERA_FIT_PADDING = 0.95;
/** Largest scale at which the root diagram is drawn, so a diagram of one or two nodes does not become giant. */
export const MAX_ROOT_ZOOM = 3;
export const MIN_CAMERA_SCALE = 0.2;
/** Largest scale at which a leaf target's own coordinates are drawn in the design space. */
export const MAX_LEAF_ZOOM = 10;
/** Largest scale at which a target with children has its own coordinates drawn in the design space. */
export const MAX_PARENT_ZOOM = 20;

/** Camera translation that brings `frame.center`, zoomed by `frame.scale`, to the centre of `area`. */
export function cameraTranslation(frame: Frame, area: Bounds = DESIGN_FIT_AREA): Point {
  return {
    x: area.x + area.width / 2 - frame.center.x * frame.scale,
    y: area.y + area.height / 2 - frame.center.y * frame.scale
  };
}

/** Computes child placement and camera frames from diagram geometry. */
export class CameraPlanner {
  private readonly area: Bounds;

  /** Fits every view into the viewport below the chrome band. */
  constructor(viewport: Viewport = DESIGN_VIEWPORT) {
    this.area = fitArea(viewport);
  }

  /** Bounds of the first group labelled with the diagram's own name, or null when there is none. */
  namedFocus(diagram: Diagram): Bounds | null {
    const name = normalizeName(diagram.name);
    const named = diagram.groups.find((group) => group.labels.some((label) => normalizeName(label) === name));
    return named ? named.bounds : null;
  }

  /** The root `<svg>` draws its viewBox origin at the world origin. */
  rootWorld(root: Diagram): WorldTransform {
    return { x: -root.viewBox.x, y: -root.viewBox.y, scale: 1 };
  }

  /** Fits the child's viewBox, scaled by CHILD_FIT_RATIO, centred in the node frame. */
  placeChild(node: DiagramNode, child: Diagram, parent: WorldTransform): ChildPlacement {
    const { frame, translate } = node;
    const { viewBox } = child;
    const childScale = Math.min(frame.width / viewBox.width, frame.height / viewBox.height) * CHILD_FIT_RATIO;

    const wrapper = {
      translate: {
        x: translate.x + frame.x + (frame.width - viewBox.width * childScale) / 2,
        y: translate.y + frame.y + (frame.height - viewBox.height * childScale) / 2
      },
      scale: childScale,
      contentOffset: { x: -viewBox.x, y: -viewBox.y }
    };

    return {
      childScale,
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

  /**
   * What the camera frames of a target: a leaf with a group labelled with its own name frames that
   * group; every other target frames its whole drawing, the content bounds enclosed with every
   * node frame (nodes drawn as paths are not content shapes).
   */
  framedBounds(target: Diagram, targetHasChildren: boolean): Bounds {
    const namedFocus = targetHasChildren ? null : this.namedFocus(target);
    if (namedFocus) return namedFocus;
    return Bounds.enclosing([target.contentBounds, ...target.nodes.map(nodeBounds)]) ?? target.contentBounds;
  }

  /**
   * Camera frame that centres the target's framed bounds, drawn where `targetWorld` puts them,
   * and fits them into the padded area below the chrome band. The scale is clamped so the target's own coordinates
   * are drawn at most MAX_LEAF_ZOOM (leaf) or MAX_PARENT_ZOOM times, and the camera scale is at
   * least MIN_CAMERA_SCALE.
   */
  targetFrame(target: Diagram, targetWorld: WorldTransform, targetHasChildren: boolean): TargetFrame {
    const framedBounds = this.framedBounds(target, targetHasChildren);
    const world = worldBounds(targetWorld, framedBounds);
    const fitScale = Math.min(
      (this.area.width * CHILD_CAMERA_FIT_PADDING) / world.width,
      (this.area.height * CHILD_CAMERA_FIT_PADDING) / world.height
    );
    const maxZoom = targetHasChildren ? MAX_PARENT_ZOOM : MAX_LEAF_ZOOM;
    const scale = Math.max(MIN_CAMERA_SCALE, Math.min(fitScale, maxZoom / targetWorld.scale));
    return {
      frame: { center: { x: world.x + world.width / 2, y: world.y + world.height / 2 }, scale },
      framedBounds
    };
  }

  /**
   * Initial camera: the root's viewBox, which is all of the root that shows (its `<svg>` clips to it)
   * and includes titles that sit outside the content shapes, centred and fitted into the padded
   * area below the chrome band, drawn at most MAX_ROOT_ZOOM times.
   */
  rootFrame(root: Diagram): Frame {
    const viewBox = worldBounds(this.rootWorld(root), root.viewBox);
    const fitScale = Math.min(
      (this.area.width * ROOT_CAMERA_FIT_PADDING) / viewBox.width,
      (this.area.height * ROOT_CAMERA_FIT_PADDING) / viewBox.height
    );
    return {
      center: { x: viewBox.x + viewBox.width / 2, y: viewBox.y + viewBox.height / 2 },
      scale: Math.min(MAX_ROOT_ZOOM, fitScale)
    };
  }
}
