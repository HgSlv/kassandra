import { Bounds } from './bounds';
import { Diagram, DiagramNode } from './diagram';
import { Frame } from './frame';
import { normalizeName } from './link-resolver';
import { Point } from './shape';
import { DESIGN_VIEWPORT, ViewBox, Viewport } from './viewport';

export interface FocusBounds {
  readonly bounds: Bounds;
  /** True when the focus is a group labelled with the diagram's own name. */
  readonly matchedName: boolean;
}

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
  readonly backdrop: Bounds;
}

/** A camera frame and the bounds of the target diagram it frames, in that diagram's own coordinates. */
export interface TargetFrame {
  readonly frame: Frame;
  readonly framedBounds: Bounds;
}

export const CHILD_FIT_RATIO = 0.9;
export const CHILD_CAMERA_FIT_PADDING = 0.85;
export const ROOT_CAMERA_FIT_PADDING = 0.88;
export const MIN_CAMERA_SCALE = 0.2;
/** Largest scale at which a leaf target's own coordinates are drawn in the design space. */
export const MAX_LEAF_ZOOM = 10;
/** Largest scale at which a target with children has its own coordinates drawn in the design space. */
export const MAX_PARENT_ZOOM = 20;
const BACKDROP_MARGIN = 10000;

/** Camera translation that brings `frame.center`, zoomed by `frame.scale`, to the centre of `viewport`. */
export function cameraTranslation(frame: Frame, viewport: Viewport = DESIGN_VIEWPORT): Point {
  return {
    x: viewport.width / 2 - frame.center.x * frame.scale,
    y: viewport.height / 2 - frame.center.y * frame.scale
  };
}

/** Computes child placement, camera frames and overlay windows from diagram geometry. */
export class CameraPlanner {
  private readonly focusCache = new Map<string, FocusBounds>();

  constructor(private readonly viewport: Viewport = DESIGN_VIEWPORT) {}

  /**
   * The group labelled with the diagram's name, else the largest group, else the content bounds.
   * Cached per diagram name.
   */
  focus(diagram: Diagram): FocusBounds {
    const cached = this.focusCache.get(diagram.name);
    if (cached) return cached;

    let focusBounds = diagram.contentBounds;
    let largestBounds = diagram.contentBounds;
    let largestArea = -1;
    let foundNameMatch = false;
    for (const group of diagram.groups) {
      const area = Bounds.area(group.bounds);
      if (area > largestArea) {
        largestArea = area;
        largestBounds = group.bounds;
      }
      if (group.labels.some((label) => normalizeName(label) === normalizeName(diagram.name))) {
        foundNameMatch = true;
        focusBounds = group.bounds;
        break;
      }
    }

    if (!foundNameMatch && largestArea > 0) {
      focusBounds = largestBounds;
    }

    const result = { bounds: focusBounds, matchedName: foundNameMatch };
    this.focusCache.set(diagram.name, result);
    return result;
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

    const backdrop = {
      x: viewBox.x - BACKDROP_MARGIN,
      y: viewBox.y - BACKDROP_MARGIN,
      width: viewBox.width + BACKDROP_MARGIN * 2,
      height: viewBox.height + BACKDROP_MARGIN * 2
    };

    return {
      childScale,
      wrapper,
      childWorld: composeWorldTransforms(parent, wrapperAsWorldTransform(wrapper)),
      backdrop
    };
  }

  /** What the camera frames of a target: its focus bounds when it is a leaf, its content bounds when it has children. */
  framedBounds(target: Diagram, targetHasChildren: boolean): Bounds {
    return targetHasChildren ? target.contentBounds : this.focus(target).bounds;
  }

  /**
   * Camera frame that centres the target's framed bounds, drawn where `targetWorld` puts them,
   * and fits them into the padded viewport. The scale is clamped so the target's own coordinates
   * are drawn at most MAX_LEAF_ZOOM (leaf) or MAX_PARENT_ZOOM times, and the camera scale is at
   * least MIN_CAMERA_SCALE.
   */
  targetFrame(target: Diagram, targetWorld: WorldTransform, targetHasChildren: boolean): TargetFrame {
    const framedBounds = this.framedBounds(target, targetHasChildren);
    const world = worldBounds(targetWorld, framedBounds);
    const fitScale = Math.min(
      (this.viewport.width * CHILD_CAMERA_FIT_PADDING) / world.width,
      (this.viewport.height * CHILD_CAMERA_FIT_PADDING) / world.height
    );
    const maxZoom = targetHasChildren ? MAX_PARENT_ZOOM : MAX_LEAF_ZOOM;
    const scale = Math.max(MIN_CAMERA_SCALE, Math.min(fitScale, maxZoom / targetWorld.scale));
    return {
      frame: { center: { x: world.x + world.width / 2, y: world.y + world.height / 2 }, scale },
      framedBounds
    };
  }

  /** Initial camera: the root's viewBox centred, scaled down to fit but never enlarged. */
  rootFrame(root: Diagram): Frame {
    const scale = Math.min(
      1,
      Math.min(
        (this.viewport.width * ROOT_CAMERA_FIT_PADDING) / root.viewBox.width,
        (this.viewport.height * ROOT_CAMERA_FIT_PADDING) / root.viewBox.height
      )
    );
    const viewBox = worldBounds(this.rootWorld(root), root.viewBox);
    return { center: { x: viewBox.x + viewBox.width / 2, y: viewBox.y + viewBox.height / 2 }, scale };
  }

  /** Padded window used when a diagram is shown full screen as an overlay. */
  overlayViewBox(base: Bounds): ViewBox {
    const horizontalPadding = Math.max(base.width * 0.14, 96);
    const topPadding = Math.max(base.height * 0.04, 56);
    const bottomPadding = Math.max(base.height * 0.08, 120);
    return {
      x: base.x - horizontalPadding,
      y: base.y - topPadding,
      width: base.width + horizontalPadding * 2,
      height: base.height + topPadding + bottomPadding
    };
  }
}
