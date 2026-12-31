import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cameraTranslation,
  CHILD_CAMERA_FIT_PADDING,
  NAV_BAND_HEIGHT,
  composeWorldTransforms,
  DESIGN_FIT_AREA,
  DESIGN_VIEWPORT,
  Diagram,
  DiagramNode,
  frameRoot,
  frameTarget,
  MAX_ROOT_ZOOM,
  placeChild,
  ROOT_CAMERA_FIT_PADDING,
  rootWorldTransform,
  worldBounds,
  wrapperAsWorldTransform,
  WorldTransform
} from '../../src/domain';

const approx = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${actual} to be close to ${expected}`);

const square = (name: string, size: number): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox: { x: 0, y: 0, width: size, height: size },
  contentBounds: { x: 0, y: 0, width: size, height: size },
  nodes: []
});

const linkingNode: DiagramNode = {
  index: 0,
  labels: ['child'],
  frame: { x: 0, y: 0, width: 200, height: 100 },
  translate: { x: 10, y: 20 }
};

const rootTransform: WorldTransform = { x: 0, y: 0, scale: 1 };

const node = (frame: DiagramNode['frame'], translate: DiagramNode['translate']): DiagramNode => ({
  index: 0,
  labels: [],
  frame,
  translate
});

const diagram = (name: string, viewBox: Diagram['viewBox'], contentBounds: Diagram['contentBounds']): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox,
  contentBounds,
  nodes: []
});

const approxBounds = (actual: Diagram['viewBox'], expected: Diagram['viewBox']) => {
  approx(actual.x, expected.x);
  approx(actual.y, expected.y);
  approx(actual.width, expected.width);
  approx(actual.height, expected.height);
};

describe('world transforms', () => {
  it('composes inner first, then outer', () => {
    assert.deepEqual(composeWorldTransforms({ x: 10, y: 20, scale: 2 }, { x: 3, y: 4, scale: 0.5 }), {
      x: 16,
      y: 28,
      scale: 1
    });
  });

  it('maps bounds and reads a wrapper as one transform', () => {
    assert.deepEqual(worldBounds({ x: 10, y: 20, scale: 2 }, { x: 1, y: -1, width: 5, height: 3 }), {
      x: 12,
      y: 18,
      width: 10,
      height: 6
    });
    // translate(100, 50) scale(0.5) translate(0, 70): (0, -70) lands on (100, 50).
    assert.deepEqual(
      wrapperAsWorldTransform({ translate: { x: 100, y: 50 }, scale: 0.5, contentOffset: { x: 0, y: 70 } }),
      { x: 100, y: 85, scale: 0.5 }
    );
  });
});

describe('camera planner child placement and view', () => {
  it('fits and centers a leaf child inside the node and frames it', () => {
    const child = square('child', 100);
    const placement = placeChild(linkingNode, child, rootTransform);

    // scale = min(200/100, 100/100) * 0.9; the 90x90 child is centred in the 200x100 frame at (10, 20).
    approx(placement.wrapper.scale, 0.9);
    approx(placement.wrapper.translate.x, 65);
    approx(placement.wrapper.translate.y, 25);
    assert.deepEqual(placement.wrapper.contentOffset, { x: -0, y: -0 });
    approx(placement.childWorld.x, 65);
    approx(placement.childWorld.y, 25);
    approx(placement.childWorld.scale, 0.9);
    assert.deepEqual(placement.backdrop, child.viewBox);

    const { views, framedBounds } = frameTarget(child, placement.childWorld, false);
    const view = views.landscape;
    // world size 90x90 in the 1200x732 area below the 68 band: min(1140/90, 695.4/90); center = (65, 25) + 50*0.9.
    assert.deepEqual(framedBounds, child.contentBounds);
    approx(view.scale, (DESIGN_FIT_AREA.height * CHILD_CAMERA_FIT_PADDING) / 90);
    approx(view.scale, 695.4 / 90);
    approx(view.center.x, 110);
    approx(view.center.y, 70);
  });

  /**
   * root (viewBox origin 0,-70) -> mid (viewBox origin 0,-70, has a child) -> leaf (viewBox origin -50,-10).
   * Every number below is computed by hand from these inputs.
   */
  it('places and frames a three-level chain through its composed wrapper transforms', () => {
    const root = diagram(
      'root',
      { x: 0, y: -70, width: 1000, height: 1000 },
      { x: 100, y: 0, width: 800, height: 800 }
    );
    const mid = diagram('mid', { x: 0, y: -70, width: 400, height: 200 }, { x: 20, y: -50, width: 360, height: 160 });
    const leaf = diagram('leaf', { x: -50, y: -10, width: 200, height: 100 }, { x: -30, y: 0, width: 180, height: 80 });

    // The root <svg> draws (0, -70) at the world origin.
    const rootWorld = rootWorldTransform(root);
    assert.deepEqual(rootWorld, { x: -0, y: 70, scale: 1 });
    // The viewBox (0, -70) 1000x1000 lands on (0, 0) 1000x1000: centre (500, 500); scale min(3, 1140/1000, 695.4/1000).
    const rootView = frameRoot(root).landscape;
    approx(rootView.center.x, 500);
    approx(rootView.center.y, 500);
    approx(rootView.scale, 695.4 / 1000);

    // mid in a 200x100 node frame at (400, 250): scale min(200/400, 100/200) * 0.9 = 0.45, so its
    // 180x90 viewBox is centred at offset (10, 5): translate(410, 255) scale(0.45) translate(0, 70).
    const midPlacement = placeChild(
      node({ x: -100, y: -50, width: 200, height: 100 }, { x: 500, y: 300 }),
      mid,
      rootWorld
    );
    approx(midPlacement.wrapper.scale, 0.45);
    approx(midPlacement.wrapper.translate.x, 410);
    approx(midPlacement.wrapper.translate.y, 255);
    assert.deepEqual(midPlacement.wrapper.contentOffset, { x: -0, y: 70 });
    // World: x = 0 + 410 + 0.45 * 0; y = 70 + 255 + 0.45 * 70 = 356.5. The viewBox top (-70) lands on
    // 356.5 - 31.5 = 325, the node frame top (250 + 70) plus the offset 5.
    approx(midPlacement.childWorld.x, 410);
    approx(midPlacement.childWorld.y, 356.5);
    approx(midPlacement.childWorld.scale, 0.45);

    // leaf in mid's 100x50 node frame at (150, 5): scale min(100/200, 50/100) * 0.9 = 0.45, its 90x45
    // viewBox centred at offset (5, 2.5): translate(155, 7.5) scale(0.45) translate(50, 10).
    const leafPlacement = placeChild(
      node({ x: -50, y: -25, width: 100, height: 50 }, { x: 200, y: 30 }),
      leaf,
      midPlacement.childWorld
    );
    approx(leafPlacement.wrapper.translate.x, 155);
    approx(leafPlacement.wrapper.translate.y, 7.5);
    assert.deepEqual(leafPlacement.wrapper.contentOffset, { x: 50, y: 10 });
    assert.deepEqual(leafPlacement.backdrop, leaf.viewBox);
    // In mid: (155 + 0.45 * 50, 7.5 + 0.45 * 10) = (177.5, 12); in world: (410 + 0.45 * 177.5, 356.5 + 0.45 * 12).
    approx(leafPlacement.childWorld.x, 489.875);
    approx(leafPlacement.childWorld.y, 361.9);
    approx(leafPlacement.childWorld.scale, 0.2025);

    // mid has children and no nodes: frames its viewBox, (410, 325) 180x90 in world;
    // scale min(1140/180, 695.4/90) = 1140/180.
    const midTarget = frameTarget(mid, midPlacement.childWorld, true);
    assert.deepEqual(midTarget.framedBounds, mid.viewBox);
    approx(midTarget.views.landscape.center.x, 500);
    approx(midTarget.views.landscape.center.y, 370);
    approx(midTarget.views.landscape.scale, 1140 / 180);

    // leaf has no named group and no nodes: frames its viewBox, (479.75, 359.875) 40.5x20.25 in
    // world; scale min(1140/40.5, 695.4/20.25) = 1140/40.5.
    const leafTarget = frameTarget(leaf, leafPlacement.childWorld, false);
    assert.deepEqual(leafTarget.framedBounds, leaf.viewBox);
    approxBounds(worldBounds(leafPlacement.childWorld, leafTarget.framedBounds), {
      x: 479.75,
      y: 359.875,
      width: 40.5,
      height: 20.25
    });
    approx(leafTarget.views.landscape.center.x, 500);
    approx(leafTarget.views.landscape.center.y, 370);
    approx(leafTarget.views.landscape.scale, 1140 / 40.5);
  });

  it("clamps the zoom of the target's own coordinates to 10 for leaves and 20 for diagrams with children", () => {
    const onePixel = { x: 0, y: 0, width: 1, height: 1 };
    const tinyFocus: Diagram = { ...square('tiny', 100), viewBox: onePixel, contentBounds: onePixel };
    const placement = placeChild(linkingNode, square('tiny', 100), rootTransform);
    approx(frameTarget(tinyFocus, placement.childWorld, false).views.landscape.scale * placement.childWorld.scale, 10);

    const tinyContent: Diagram = { ...square('tiny-parent', 100), viewBox: onePixel, contentBounds: onePixel };
    const parentPlacement = placeChild(linkingNode, square('tiny-parent', 100), rootTransform);
    approx(
      frameTarget(tinyContent, parentPlacement.childWorld, true).views.landscape.scale *
        parentPlacement.childWorld.scale,
      20
    );
  });

  it('clamps the camera scale to at least 0.2', () => {
    const child = square('child', 100);
    const placement = placeChild(linkingNode, child, { x: 0, y: 0, scale: 1000 });
    assert.equal(frameTarget(child, placement.childWorld, false).views.landscape.scale, 0.2);
  });
});

describe('camera planner framed bounds', () => {
  const identity: WorldTransform = { x: 0, y: 0, scale: 1 };

  /**
   * A flowchart whose content shapes are one rect, (0, 0) 100x50, and whose second node is a
   * rounded node drawn as a path (no content shape): its estimated frame (-40, -25) 80x50 at
   * (50, 150) is (10, 125) 80x50, so the drawing spans (0, 0) to (100, 175), past its viewBox.
   */
  const withPathNode: Diagram = {
    ...diagram('flow', { x: 0, y: 0, width: 90, height: 100 }, { x: 0, y: 0, width: 100, height: 50 }),
    nodes: [
      { index: 0, labels: ['Start'], frame: { x: -50, y: -25, width: 100, height: 50 }, translate: { x: 50, y: 25 } },
      { index: 1, labels: ['flow'], frame: { x: -40, y: -25, width: 80, height: 50 }, translate: { x: 50, y: 150 } }
    ]
  };

  it('encloses node frames drawn as paths, with or without children', () => {
    for (const hasChildren of [true, false]) {
      const { views, framedBounds } = frameTarget(withPathNode, identity, hasChildren);
      const view = views.landscape;
      assert.deepEqual(framedBounds, { x: 0, y: 0, width: 100, height: 175 });
      // min(1140/100, 695.4/175) = 695.4/175, centred on (50, 87.5).
      approx(view.scale, 695.4 / 175);
      approx(view.center.x, 50);
      approx(view.center.y, 87.5);
    }
  });

  it('frames the whole drawing of a sequence-like leaf', () => {
    const participant = (index: number, label: string, x: number, y: number): DiagramNode => ({
      index,
      labels: [label],
      frame: { x: 0, y: 0, width: 150, height: 65 },
      translate: { x, y }
    });
    const sequence: Diagram = {
      ...diagram('auth', { x: -50, y: -10, width: 450, height: 261 }, { x: 0, y: 0, width: 350, height: 240 }),
      nodes: [participant(0, 'Server', 200, 175), participant(1, 'User', 0, 175), participant(2, 'User', 0, 0)]
    };
    const { views, framedBounds } = frameTarget(sequence, identity, false);
    const view = views.landscape;
    assert.deepEqual(framedBounds, sequence.viewBox);
    // min(1140/450, 695.4/261) = 1140/450, centred on (175, 120.5).
    approx(view.scale, 1140 / 450);
    approx(view.center.x, 175);
    approx(view.center.y, 120.5);
  });

  it('keeps a title above the content shapes inside the view', () => {
    const titled = diagram('c4', { x: 0, y: -70, width: 400, height: 270 }, { x: 0, y: 0, width: 400, height: 200 });
    const { framedBounds } = frameTarget(titled, identity, false);
    assert.equal(framedBounds.y, -70);
  });
});

describe('camera planner root view', () => {
  it('fits the root viewBox into the area below the nav band and centres it there', () => {
    // A 400x300 viewBox: min(1140/400, 695.4/300) = 2.318, under the zoom cap.
    const root = diagram('flow', { x: 0, y: 0, width: 400, height: 300 }, { x: 50, y: 20, width: 300, height: 200 });
    const view = frameRoot(root).landscape;
    approx(view.scale, (DESIGN_FIT_AREA.height * ROOT_CAMERA_FIT_PADDING) / 300);
    approx(view.scale, 695.4 / 300);
    assert.deepEqual(view.center, { x: 200, y: 150 });
    // The camera puts that centre in the middle of the area below the band, not of the whole space:
    // the viewBox spans 434 -/+ 150 * scale vertically.
    const top = cameraTranslation(view).y;
    approx(top, 434 - 150 * view.scale);
    assert.ok(top >= NAV_BAND_HEIGHT, 'the root starts below the band');
    assert.ok(top + 300 * view.scale <= DESIGN_VIEWPORT.height, 'the root ends inside the space');
  });

  it('offsets the root by its viewBox origin', () => {
    // The root <svg> draws (0, -70) at the world origin: the 120x400 viewBox lands on (0, 0) 120x400.
    const view = frameRoot(
      diagram('flow', { x: 0, y: -70, width: 120, height: 400 }, { x: 0, y: 0, width: 100, height: 50 })
    ).landscape;
    approx(view.center.x, 60);
    approx(view.center.y, 200);
    approx(view.scale, 695.4 / 400);
  });

  it('enlarges a small root, up to the root zoom cap, and never below the fit', () => {
    approx(frameRoot(square('small', 100)).landscape.scale, MAX_ROOT_ZOOM);
    approx(frameRoot(square('mid', 500)).landscape.scale, 695.4 / 500);
    approx(frameRoot(square('large', 1408)).landscape.scale, 695.4 / 1408);
  });
});

describe('nav band', () => {
  it('is the strip along the top of the design space that the fit area leaves out', () => {
    assert.deepEqual(DESIGN_FIT_AREA, {
      x: 0,
      y: NAV_BAND_HEIGHT,
      width: 1200,
      height: 800 - NAV_BAND_HEIGHT
    });
  });

  it('keeps every target view below the band, even one limited by its width', () => {
    const wide = diagram('wide', { x: 0, y: 0, width: 4000, height: 100 }, { x: 0, y: 0, width: 4000, height: 100 });
    const tall = diagram('tall', { x: 0, y: 0, width: 100, height: 3000 }, { x: 0, y: 0, width: 100, height: 3000 });
    for (const target of [wide, tall, square('square', 100)]) {
      const identity: WorldTransform = { x: 0, y: 0, scale: 1 };
      const { views, framedBounds } = frameTarget(target, identity, false);
      const view = views.landscape;
      const { y } = cameraTranslation(view);
      const top = y + framedBounds.y * view.scale;
      const bottom = top + framedBounds.height * view.scale;
      assert.ok(top >= NAV_BAND_HEIGHT - 1e-9, `${target.name} top ${top} is below the band`);
      assert.ok(bottom <= DESIGN_VIEWPORT.height + 1e-9, `${target.name} bottom ${bottom} is inside the space`);
    }
  });
});

describe('camera planner portrait views', () => {
  const identity: WorldTransform = { x: 0, y: 0, scale: 1 };
  const sized = (width: number, height: number): Diagram => {
    const viewBox = { x: 0, y: 0, width, height };
    return diagram('sized', viewBox, viewBox);
  };
  const targetView = (width: number, height: number) =>
    frameTarget(sized(width, height), identity, false).views.portrait;

  it('fits a wide target to the width, in the middle of the window', () => {
    const view = targetView(1000, 500);
    approx(view.scale, 1140 / 1000);
    assert.deepEqual(view.screenCenter, { x: 600, y: 400 });
  });

  it('fits a tall target to the height, moved down until it clears the enlarged pill', () => {
    // The window shows -500 to 1300, and the pill needs the first 282: 1518 * 0.95 = 1442.1 is left.
    const view = targetView(500, 2000);
    approx(view.scale, 1442.1 / 2000);
    approx(view.screenCenter.y, -218 + 1442.1 / 2);
  });

  it('lets the root, which has no pill, use the whole height', () => {
    const view = frameRoot(sized(500, 2000)).portrait;
    approx(view.scale, 1710 / 2000);
    assert.deepEqual(view.screenCenter, { x: 600, y: 400 });
  });

  it("stops enlarging a small diagram's own coordinates at 3.5", () => {
    approx(targetView(50, 50).scale, 3.5);
    approx(frameRoot(sized(50, 50)).portrait.scale, 3.5);
    const nested = frameTarget(sized(50, 50), { x: 0, y: 0, scale: 0.1 }, false).views.portrait;
    approx(nested.scale * 0.1, 3.5);
  });
});

describe('cameraTranslation', () => {
  it('brings the view centre, zoomed, to its place in the design space', () => {
    // 600 - 110 * 2 and 434 - 70 * 2.
    const view = { center: { x: 110, y: 70 }, screenCenter: { x: 600, y: 434 }, scale: 2 };
    assert.deepEqual(cameraTranslation(view), { x: 380, y: 294 });
  });
});
