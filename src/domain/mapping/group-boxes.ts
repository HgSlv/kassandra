import { clusterByDependencies } from './cluster-by-dependencies';
import { Arrow, arrowsWithin, Box, Drawing, MAX_BOXES_PER_DRAWING, redirectArrows } from './drawing';

/** With more folders than this, too little room is left for the files beside them. */
const MAX_FOLDERS_LEFT_UNGROUPED = 5;

interface Group {
  readonly label: string;
  readonly boxes: readonly Box[];
}

const withoutExtension = (label: string): string => label.replace(/(?<=.)\.\w+$/, '');

function shortLabel(box: Box, siblings: readonly Box[]): string {
  const short = withoutExtension(box.label);
  const isAmbiguous = siblings.some((sibling) => sibling !== box && withoutExtension(sibling.label) === short);
  return isAmbiguous ? box.label : short;
}

function mostUsed(boxes: readonly Box[], arrows: readonly Arrow[]): Box {
  const useCountByBox = new Map<Box, number>();
  for (const { to, dependencyCount } of arrows) {
    useCountByBox.set(to, (useCountByBox.get(to) ?? 0) + dependencyCount);
  }
  const useCountOf = (box: Box): number => useCountByBox.get(box) ?? 0;
  return boxes.reduce((best, box) => (useCountOf(box) > useCountOf(best) ? box : best));
}

function groupIntoNameRanges(boxes: readonly Box[], maxGroups: number): Group[] {
  const groupCount = Math.min(maxGroups, Math.ceil(boxes.length / MAX_BOXES_PER_DRAWING));
  const groupSize = Math.ceil(boxes.length / groupCount);
  return Array.from({ length: Math.ceil(boxes.length / groupSize) }, (_, index) => {
    const members = boxes.slice(index * groupSize, (index + 1) * groupSize);
    const [first, last] = [members[0], members[members.length - 1]];
    return { label: `${shortLabel(first, boxes)} to ${shortLabel(last, boxes)}`, boxes: members };
  });
}

function groupByDependencies(boxes: readonly Box[], arrows: readonly Arrow[], maxGroups: number): Group[] {
  const arrowsBetweenBoxes = arrowsWithin(boxes, arrows);
  const connected = new Set(arrowsBetweenBoxes.flatMap(({ from, to }) => [from, to]));
  const unconnected = boxes.filter((box) => !connected.has(box));
  if (connected.size === 0) return groupIntoNameRanges(boxes, maxGroups);

  const most = unconnected.length > 0 ? maxGroups - 1 : maxGroups;
  // People look for folders by name, so no more of them disappear into a group than must.
  const fewest = boxes.some(({ isFolder }) => isFolder) ? most : Math.min(2, most);
  const clusters = clusterByDependencies(
    boxes.filter((box) => connected.has(box)),
    arrowsBetweenBoxes,
    { fewest, most }
  ).map((members) => ({
    label: `${shortLabel(mostUsed(members, arrowsBetweenBoxes), boxes)} +${members.length - 1}`,
    boxes: members
  }));
  return unconnected.length > 0
    ? [...clusters, { label: `${unconnected.length} others`, boxes: unconnected }]
    : clusters;
}

function drawGroup({ label, boxes }: Group, arrows: readonly Arrow[]): Box {
  if (boxes.length === 1) return boxes[0];
  return {
    label,
    isFolder: false,
    opens: drawInGroups({ title: label, boxes, arrows: arrowsWithin(boxes, arrows) })
  };
}

export function drawInGroups({ title, boxes, arrows }: Drawing): Drawing {
  const isCrowded = boxes.length > MAX_BOXES_PER_DRAWING;
  if (!isCrowded) return { title, boxes, arrows };

  const folders = boxes.filter(({ isFolder }) => isFolder);
  const ungrouped = folders.length <= MAX_FOLDERS_LEFT_UNGROUPED ? folders : [];
  const groups = groupByDependencies(
    boxes.filter((box) => !ungrouped.includes(box)),
    arrows,
    MAX_BOXES_PER_DRAWING - ungrouped.length
  );

  const shownBoxFor = new Map(ungrouped.map((box) => [box, box]));
  for (const group of groups) {
    const groupBox = drawGroup(group, arrows);
    group.boxes.forEach((box) => shownBoxFor.set(box, groupBox));
  }
  return {
    title,
    boxes: [...new Set(shownBoxFor.values())],
    arrows: redirectArrows(arrows, (box) => shownBoxFor.get(box))
  };
}
