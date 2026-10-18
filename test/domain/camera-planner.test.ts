import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CameraPlanner,
  cameraTranslation,
  CHILD_CAMERA_FIT_PADDING,
  DESIGN_VIEWPORT,
  Diagram,
  DiagramNode,
  ROOT_CAMERA_FIT_PADDING,
  WorldTransform
} from '../../src/domain';

const approx = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${actual} to be close to ${expected}`);

const square = (name: string, size: number, groups: Diagram['groups'] = []): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox: { x: 0, y: 0, width: size, height: size },
  contentBounds: { x: 0, y: 0, width: size, height: size },
  nodes: [],
  groups
});

const linkingNode: DiagramNode = {
  index: 0,
  labels: ['child'],
  frame: { x: 0, y: 0, width: 200, height: 100 },
  translate: { x: 10, y: 20 }
};

const rootTransform: WorldTransform = { x: 0, y: 0, scale: 1 };

describe('CameraPlanner child placement and frame', () => {
  it('fits and centers a leaf child inside the node and frames it', () => {
    const planner = new CameraPlanner();
    const child = square('child', 100);
    const placement = planner.placeChild(linkingNode, child, rootTransform, false);

    // scale = min(200/100, 100/100) * 0.9; offset centers the 90x90 child in the 200x100 frame.
    approx(placement.childScale, 0.9);
    approx(placement.offset.x, 55);
    approx(placement.offset.y, 5);
    assert.deepEqual(placement.nodeOrigin, { x: 10, y: 20 });
    approx(placement.childWorld.x, 65);
    approx(placement.childWorld.y, 25);
    approx(placement.childWorld.scale, 0.9);
    assert.equal(placement.wrapper.contentOffset, null);
    assert.deepEqual(placement.backdrop, { x: -10000, y: -10000, width: 20100, height: 20100 });

    const frame = planner.childFrame(placement, child, rootTransform, false);
    // world size 90x90: min(1200*0.85/90, 800*0.85/90) = 680/90; center = origin + offset + 50*0.9.
    approx(frame.scale, (DESIGN_VIEWPORT.height * CHILD_CAMERA_FIT_PADDING) / 90);
    approx(frame.scale, 680 / 90);
    approx(frame.center.x, 110);
    approx(frame.center.y, 70);
  });

  it('clamps the camera scale to 10 for leaves and 20 for diagrams with children', () => {
    const planner = new CameraPlanner();
    const tinyFocus = square('tiny', 100, [{ bounds: { x: 0, y: 0, width: 1, height: 1 }, labels: [] }]);
    const placement = planner.placeChild(linkingNode, tinyFocus, rootTransform, false);
    assert.equal(planner.childFrame(placement, tinyFocus, rootTransform, false).scale, 10);

    const tinyContent: Diagram = { ...square('tiny-parent', 100), contentBounds: { x: 0, y: 0, width: 1, height: 1 } };
    const parentPlacement = planner.placeChild(linkingNode, tinyContent, rootTransform, true);
    assert.equal(planner.childFrame(parentPlacement, tinyContent, rootTransform, true).scale, 20);
  });

  it('clamps the camera scale to at least 0.2', () => {
    const planner = new CameraPlanner();
    const child = square('child', 100);
    const placement = planner.placeChild(linkingNode, child, { x: 0, y: 0, scale: 1000 }, false);
    assert.equal(planner.childFrame(placement, child, { x: 0, y: 0, scale: 1000 }, false).scale, 0.2);
  });
});

describe('CameraPlanner focus, root frame and overlays', () => {
  it('focuses on the group named after the diagram, else the largest group', () => {
    const planner = new CameraPlanner();
    const named = square('Orders', 500, [
      { bounds: { x: 0, y: 0, width: 400, height: 400 }, labels: ['Big'] },
      { bounds: { x: 10, y: 10, width: 50, height: 50 }, labels: ['orders'] }
    ]);
    assert.deepEqual(planner.focus(named), { bounds: { x: 10, y: 10, width: 50, height: 50 }, matchedName: true });

    const unnamed = square('Other', 500, [
      { bounds: { x: 0, y: 0, width: 10, height: 10 }, labels: [] },
      { bounds: { x: 5, y: 5, width: 300, height: 100 }, labels: [] }
    ]);
    assert.deepEqual(planner.focus(unnamed), { bounds: { x: 5, y: 5, width: 300, height: 100 }, matchedName: false });
  });

  it('centers the root and never enlarges it', () => {
    const planner = new CameraPlanner();
    assert.deepEqual(planner.rootFrame(square('small', 100)), { center: { x: 50, y: 50 }, scale: 1 });
    const large = planner.rootFrame(square('large', 1408));
    approx(large.scale, (DESIGN_VIEWPORT.height * ROOT_CAMERA_FIT_PADDING) / 1408);
    approx(large.scale, 0.5);
  });

  it('fits into the injected viewport instead of the design space', () => {
    const planner = new CameraPlanner({ width: 2000, height: 2000 });
    approx(planner.rootFrame(square('large', 4000)).scale, (2000 * ROOT_CAMERA_FIT_PADDING) / 4000);
  });

  it('pads the overlay view box with minimum margins', () => {
    const planner = new CameraPlanner();
    assert.deepEqual(planner.overlayViewBox({ x: 0, y: 0, width: 100, height: 100 }), {
      x: -96,
      y: -56,
      width: 292,
      height: 276
    });
  });
});

describe('cameraTranslation', () => {
  it('is the 1200x800 design space', () => {
    assert.deepEqual(DESIGN_VIEWPORT, { width: 1200, height: 800 });
  });

  it('brings the frame centre, zoomed, to the centre of the design space', () => {
    // translate(600 - cx*s, 400 - cy*s) for centre (110, 70) at scale 2.
    assert.deepEqual(cameraTranslation({ center: { x: 110, y: 70 }, scale: 2 }), { x: 380, y: 260 });
    assert.deepEqual(cameraTranslation({ center: { x: 0, y: 0 }, scale: 1 }), { x: 600, y: 400 });
  });

  it('centres in a given viewport', () => {
    assert.deepEqual(cameraTranslation({ center: { x: 10, y: 20 }, scale: 3 }, { width: 100, height: 60 }), {
      x: 20,
      y: -30
    });
  });
});
