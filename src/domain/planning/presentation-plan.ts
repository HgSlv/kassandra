import { Bounds } from '../geometry/bounds';
import { CameraPlanner, ChildWrapperTransform, WorldTransform } from './camera-planner';
import { Diagram, diagramCatalog, diagramNames } from '../diagram';
import { CameraView } from './camera-view';
import { ExplicitLinks, Link } from '../linking/link';
import { LinkResolver } from '../linking/link-resolver';

/**
 * Wrap node `nodeIndex` of `diagramName` in a link to `targetId`, which opens the diagram `targetName`;
 * an empty id links back to the root view.
 */
export interface AnchorStep {
  readonly kind: 'anchor';
  readonly diagramName: string;
  readonly nodeIndex: number;
  readonly targetId: string;
  readonly targetName: string;
}

/** Append a copy of the child diagram, as it stands at this step, to the parent diagram. */
export interface ChildWrapperStep {
  readonly kind: 'child-wrapper';
  readonly parentName: string;
  readonly childName: string;
  readonly targetId: string;
  readonly transform: ChildWrapperTransform;
  readonly backdrop: Bounds;
  readonly cover: Bounds;
}

/** Diagram edits in the exact order they must be applied; later copies include earlier edits. */
export type PlanStep = AnchorStep | ChildWrapperStep;

/**
 * The camera view to use while the diagram with `targetId` is the URL target. It frames the
 * diagram's first copy in document order, the element `:target` matches.
 */
export interface CameraRule {
  readonly targetId: string;
  /** The diagram the camera zooms to, for the title shown while it is the target. */
  readonly diagramName: string;
  readonly view: CameraView;
  /** The bounds the view fits, in the target diagram's own coordinates. */
  readonly framedBounds: Bounds;
}

export interface PresentationPlan {
  readonly rootName: string;
  /** The name shown as the document title; the root's, unless a generated overview stands in front of it. */
  readonly title: string;
  readonly links: readonly Link[];
  readonly steps: readonly PlanStep[];
  readonly cameraRules: readonly CameraRule[];
  readonly rootCamera: CameraView;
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
  const catalog = diagramCatalog(diagrams);

  const rootDiagram = catalog.get(rootName);
  if (!rootDiagram) {
    throw new Error(`Root diagram "${rootName}" not found.`);
  }

  const resolver = new LinkResolver(catalog, explicitLinks);
  const camera = new CameraPlanner();
  const processed = new Set<string>();
  const links: Link[] = [];
  const steps: PlanStep[] = [];
  const cameraRules: CameraRule[] = [];
  const claimedTargetIds = new Set<string>();

  const processDiagram = (diagramName: string, parentTransform: WorldTransform): void => {
    if (processed.has(diagramName)) return;
    processed.add(diagramName);

    const diagram = catalog.get(diagramName);
    if (!diagram) return;

    for (const node of diagram.nodes) {
      const nodeLink = resolver.resolveNode(node, diagramName);
      if (!nodeLink) continue;
      const { childName, via } = nodeLink;

      if (childName === rootName) {
        steps.push({ kind: 'anchor', diagramName, nodeIndex: node.index, targetId: '', targetName: rootName });
        continue;
      }

      const childDiagram = catalog.get(childName);
      if (!childDiagram) throw new Error(`Linked diagram "${childName}" is not in the catalog`);
      const targetId = childDiagram.targetId;
      links.push({ parentName: diagramName, nodeIndex: node.index, childName, via });
      steps.push({ kind: 'anchor', diagramName, nodeIndex: node.index, targetId, targetName: childName });

      // The first placement entered owns the target's camera rule, even though the rule is pushed
      // after the recursion: a link back up a cycle would otherwise finish, and claim it, first.
      const ownsCameraRule = !claimedTargetIds.has(targetId);
      claimedTargetIds.add(targetId);

      const childHasChildren = resolver.hasLinkableChildren(childName);
      const placement = camera.placeChild(node, childDiagram, parentTransform);

      processDiagram(childName, placement.childWorld);

      steps.push({
        kind: 'child-wrapper',
        parentName: diagramName,
        childName,
        targetId,
        transform: placement.wrapper,
        backdrop: placement.backdrop,
        cover: placement.cover
      });
      if (ownsCameraRule) {
        cameraRules.push({
          targetId,
          diagramName: childName,
          ...camera.targetView(childDiagram, placement.childWorld, childHasChildren)
        });
      }
    }
  };

  processDiagram(rootName, camera.rootWorld(rootDiagram));

  return {
    rootName,
    title: rootName,
    links,
    steps,
    cameraRules,
    rootCamera: camera.rootView(rootDiagram)
  };
}

/** Diagrams other than the root that no node of the plan links to, in catalog order. */
export function findUnlinkedDiagrams(diagrams: readonly Diagram[], plan: PresentationPlan): string[] {
  const linkedNames = new Set(plan.links.map((link) => link.childName));
  return diagramNames(diagrams).filter((name) => name !== plan.rootName && !linkedNames.has(name));
}

/** A node that places a child diagram: its parent diagram and its first label. */
export interface LinkPlacement {
  readonly parentName: string;
  readonly nodeLabel: string;
}

/** A child diagram placed in more than one node; the camera zooms to the first placement. */
export interface RepeatedLink {
  readonly childName: string;
  readonly placements: readonly LinkPlacement[];
}

/**
 * Child diagrams the plan links from more than one distinct (parent diagram, node label)
 * placement, in the order of their first link. Nodes of one parent sharing a label count once:
 * a sequence diagram draws each participant twice, and both copies are the same placement.
 */
export function findRepeatedLinks(diagrams: readonly Diagram[], plan: PresentationPlan): RepeatedLink[] {
  const catalog = diagramCatalog(diagrams);
  const placementsByChild = new Map<string, Map<string, LinkPlacement>>();
  for (const { parentName, nodeIndex, childName } of plan.links) {
    const nodeLabel = catalog.get(parentName)?.nodes[nodeIndex]?.labels[0] ?? `node ${nodeIndex}`;
    const placements = placementsByChild.get(childName) ?? new Map<string, LinkPlacement>();
    placements.set(JSON.stringify([parentName, nodeLabel]), { parentName, nodeLabel });
    placementsByChild.set(childName, placements);
  }
  return Array.from(placementsByChild, ([childName, placements]) => ({
    childName,
    placements: Array.from(placements.values())
  })).filter(({ placements }) => placements.length > 1);
}
