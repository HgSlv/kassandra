import { ownIdReference, ownOrDerivedIdReference } from '../parsing/rename-diagram-id-prefix';
import { Element, findAll, removeElement, textContent } from '../parsing/svg-tree';

/** Browsers try every copy of a style on every element of the file, which makes large presentations slow to open. */
export function takeSharedStyle(root: Element, otherRoots: readonly Element[], scopeId: string): string | undefined {
  const styles = [root, ...otherRoots].map((diagram) => ({
    diagramId: diagram.attribs.id,
    elements: findAll(diagram, '> style')
  }));
  const hasEachOneStyle = styles.every(({ elements }) => elements.length === 1);
  if (!hasEachOneStyle) return undefined;

  const comparableStyles = styles.map(({ diagramId, elements }) =>
    textContent(elements[0]).replace(ownOrDerivedIdReference(diagramId), scopeId)
  );
  const areAllTheSame = new Set(comparableStyles).size === 1;
  // Diagrams lie inside each other, so where styles differ, the order of their rules decides how they look.
  if (!areAllTheSame) return undefined;

  // The root is the only diagram that is always in the file, so its gradients and shadows are safe to point at.
  const [rootStyle] = styles;
  const shared = textContent(rootStyle.elements[0]).replace(ownIdReference(rootStyle.diagramId), scopeId);
  for (const style of styles) removeElement(style.elements[0]);
  return shared;
}
