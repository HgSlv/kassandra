import { Arrow, Box, MAX_BOXES_PER_DRAWING } from './drawing';

interface Cluster {
  readonly boxes: Box[];
  readonly dependencyCountByNeighbour: Map<Cluster, number>;
  dependencyCount: number;
}

interface Merge {
  readonly clusters: readonly [Cluster, Cluster];
  readonly modularityGain: number;
}

/** Limits how far a cluster grows beyond an even share, or a much-used file would pull everything into one. */
const UNEVENNESS_ALLOWED = 1.4;

function startWithOneClusterPerBox(boxes: readonly Box[], arrows: readonly Arrow[]): Cluster[] {
  const clusterByBox = new Map<Box, Cluster>(
    boxes.map((box) => [box, { boxes: [box], dependencyCountByNeighbour: new Map(), dependencyCount: 0 }])
  );
  for (const { from, to, dependencyCount } of arrows) {
    const [source, target] = [clusterByBox.get(from), clusterByBox.get(to)];
    if (!source || !target) continue;
    connect(source, target, dependencyCount);
    source.dependencyCount += dependencyCount;
    target.dependencyCount += dependencyCount;
  }
  return [...clusterByBox.values()];
}

function connect(left: Cluster, right: Cluster, dependencyCount: number): void {
  left.dependencyCountByNeighbour.set(right, (left.dependencyCountByNeighbour.get(right) ?? 0) + dependencyCount);
  right.dependencyCountByNeighbour.set(left, (right.dependencyCountByNeighbour.get(left) ?? 0) + dependencyCount);
}

/** Modularity compares how much clusters depend on each other with what chance alone would give. */
function findBestMerge(clusters: readonly Cluster[], maxBoxesPerCluster: number): Merge | undefined {
  const countedFromBothEnds = clusters.reduce((sum, { dependencyCount }) => sum + dependencyCount, 0);
  const allDependencies = countedFromBothEnds / 2;
  let best: Merge | undefined;
  for (const cluster of clusters) {
    for (const [neighbour, sharedDependencies] of cluster.dependencyCountByNeighbour) {
      if (cluster.boxes.length + neighbour.boxes.length > maxBoxesPerCluster) continue;
      const actualShare = sharedDependencies / allDependencies;
      const shareByChance = (cluster.dependencyCount * neighbour.dependencyCount) / (2 * allDependencies ** 2);
      const modularityGain = actualShare - shareByChance;
      if (!best || modularityGain > best.modularityGain) best = { clusters: [cluster, neighbour], modularityGain };
    }
  }
  return best;
}

function twoSmallest(clusters: readonly Cluster[]): readonly [Cluster, Cluster] {
  const [smallest, secondSmallest] = [...clusters].sort((left, right) => left.boxes.length - right.boxes.length);
  return [smallest, secondSmallest];
}

function absorb(cluster: Cluster, absorbed: Cluster): void {
  cluster.boxes.push(...absorbed.boxes);
  cluster.dependencyCount += absorbed.dependencyCount;
  for (const [neighbour, dependencyCount] of absorbed.dependencyCountByNeighbour) {
    neighbour.dependencyCountByNeighbour.delete(absorbed);
    if (neighbour !== cluster) connect(cluster, neighbour, dependencyCount);
  }
}

export interface ClusterCount {
  readonly fewest: number;
  readonly most: number;
}

export function clusterByDependencies(
  boxes: readonly Box[],
  arrows: readonly Arrow[],
  { fewest, most }: ClusterCount
): Box[][] {
  const evenShare = boxes.length / most;
  const maxBoxesPerCluster = Math.max(MAX_BOXES_PER_DRAWING, Math.ceil(evenShare * UNEVENNESS_ALLOWED));
  let clusters = startWithOneClusterPerBox(boxes, arrows);
  while (clusters.length > fewest) {
    const bestMerge = findBestMerge(clusters, maxBoxesPerCluster);
    const hasTooManyClusters = clusters.length > most;
    const isMergeWorthwhile = bestMerge !== undefined && bestMerge.modularityGain > 0;
    if (!hasTooManyClusters && !isMergeWorthwhile) break;
    const [cluster, absorbed] = bestMerge?.clusters ?? twoSmallest(clusters);
    absorb(cluster, absorbed);
    clusters = clusters.filter((candidate) => candidate !== absorbed);
  }
  return clusters.map((cluster) => boxes.filter((box) => cluster.boxes.includes(box)));
}
