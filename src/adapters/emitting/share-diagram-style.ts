import { Element, findAll, removeElement, textContent } from '../parsing/svg-tree';

/** Ids that Mermaid derives from a diagram's own go on with `_` once renamed, as in `url(#diagram-a_gradient)`. */
const ownIdReference = (id: string): RegExp => new RegExp(`(?<=#)${id}(?![\\w-])`, 'g');
const ownOrDerivedIdReference = (id: string): RegExp => new RegExp(`(?<=#)${id}(?![A-Za-z0-9-])`, 'g');

/**
 * Mermaid repeats its style in every diagram, and a browser tries each copy on every element of the file. When all
 * are the same, this takes them out and returns one for everything in `scopeId`. Different ones stay: diagrams lie
 * inside each other, so the order of their rules decides how they look.
 *
 * The shared one points at gradients and shadows in `root`, the only diagram that is always in the file.
 */
export function takeSharedStyle(root: Element, otherRoots: readonly Element[], scopeId: string): string | undefined {
  const styles = [root, ...otherRoots].map((diagram) => ({
    id: diagram.attribs.id,
    elements: findAll(diagram, '> style')
  }));
  if (styles.some(({ elements }) => elements.length !== 1)) return undefined;

  const texts = styles.map(({ id, elements }) =>
    textContent(elements[0]).replace(ownOrDerivedIdReference(id), scopeId)
  );
  if (new Set(texts).size !== 1) return undefined;

  const [{ id, elements }] = styles;
  const shared = textContent(elements[0]).replace(ownIdReference(id), scopeId);
  for (const style of styles) removeElement(style.elements[0]);
  return shared;
}
