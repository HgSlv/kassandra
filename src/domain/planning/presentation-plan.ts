import { Bounds } from '../geometry/bounds';
import {
  ChildWrapperTransform,
  frameRoot,
  frameTarget,
  placeChild,
  rootWorldTransform,
  WorldTransform
} from './camera-planner';
import { Diagram, diagramCatalog, diagramNames, DiagramNode } from '../diagram';
import { CameraView } from './camera-view';
import { ExplicitLinks, Link } from '../linking/link';
import { LinkResolver, NodeLink } from '../linking/link-resolver';

/** `href="#"` targets nothing, and with no target the camera shows the root view. */
const ROOT_VIEW_TARGET_ID = '';

/** Wrap node `nodeIndex` of `diagramName` in a link to `targetId`, which opens the diagram `targetName`. */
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
  /** The diagram holding that first copy. */
  readonly parentName: string;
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

/** One depth-first walk of the diagrams from the root, collecting the links, steps and camera rules of the plan. */
class DiagramWalk {
  readonly links: Link[] = [];
  readonly steps: PlanStep[] = [];
  readonly cameraRules: CameraRule[] = [];
  private readonly visitedNames = new Set<string>();
  private readonly claimedTargetIds = new Set<string>();

  constructor(
    private readonly rootName: string,
    private readonly catalog: ReadonlyMap<string, Diagram>,
    private readonly resolver: LinkResolver
  ) {}

  visitDiagram(diagram: Diagram, world: WorldTransform): void {
    if (this.visitedNames.has(diagram.name)) return;
    this.visitedNames.add(diagram.name);

    for (const node of diagram.nodes) {
      const nodeLink = this.resolver.resolveNode(node, diagram.name);
      if (!nodeLink) continue;

      if (nodeLink.childName === this.rootName) {
        this.addAnchor(diagram, node, ROOT_VIEW_TARGET_ID, this.rootName);
      } else {
        this.nestChildInNode(diagram, node, nodeLink, world);
      }
    }
  }

  private addAnchor(diagram: Diagram, node: DiagramNode, targetId: string, targetName: string): void {
    this.steps.push({ kind: 'anchor', diagramName: diagram.name, nodeIndex: node.index, targetId, targetName });
  }

  private nestChildInNode(
    parent: Diagram,
    node: DiagramNode,
    { childName, via }: NodeLink,
    parentWorld: WorldTransform
  ): void {
    const child = this.catalog.get(childName);
    if (!child) throw new Error(`Linked diagram "${childName}" is not in the catalog`);
    const { targetId } = child;
    this.links.push({ parentName: parent.name, nodeIndex: node.index, childName, via });
    this.addAnchor(parent, node, targetId, childName);

    // The first placement entered owns the target's camera rule, even though the rule is pushed
    // after the recursion: a link back up a cycle would otherwise finish, and claim it, first.
    const ownsCameraRule = !this.claimedTargetIds.has(targetId);
    this.claimedTargetIds.add(targetId);

    const { wrapper, childWorld, backdrop, cover } = placeChild(node, child, parentWorld);
    this.visitDiagram(child, childWorld);

    this.steps.push({
      kind: 'child-wrapper',
      parentName: parent.name,
      childName,
      targetId,
      transform: wrapper,
      backdrop,
      cover
    });
    if (ownsCameraRule) {
      const childHasChildren = this.resolver.hasLinkableChildren(childName);
      this.cameraRules.push({
        targetId,
        diagramName: childName,
        parentName: parent.name,
        ...frameTarget(child, childWorld, childHasChildren)
      });
    }
  }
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

  const walk = new DiagramWalk(rootName, catalog, new LinkResolver(catalog, explicitLinks));
  walk.visitDiagram(rootDiagram, rootWorldTransform(rootDiagram));

  return {
    rootName,
    title: rootName,
    links: walk.links,
    steps: walk.steps,
    cameraRules: walk.cameraRules,
    rootCamera: frameRoot(rootDiagram)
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
