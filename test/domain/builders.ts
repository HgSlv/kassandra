import { Diagram, DiagramNode } from '../../src/domain';

/** A node of a fixed size at the origin, for tests where only its labels matter. */
export const node = (index: number, labels: string[]): DiagramNode => ({
  index,
  labels,
  frame: { x: 0, y: 0, width: 100, height: 50 },
  translate: { x: 0, y: 0 }
});

/** A square diagram, for tests where only its name and nodes matter. */
export const diagram = (name: string, nodes: DiagramNode[] = [], size = 100): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox: { x: 0, y: 0, width: size, height: size },
  contentBounds: { x: 0, y: 0, width: size, height: size },
  nodes
});
