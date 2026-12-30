import { Arrow, Box, MAX_BOXES_PER_DRAWING } from './drawing';

interface Cluster {
  readonly boxes: Box[];
  readonly weightByNeighbour: Map<Cluster, number>;
  totalWeight: number;
}

interface Merge {
  readonly pair: readonly [Cluster, Cluster];
  readonly gain: number;
}

/** Lets a group grow this far beyond an even share, so that a much-used file does not pull everything into one group. */
const UNEVENNESS_ALLOWED = 1.4;

function startClusters(boxes: readonly Box[], arrows: readonly Arrow[]): Cluster[] {
  const clusterOf = new Map<Box, Cluster>(
    boxes.map((box) => [box, { boxes: [box], weightByNeighbour: new Map(), totalWeight: 0 }])
  );
  for (const { from, to, weight } of arrows) {
    const [a, b] = [clusterOf.get(from), clusterOf.get(to)];
    if (!a || !b) continue;
    addNeighbour(a, b, weight);
    a.totalWeight += weight;
    b.totalWeight += weight;
  }
  return [...clusterOf.values()];
}

function addNeighbour(a: Cluster, b: Cluster, weight: number): void {
  a.weightByNeighbour.set(b, (a.weightByNeighbour.get(b) ?? 0) + weight);
  b.weightByNeighbour.set(a, (b.weightByNeighbour.get(a) ?? 0) + weight);
}

/** The gain in modularity: how much more the two depend on each other than chance would have it. */
function findBestMerge(clusters: readonly Cluster[], maxSize: number): Merge | undefined {
  const allWeight = clusters.reduce((sum, { totalWeight }) => sum + totalWeight, 0) / 2;
  let best: Merge | undefined;
  for (const cluster of clusters) {
    for (const [neighbour, weight] of cluster.weightByNeighbour) {
      if (cluster.boxes.length + neighbour.boxes.length > maxSize) continue;
      const gain = weight / allWeight - (cluster.totalWeight * neighbour.totalWeight) / (2 * allWeight ** 2);
      if (!best || gain > best.gain) best = { pair: [cluster, neighbour], gain };
    }
  }
  return best;
}

function twoSmallest(clusters: readonly Cluster[]): readonly [Cluster, Cluster] {
  const [first, second] = [...clusters].sort((a, b) => a.boxes.length - b.boxes.length);
  return [first, second];
}

function absorb(cluster: Cluster, absorbed: Cluster): void {
  cluster.boxes.push(...absorbed.boxes);
  cluster.totalWeight += absorbed.totalWeight;
  for (const [neighbour, weight] of absorbed.weightByNeighbour) {
    neighbour.weightByNeighbour.delete(absorbed);
    if (neighbour !== cluster) addNeighbour(cluster, neighbour, weight);
  }
}

export interface ClusterCount {
  readonly fewest: number;
  readonly most: number;
}

/** Puts boxes that depend on each other together, for as long as that helps or there are still too many clusters. */
export function clusterBoxes(boxes: readonly Box[], arrows: readonly Arrow[], { fewest, most }: ClusterCount): Box[][] {
  const maxSize = Math.max(MAX_BOXES_PER_DRAWING, Math.ceil((boxes.length / most) * UNEVENNESS_ALLOWED));
  let clusters = startClusters(boxes, arrows);
  while (clusters.length > fewest) {
    const best = findBestMerge(clusters, maxSize);
    if (clusters.length <= most && !(best && best.gain > 0)) break;
    const [cluster, absorbed] = best?.pair ?? twoSmallest(clusters);
    absorb(cluster, absorbed);
    clusters = clusters.filter((candidate) => candidate !== absorbed);
  }
  return clusters.map((cluster) => boxes.filter((box) => cluster.boxes.includes(box)));
}
