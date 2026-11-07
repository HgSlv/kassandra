import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CameraPlanner,
  cameraTranslation,
  CHILD_CAMERA_FIT_PADDING,
  CHROME_BAND_HEIGHT,
  composeWorldTransforms,
  DESIGN_FIT_AREA,
  DESIGN_VIEWPORT,
  Diagram,
  DiagramNode,
  fitArea,
  MAX_ROOT_ZOOM,
  ROOT_CAMERA_FIT_PADDING,
  worldBounds,
  wrapperAsWorldTransform,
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
  nodes: [],
  groups: []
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

describe('CameraPlanner child placement and frame', () => {
  it('fits and centers a leaf child inside the node and frames it', () => {
    const planner = new CameraPlanner();
    const child = square('child', 100);
    const placement = planner.placeChild(linkingNode, child, rootTransform);

    // scale = min(200/100, 100/100) * 0.9; the 90x90 child is centred in the 200x100 frame at (10, 20).
    approx(placement.childScale, 0.9);
    approx(placement.wrapper.translate.x, 65);
    approx(placement.wrapper.translate.y, 25);
    assert.deepEqual(placement.wrapper.contentOffset, { x: -0, y: -0 });
    approx(placement.childWorld.x, 65);
    approx(placement.childWorld.y, 25);
    approx(placement.childWorld.scale, 0.9);
    assert.deepEqual(placement.backdrop, child.viewBox);

    const { frame, framedBounds } = planner.targetFrame(child, placement.childWorld, false);
    // world size 90x90 in the 1200x732 area below the 68 band: min(1140/90, 695.4/90); center = (65, 25) + 50*0.9.
    assert.deepEqual(framedBounds, child.contentBounds);
    approx(frame.scale, (DESIGN_FIT_AREA.height * CHILD_CAMERA_FIT_PADDING) / 90);
    approx(frame.scale, 695.4 / 90);
    approx(frame.center.x, 110);
    approx(frame.center.y, 70);
  });

  /**
   * root (viewBox origin 0,-70) -> mid (viewBox origin 0,-70, has a child) -> leaf (viewBox origin -50,-10).
   * Every number below is computed by hand from these inputs.
   */
  it('places and frames a three-level chain through its composed wrapper transforms', () => {
    const planner = new CameraPlanner();
    const root = diagram(
      'root',
      { x: 0, y: -70, width: 1000, height: 1000 },
      { x: 100, y: 0, width: 800, height: 800 }
    );
    const mid = diagram('mid', { x: 0, y: -70, width: 400, height: 200 }, { x: 20, y: -50, width: 360, height: 160 });
    const leaf = diagram('leaf', { x: -50, y: -10, width: 200, height: 100 }, { x: -30, y: 0, width: 180, height: 80 });

    // The root <svg> draws (0, -70) at the world origin.
    const rootWorld = planner.rootWorld(root);
    assert.deepEqual(rootWorld, { x: -0, y: 70, scale: 1 });
    // The viewBox (0, -70) 1000x1000 lands on (0, 0) 1000x1000: centre (500, 500); scale min(3, 1140/1000, 695.4/1000).
    const rootFrame = planner.rootFrame(root);
    approx(rootFrame.center.x, 500);
    approx(rootFrame.center.y, 500);
    approx(rootFrame.scale, 695.4 / 1000);

    // mid in a 200x100 node frame at (400, 250): scale min(200/400, 100/200) * 0.9 = 0.45, so its
    // 180x90 viewBox is centred at offset (10, 5): translate(410, 255) scale(0.45) translate(0, 70).
    const midPlacement = planner.placeChild(
      node({ x: -100, y: -50, width: 200, height: 100 }, { x: 500, y: 300 }),
      mid,
      rootWorld
    );
    approx(midPlacement.childScale, 0.45);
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
    const leafPlacement = planner.placeChild(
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

    // mid has children and no nodes: frames its content bounds, (419, 334) 162x72 in world;
    // scale min(1140/162, 695.4/72) = 1140/162.
    const midFrame = planner.targetFrame(mid, midPlacement.childWorld, true);
    assert.deepEqual(midFrame.framedBounds, mid.contentBounds);
    approx(midFrame.frame.center.x, 500);
    approx(midFrame.frame.center.y, 370);
    approx(midFrame.frame.scale, 1140 / 162);

    // leaf has no named group and no nodes: frames its content bounds, (483.8, 361.9) 36.45x16.2 in
    // world; scale min(1140/36.45, 695.4/16.2) = 1140/36.45.
    const leafFrame = planner.targetFrame(leaf, leafPlacement.childWorld, false);
    assert.deepEqual(leafFrame.framedBounds, leaf.contentBounds);
    approxBounds(worldBounds(leafPlacement.childWorld, leafFrame.framedBounds), {
      x: 483.8,
      y: 361.9,
      width: 36.45,
      height: 16.2
    });
    approx(leafFrame.frame.center.x, 502.025);
    approx(leafFrame.frame.center.y, 370);
    approx(leafFrame.frame.scale, 1140 / 36.45);
  });

  it("clamps the zoom of the target's own coordinates to 10 for leaves and 20 for diagrams with children", () => {
    const planner = new CameraPlanner();
    const tinyFocus = square('tiny', 100, [{ bounds: { x: 0, y: 0, width: 1, height: 1 }, labels: ['Tiny'] }]);
    const placement = planner.placeChild(linkingNode, tinyFocus, rootTransform);
    approx(planner.targetFrame(tinyFocus, placement.childWorld, false).frame.scale * placement.childWorld.scale, 10);

    const tinyContent: Diagram = { ...square('tiny-parent', 100), contentBounds: { x: 0, y: 0, width: 1, height: 1 } };
    const parentPlacement = planner.placeChild(linkingNode, tinyContent, rootTransform);
    approx(
      planner.targetFrame(tinyContent, parentPlacement.childWorld, true).frame.scale * parentPlacement.childWorld.scale,
      20
    );
  });

  it('clamps the camera scale to at least 0.2', () => {
    const planner = new CameraPlanner();
    const child = square('child', 100);
    const placement = planner.placeChild(linkingNode, child, { x: 0, y: 0, scale: 1000 });
    assert.equal(planner.targetFrame(child, placement.childWorld, false).frame.scale, 0.2);
  });
});

describe('CameraPlanner framed bounds', () => {
  const identity: WorldTransform = { x: 0, y: 0, scale: 1 };

  /**
   * A flowchart whose content shapes are one rect, (0, 0) 100x50, and whose second node is a
   * rounded node drawn as a path (no content shape): its estimated frame (-40, -25) 80x50 at
   * (50, 150) is (10, 125) 80x50, so the drawing spans (0, 0) to (100, 175).
   */
  const withPathNode: Diagram = {
    ...diagram('flow', { x: 0, y: 0, width: 120, height: 200 }, { x: 0, y: 0, width: 100, height: 50 }),
    nodes: [
      { index: 0, labels: ['Start'], frame: { x: -50, y: -25, width: 100, height: 50 }, translate: { x: 50, y: 25 } },
      { index: 1, labels: ['leaf'], frame: { x: -40, y: -25, width: 80, height: 50 }, translate: { x: 50, y: 150 } }
    ],
    groups: [{ bounds: { x: 0, y: 0, width: 100, height: 50 }, labels: ['Start'] }]
  };

  it('encloses node frames drawn as paths, with or without children', () => {
    const planner = new CameraPlanner();
    for (const hasChildren of [true, false]) {
      const { frame, framedBounds } = planner.targetFrame(withPathNode, identity, hasChildren);
      assert.deepEqual(framedBounds, { x: 0, y: 0, width: 100, height: 175 });
      // min(1140/100, 695.4/175) = 695.4/175, centred on (50, 87.5).
      approx(frame.scale, 695.4 / 175);
      approx(frame.center.x, 50);
      approx(frame.center.y, 87.5);
    }
  });

  it('frames every box of a sequence-like leaf, not its largest or first group', () => {
    const planner = new CameraPlanner();
    const box = (x: number, y: number) => ({ x, y, width: 150, height: 65 });
    const participant = (index: number, label: string, x: number, y: number): DiagramNode => ({
      index,
      labels: [label],
      frame: { x: 0, y: 0, width: 150, height: 65 },
      translate: { x, y }
    });
    const sequence: Diagram = {
      ...diagram('auth', { x: -50, y: -10, width: 450, height: 261 }, { x: 0, y: 0, width: 350, height: 240 }),
      nodes: [participant(0, 'Server', 200, 175), participant(1, 'User', 0, 175), participant(2, 'User', 0, 0)],
      groups: [
        { bounds: box(200, 175), labels: ['Server'] },
        { bounds: { x: 0, y: 0, width: 350, height: 100 }, labels: ['Login Request'] }
      ]
    };
    const { frame, framedBounds } = planner.targetFrame(sequence, identity, false);
    assert.deepEqual(framedBounds, { x: 0, y: 0, width: 350, height: 240 });
    // min(1140/350, 695.4/240) = 695.4/240, centred on (175, 120).
    approx(frame.scale, 695.4 / 240);
    approx(frame.center.x, 175);
    approx(frame.center.y, 120);
  });

  it("frames a leaf's group named after the diagram, ignoring the rest of the drawing", () => {
    const planner = new CameraPlanner();
    const named: Diagram = {
      ...square('Orders', 500, [
        { bounds: { x: 0, y: 0, width: 400, height: 400 }, labels: ['Big'] },
        { bounds: { x: 10, y: 10, width: 50, height: 50 }, labels: ['orders'] }
      ]),
      nodes: [node({ x: 0, y: 0, width: 450, height: 450 }, { x: 0, y: 0 })]
    };
    assert.deepEqual(planner.namedFocus(named), { x: 10, y: 10, width: 50, height: 50 });
    const leaf = planner.targetFrame(named, identity, false);
    assert.deepEqual(leaf.framedBounds, { x: 10, y: 10, width: 50, height: 50 });
    // min(1140/50, 695.4/50) = 13.9, clamped to MAX_LEAF_ZOOM / 1 = 10; centred on (35, 35).
    approx(leaf.frame.scale, 10);
    approx(leaf.frame.center.x, 35);
    approx(leaf.frame.center.y, 35);

    // With children the whole drawing is framed: content (0, 0) 500x500 encloses the node.
    assert.deepEqual(planner.targetFrame(named, identity, true).framedBounds, { x: 0, y: 0, width: 500, height: 500 });
  });

  it('has no named focus without a group labelled with the diagram name', () => {
    const planner = new CameraPlanner();
    const unnamed = square('Other', 500, [
      { bounds: { x: 0, y: 0, width: 10, height: 10 }, labels: [] },
      { bounds: { x: 5, y: 5, width: 300, height: 100 }, labels: ['Big'] }
    ]);
    assert.equal(planner.namedFocus(unnamed), null);
    assert.deepEqual(planner.targetFrame(unnamed, identity, false).framedBounds, unnamed.contentBounds);
  });
});

describe('CameraPlanner root frame', () => {
  it('fits the root viewBox into the area below the chrome band and centres it there', () => {
    const planner = new CameraPlanner();
    // A 400x300 viewBox: min(1140/400, 695.4/300) = 2.318, under the zoom cap.
    const root = diagram('flow', { x: 0, y: 0, width: 400, height: 300 }, { x: 50, y: 20, width: 300, height: 200 });
    const frame = planner.rootFrame(root);
    approx(frame.scale, (DESIGN_FIT_AREA.height * ROOT_CAMERA_FIT_PADDING) / 300);
    approx(frame.scale, 695.4 / 300);
    assert.deepEqual(frame.center, { x: 200, y: 150 });
    // The camera puts that centre in the middle of the area below the band, not of the whole space:
    // the viewBox spans 434 -/+ 150 * scale vertically.
    const top = cameraTranslation(frame).y;
    approx(top, 434 - 150 * frame.scale);
    assert.ok(top >= CHROME_BAND_HEIGHT, 'the root starts below the band');
    assert.ok(top + 300 * frame.scale <= DESIGN_VIEWPORT.height, 'the root ends inside the space');
  });

  it('offsets the root by its viewBox origin', () => {
    const planner = new CameraPlanner();
    // The root <svg> draws (0, -70) at the world origin: the 120x400 viewBox lands on (0, 0) 120x400.
    const frame = planner.rootFrame(
      diagram('flow', { x: 0, y: -70, width: 120, height: 400 }, { x: 0, y: 0, width: 100, height: 50 })
    );
    approx(frame.center.x, 60);
    approx(frame.center.y, 200);
    approx(frame.scale, 695.4 / 400);
  });

  it('enlarges a small root, up to the root zoom cap, and never below the fit', () => {
    const planner = new CameraPlanner();
    approx(planner.rootFrame(square('small', 100)).scale, MAX_ROOT_ZOOM);
    approx(planner.rootFrame(square('mid', 500)).scale, 695.4 / 500);
    approx(planner.rootFrame(square('large', 1408)).scale, 695.4 / 1408);
  });

  it('fits into the injected viewport below the same band', () => {
    const planner = new CameraPlanner({ width: 2000, height: 2000 });
    approx(
      planner.rootFrame(square('large', 4000)).scale,
      ((2000 - CHROME_BAND_HEIGHT) * ROOT_CAMERA_FIT_PADDING) / 4000
    );
  });
});

describe('chrome band', () => {
  it('is the strip along the top of the design space that the fit area leaves out', () => {
    assert.deepEqual(fitArea(DESIGN_VIEWPORT), {
      x: 0,
      y: CHROME_BAND_HEIGHT,
      width: 1200,
      height: 800 - CHROME_BAND_HEIGHT
    });
    assert.deepEqual(DESIGN_FIT_AREA, fitArea(DESIGN_VIEWPORT));
  });

  it('keeps every target frame below the band, even one limited by its width', () => {
    const planner = new CameraPlanner();
    const wide = diagram('wide', { x: 0, y: 0, width: 4000, height: 100 }, { x: 0, y: 0, width: 4000, height: 100 });
    const tall = diagram('tall', { x: 0, y: 0, width: 100, height: 3000 }, { x: 0, y: 0, width: 100, height: 3000 });
    for (const target of [wide, tall, square('square', 100)]) {
      const identity: WorldTransform = { x: 0, y: 0, scale: 1 };
      const { frame, framedBounds } = planner.targetFrame(target, identity, false);
      const { y } = cameraTranslation(frame);
      const top = y + framedBounds.y * frame.scale;
      const bottom = top + framedBounds.height * frame.scale;
      assert.ok(top >= CHROME_BAND_HEIGHT - 1e-9, `${target.name} top ${top} is below the band`);
      assert.ok(bottom <= DESIGN_VIEWPORT.height + 1e-9, `${target.name} bottom ${bottom} is inside the space`);
    }
  });
});

describe('cameraTranslation', () => {
  it('is the 1200x800 design space', () => {
    assert.deepEqual(DESIGN_VIEWPORT, { width: 1200, height: 800 });
  });

  it('brings the frame centre, zoomed, to the centre of the design space', () => {
    // translate(600 - cx*s, 434 - cy*s) for centre (110, 70) at scale 2: 434 = 68 + 732 / 2, the middle
    // of the area below the chrome band.
    assert.deepEqual(cameraTranslation({ center: { x: 110, y: 70 }, scale: 2 }), { x: 380, y: 294 });
    assert.deepEqual(cameraTranslation({ center: { x: 0, y: 0 }, scale: 1 }), { x: 600, y: 434 });
  });

  it('centres in a given area', () => {
    assert.deepEqual(
      cameraTranslation({ center: { x: 10, y: 20 }, scale: 3 }, { x: 0, y: 0, width: 100, height: 60 }),
      {
        x: 20,
        y: -30
      }
    );
    assert.deepEqual(
      cameraTranslation({ center: { x: 10, y: 20 }, scale: 3 }, { x: 10, y: 8, width: 100, height: 60 }),
      { x: 30, y: -22 }
    );
  });
});
