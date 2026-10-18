import { Bounds } from './bounds';
import { CameraPlanner, ChildWrapperTransform, WorldTransform } from './camera-planner';
import { Diagram } from './diagram';
import { Frame } from './frame';
import { Link } from './link';
import { ExplicitLinks } from './link-manifest';
import { LinkResolver } from './link-resolver';
import { ViewBox } from './viewport';

/** Wrap node `nodeIndex` of `diagramName` in a link to `targetId`. */
export interface AnchorStep {
  readonly kind: 'anchor';
  readonly diagramName: string;
  readonly nodeIndex: number;
  readonly targetId: string;
}

/** Append a copy of the child diagram, as it stands at this step, to the parent diagram. */
export interface ChildWrapperStep {
  readonly kind: 'child-wrapper';
  readonly parentName: string;
  readonly childName: string;
  readonly targetId: string;
  readonly transform: ChildWrapperTransform;
  readonly backdrop: Bounds;
}

/** Diagram edits in the exact order they must be applied; later copies include earlier edits. */
export type PlanStep = AnchorStep | ChildWrapperStep;

/**
 * The camera frame to use while the diagram with `targetId` is the URL target. It frames the
 * diagram's first copy in document order, the element `:target` matches.
 */
export interface CameraRule {
  readonly targetId: string;
  readonly frame: Frame;
  /** The bounds the frame fits, in the target diagram's own coordinates. */
  readonly framedBounds: Bounds;
}

/** A full-screen rendering of one non-root diagram, shown while it is targeted. */
export interface OverlaySpec {
  readonly diagramName: string;
  readonly overlayId: string;
  readonly targetId: string;
  readonly focusBounds: Bounds;
  readonly viewBox: ViewBox;
  /** Leaf overlays drop connectors that leave the focus area. */
  readonly simplifyConnections: boolean;
}

export interface PresentationPlan {
  readonly rootName: string;
  readonly links: readonly Link[];
  readonly steps: readonly PlanStep[];
  readonly cameraRules: readonly CameraRule[];
  readonly rootCamera: Frame;
  readonly overlays: readonly OverlaySpec[];
}

/**
 * Walks the diagrams depth-first from the root, linking nodes to child diagrams and
 * planning the camera. Diagram order is the catalog order and decides tie-breaks.
 */
export function planPresentation(
  diagrams: readonly Diagram[],
  rootName: string,
  explicitLinks: ExplicitLinks = new Map()
): PresentationPlan {
  const catalog = new Map<string, Diagram>();
  for (const diagram of diagrams) catalog.set(diagram.name, diagram);

  const rootDiagram = catalog.get(rootName);
  if (!rootDiagram) {
    throw new Error(`Root diagram "${rootName}" not found.`);
  }

  const resolver = new LinkResolver(catalog, explicitLinks);
  const camera = new CameraPlanner();
  const processed = new Set<string>();
  const parentToChild = new Map<string, string>();
  const links: Link[] = [];
  const steps: PlanStep[] = [];
  const cameraRules: CameraRule[] = [];

  const processDiagram = (diagramName: string, parentTransform: WorldTransform): void => {
    if (processed.has(diagramName)) return;
    processed.add(diagramName);

    const diagram = catalog.get(diagramName);
    if (!diagram) return;

    for (const node of diagram.nodes) {
      const nodeLink = resolver.resolveNode(node, diagramName);
      if (!nodeLink) continue;
      const { childName, via } = nodeLink;

      parentToChild.set(diagramName, childName);
      const childDiagram = catalog.get(childName)!;
      const targetId = childDiagram.targetId;
      links.push({ parentName: diagramName, nodeIndex: node.index, childName, via });
      steps.push({ kind: 'anchor', diagramName, nodeIndex: node.index, targetId });

      const childHasChildren = resolver.hasLinkableChildren(childName);
      const placement = camera.placeChild(node, childDiagram, parentTransform);

      processDiagram(childName, placement.childWorld);

      steps.push({
        kind: 'child-wrapper',
        parentName: diagramName,
        childName,
        targetId,
        transform: placement.wrapper,
        backdrop: placement.backdrop
      });
      if (!cameraRules.some((rule) => rule.targetId === targetId)) {
        cameraRules.push({ targetId, ...camera.targetFrame(childDiagram, placement.childWorld, childHasChildren) });
      }
    }
  };

  processDiagram(rootName, camera.rootWorld(rootDiagram));

  const overlays: OverlaySpec[] = [];
  for (const [diagramName, diagram] of catalog.entries()) {
    if (diagramName === rootName) continue;

    const focusBounds = camera.focus(diagram).bounds;
    const showFullDiagram = parentToChild.has(diagramName);
    const baseBounds = showFullDiagram ? diagram.contentBounds : focusBounds;
    overlays.push({
      diagramName,
      overlayId: `overlay-${diagram.targetId}`,
      targetId: diagram.targetId,
      focusBounds,
      viewBox: camera.overlayViewBox(baseBounds),
      simplifyConnections: !showFullDiagram
    });
  }

  return {
    rootName,
    links,
    steps,
    cameraRules,
    rootCamera: camera.rootFrame(rootDiagram),
    overlays
  };
}

/** Diagrams other than the root that no node of the plan links to, in catalog order. */
export function findUnlinkedDiagrams(diagrams: readonly Diagram[], plan: PresentationPlan): string[] {
  const linkedNames = new Set(plan.links.map((link) => link.childName));
  return diagrams
    .map((diagram) => diagram.name)
    .filter((name) => name !== plan.rootName && !linkedNames.has(name));
}
