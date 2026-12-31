import { Element, findAll, replaceText, textContent } from './svg-tree';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mermaid derives ids such as `my-svg-arrowhead` and `my-svg_flowchart-v2-pointEnd`; `my-svg2` is unrelated. */
const ownOrDerivedPattern = (id: string): string => `${escapeRegExp(id)}(?![A-Za-z0-9])(-?)`;

/** In CSS selectors, `url(#…)` and `href="#…"`. */
export const ownOrDerivedIdReference = (id: string): RegExp => new RegExp(`(?<=#)${ownOrDerivedPattern(id)}`, 'g');

export const ownIdReference = (id: string): RegExp => new RegExp(`(?<=#)${escapeRegExp(id)}(?![\\w-])`, 'g');

const ownOrDerivedId = (id: string): RegExp => new RegExp(`^${ownOrDerivedPattern(id)}`);

/** Target ids hold no `_`, so `service` in the diagram `auth` cannot take the target id of the diagram `auth-service`. */
const renameTo =
  (uniqueId: string) =>
  (_match: string, hyphen: string): string =>
    hyphen ? `${uniqueId}_` : uniqueId;

export function renameDiagramIdPrefix(root: Element, originalId: string, uniqueId: string): void {
  if (originalId === uniqueId) return;
  const reference = ownOrDerivedIdReference(originalId);
  const ownId = ownOrDerivedId(originalId);
  const rename = renameTo(uniqueId);

  for (const element of [root, ...findAll(root, '*')]) {
    for (const [name, value] of Object.entries(element.attribs)) {
      const renamed = value.replace(name === 'id' ? ownId : reference, rename);
      if (renamed !== value) element.attribs[name] = renamed;
    }
  }

  for (const style of findAll(root, 'style')) {
    const css = textContent(style);
    const renamedCss = css.replace(reference, rename);
    if (renamedCss !== css) replaceText(style, renamedCss);
  }
}
