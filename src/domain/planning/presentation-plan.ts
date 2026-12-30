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

/** Wrap node `nodeIndex` of `diagramName` in a link to `targetId`, which opens the diagram titled `targetTitle`. */
export interface AnchorStep {
  readonly kind: 'anchor';
  readonly diagramName: string;
  readonly nodeIndex: number;
  readonly targetId: string;
  readonly targetTitle: string;
}

/** Copies the child as it stands at this step into the parent. */
export interface ChildWrapperStep {
  readonly kind: 'child-wrapper';
  readonly parentName: string;
  readonly childName: string;
  readonly targetId: string;
  readonly transform: ChildWrapperTransform;
  readonly backdrop: Bounds;
  readonly cover: Bounds;
}

/** Must be applied in order: later copies include earlier edits. */
export type PlanStep = AnchorStep | ChildWrapperStep;

/** The view while `targetId` is the URL target, framing its first copy in document order, which `:target` matches. */
export interface CameraRule {
  readonly targetId: string;
  readonly diagramName: string;
  readonly title: string;
  /** The diagram holding that first copy. */
  readonly parentName: string;
  readonly view: CameraView;
  /** In the target diagram's own coordinates. */
  readonly framedBounds: Bounds;
}

export interface PresentationPlan {
  readonly rootName: string;
  /** The root's title, even when a generated overview stands in front of it. */
  readonly title: string;
  readonly links: readonly Link[];
  readonly steps: readonly PlanStep[];
  readonly cameraRules: readonly CameraRule[];
  readonly rootCamera: CameraView;
}

/** By diagram name, for diagrams that show people something else than their name. */
export type DiagramTitles = ReadonlyMap<string, string>;

const titleOf = (name: string, titles: DiagramTitles): string => titles.get(name) ?? name;

class DepthFirstWalk {
  readonly links: Link[] = [];
  readonly steps: PlanStep[] = [];
  readonly cameraRules: CameraRule[] = [];
  private readonly visitedNames = new Set<string>();
  private readonly claimedTargetIds = new Set<string>();

  constructor(
    private readonly rootName: string,
    private readonly catalog: ReadonlyMap<string, Diagram>,
    private readonly resolver: LinkResolver,
    private readonly titles: DiagramTitles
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
    const targetTitle = titleOf(targetName, this.titles);
    this.steps.push({ kind: 'anchor', diagramName: diagram.name, nodeIndex: node.index, targetId, targetTitle });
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

    // Claimed before the recursion: a link back up a cycle would otherwise finish, and claim it, first.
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
        title: titleOf(childName, this.titles),
        parentName: parent.name,
        ...frameTarget(child, childWorld, childHasChildren)
      });
    }
  }
}

/** The order of `diagrams` decides ties between names that match equally well. */
export function planPresentation(
  diagrams: readonly Diagram[],
  rootName: string,
  explicitLinks: ExplicitLinks = new Map(),
  titles: DiagramTitles = new Map()
): PresentationPlan {
  const catalog = diagramCatalog(diagrams);
  const rootDiagram = catalog.get(rootName);
  if (!rootDiagram) {
    throw new Error(`Root diagram "${rootName}" not found.`);
  }

  const walk = new DepthFirstWalk(rootName, catalog, new LinkResolver(catalog, explicitLinks), titles);
  walk.visitDiagram(rootDiagram, rootWorldTransform(rootDiagram));

  return {
    rootName,
    title: titleOf(rootName, titles),
    links: walk.links,
    steps: walk.steps,
    cameraRules: walk.cameraRules,
    rootCamera: frameRoot(rootDiagram)
  };
}

export function findUnlinkedDiagrams(diagrams: readonly Diagram[], plan: PresentationPlan): string[] {
  const linkedNames = new Set(plan.links.map((link) => link.childName));
  return diagramNames(diagrams).filter((name) => name !== plan.rootName && !linkedNames.has(name));
}

export interface LinkPlacement {
  readonly parentName: string;
  readonly nodeLabel: string;
}

export interface RepeatedLink {
  readonly childName: string;
  readonly placements: readonly LinkPlacement[];
}

/** A sequence diagram draws each participant twice, so nodes of one parent sharing a label are one placement. */
export function findRepeatedLinks(diagrams: readonly Diagram[], plan: PresentationPlan): RepeatedLink[] {
  const catalog = diagramCatalog(diagrams);
  const placementsByChild = new Map<string, Map<string, LinkPlacement>>();
  for (const { parentName, nodeIndex, childName } of plan.links) {
    const nodeLabel = catalog.get(parentName)?.nodes[nodeIndex]?.labels[0] ?? `node ${nodeIndex}`;
    const placements = placementsByChild.get(childName) ?? new Map<string, LinkPlacement>();
    const placementKey = JSON.stringify([parentName, nodeLabel]);
    placements.set(placementKey, { parentName, nodeLabel });
    placementsByChild.set(childName, placements);
  }
  return Array.from(placementsByChild, ([childName, placements]) => ({
    childName,
    placements: Array.from(placements.values())
  })).filter(({ placements }) => placements.length > 1);
}
