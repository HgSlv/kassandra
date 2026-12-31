import { clusterBoxes } from './cluster-boxes';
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
  const usesOf = new Map(boxes.map((box) => [box, 0]));
  for (const { to, weight } of arrows) usesOf.set(to, (usesOf.get(to) ?? 0) + weight);
  return boxes.reduce((best, box) => ((usesOf.get(box) ?? 0) > (usesOf.get(best) ?? 0) ? box : best));
}

/** For boxes that nothing ties together: `add() to get()`. */
function groupByName(boxes: readonly Box[], maxGroups: number, siblings: readonly Box[]): Group[] {
  const groupCount = Math.min(maxGroups, Math.ceil(boxes.length / MAX_BOXES_PER_DRAWING));
  const groupSize = Math.ceil(boxes.length / groupCount);
  return Array.from({ length: Math.ceil(boxes.length / groupSize) }, (_, index) => {
    const members = boxes.slice(index * groupSize, (index + 1) * groupSize);
    const [first, last] = [members[0], members[members.length - 1]];
    return { label: `${shortLabel(first, siblings)} to ${shortLabel(last, siblings)}`, boxes: members };
  });
}

function groupByDependencies(boxes: readonly Box[], arrows: readonly Arrow[], maxGroups: number): Group[] {
  const inner = arrowsWithin(boxes, arrows);
  const tied = new Set(inner.flatMap(({ from, to }) => [from, to]));
  const others = boxes.filter((box) => !tied.has(box));
  if (tied.size === 0) return groupByName(boxes, maxGroups, boxes);

  const most = others.length > 0 ? maxGroups - 1 : maxGroups;
  // People look for folders by name, so no more of them disappear into a group than must.
  const fewest = boxes.some(({ isFolder }) => isFolder) ? most : Math.min(2, most);
  const clusters = clusterBoxes(
    boxes.filter((box) => tied.has(box)),
    inner,
    { fewest, most }
  ).map((members) => ({
    label: `${shortLabel(mostUsed(members, inner), boxes)} +${members.length - 1}`,
    boxes: members
  }));
  return others.length > 0 ? [...clusters, { label: `${others.length} others`, boxes: others }] : clusters;
}

/** Splits a crowded drawing into groups that open into drawings of their own, until none is crowded. */
export function drawInGroups({ title, boxes, arrows }: Drawing): Drawing {
  if (boxes.length <= MAX_BOXES_PER_DRAWING) return { title, boxes, arrows };

  const folders = boxes.filter(({ isFolder }) => isFolder);
  const ungrouped = folders.length <= MAX_FOLDERS_LEFT_UNGROUPED ? folders : [];
  const groups = groupByDependencies(
    boxes.filter((box) => !ungrouped.includes(box)),
    arrows,
    MAX_BOXES_PER_DRAWING - ungrouped.length
  );

  const standInFor = new Map(ungrouped.map((box) => [box, box]));
  for (const group of groups) {
    const standIn: Box =
      group.boxes.length === 1
        ? group.boxes[0]
        : {
            label: group.label,
            isFolder: false,
            opens: drawInGroups({
              title: group.label,
              boxes: group.boxes,
              arrows: arrowsWithin(group.boxes, arrows)
            })
          };
    group.boxes.forEach((box) => standInFor.set(box, standIn));
  }
  return {
    title,
    boxes: [...new Set(standInFor.values())],
    arrows: redirectArrows(arrows, (box) => standInFor.get(box))
  };
}
