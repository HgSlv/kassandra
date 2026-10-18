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

/** Position and scale of a diagram's coordinate system in world (camera) space. */
export interface WorldTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Transform of the wrapper group that places a child diagram inside its parent node. */
export interface ChildWrapperTransform {
  readonly translate: Point;
  readonly scale: number;
  /** Shift that moves the child's viewBox origin to 0,0; null leaves it unshifted. */
  readonly contentOffset: Point | null;
}

/** Where a child diagram sits inside the node of its parent that links to it. */
export interface ChildPlacement {
  /** World position of the node frame's top-left corner. */
  readonly nodeOrigin: Point;
  /** Offset that centers the scaled child inside the node frame, in parent units. */
  readonly offset: Point;
  readonly childScale: number;
  readonly childWorld: WorldTransform;
  readonly wrapper: ChildWrapperTransform;
  readonly backdrop: Bounds;
}

export const CHILD_FIT_RATIO = 0.9;
export const CHILD_CAMERA_FIT_PADDING = 0.85;
export const ROOT_CAMERA_FIT_PADDING = 0.88;
export const MIN_CAMERA_SCALE = 0.2;
export const MAX_LEAF_CAMERA_SCALE = 10;
export const MAX_PARENT_CAMERA_SCALE = 20;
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

  placeChild(node: DiagramNode, child: Diagram, parent: WorldTransform, childHasChildren: boolean): ChildPlacement {
    const { frame, translate } = node;
    const nodeOrigin = {
      x: parent.x + (translate.x + frame.x) * parent.scale,
      y: parent.y + (translate.y + frame.y) * parent.scale
    };

    const scaleX = frame.width / child.viewBox.width;
    const scaleY = frame.height / child.viewBox.height;
    const childScale = Math.min(scaleX, scaleY) * CHILD_FIT_RATIO;

    const offset = {
      x: (frame.width - child.viewBox.width * childScale) / 2,
      y: (frame.height - child.viewBox.height * childScale) / 2
    };

    const childWorld = {
      x: nodeOrigin.x + offset.x * parent.scale,
      y: nodeOrigin.y + offset.y * parent.scale,
      scale: parent.scale * childScale
    };

    const finalX = frame.x + offset.x;
    const finalY = frame.y + offset.y;
    const wrapper = {
      translate: { x: translate.x + finalX, y: translate.y + finalY },
      scale: childScale,
      contentOffset: childHasChildren ? { x: -child.viewBox.x, y: -child.viewBox.y } : null
    };

    const backdrop = {
      x: child.viewBox.x - BACKDROP_MARGIN,
      y: child.viewBox.y - BACKDROP_MARGIN,
      width: child.viewBox.width + BACKDROP_MARGIN * 2,
      height: child.viewBox.height + BACKDROP_MARGIN * 2
    };

    return { nodeOrigin, offset, childScale, childWorld, wrapper, backdrop };
  }

  /** Camera frame that zooms onto a child diagram placed by `placement` inside a parent at `parent`. */
  childFrame(
    placement: ChildPlacement,
    child: Diagram,
    parent: WorldTransform,
    childHasChildren: boolean
  ): Frame {
    const { nodeOrigin, offset, childScale } = placement;
    const childFocus = this.focus(child);
    const focusBounds = childFocus.bounds;
    const frameBounds = childHasChildren ? child.contentBounds : focusBounds;

    const childWorldWidth = frameBounds.width * parent.scale * childScale;
    const childWorldHeight = frameBounds.height * parent.scale * childScale;
    const rawCameraScale = Math.min(
      (this.viewport.width * CHILD_CAMERA_FIT_PADDING) / childWorldWidth,
      (this.viewport.height * CHILD_CAMERA_FIT_PADDING) / childWorldHeight
    );
    const maxCameraScale = childHasChildren ? MAX_PARENT_CAMERA_SCALE : MAX_LEAF_CAMERA_SCALE;
    const scale = Math.max(MIN_CAMERA_SCALE, Math.min(rawCameraScale, maxCameraScale));

    const contentCenterX = focusBounds.x + focusBounds.width / 2;
    const contentCenterY = focusBounds.y + focusBounds.height / 2;
    const centerX =
      nodeOrigin.x +
      (offset.x + (contentCenterX - (childHasChildren ? child.viewBox.x : 0)) * childScale) * parent.scale;
    const focusBiasY =
      childHasChildren && childFocus.matchedName
        ? Math.max(0, focusBounds.y - child.contentBounds.y) * parent.scale * childScale
        : 0;
    const centerY =
      nodeOrigin.y +
      (offset.y + (contentCenterY - (childHasChildren ? child.viewBox.y : 0)) * childScale) * parent.scale +
      focusBiasY;

    return { center: { x: centerX, y: centerY }, scale };
  }

  /** Initial camera: the root diagram centered, scaled down to fit but never enlarged. */
  rootFrame(root: Diagram): Frame {
    const scale = Math.min(
      1,
      Math.min(
        (this.viewport.width * ROOT_CAMERA_FIT_PADDING) / root.viewBox.width,
        (this.viewport.height * ROOT_CAMERA_FIT_PADDING) / root.viewBox.height
      )
    );
    const centerX = root.contentBounds.x + root.contentBounds.width / 2;
    const centerY = root.contentBounds.y + root.contentBounds.height / 2;
    return { center: { x: centerX, y: centerY }, scale };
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
