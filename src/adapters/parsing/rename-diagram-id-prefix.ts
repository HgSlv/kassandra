import type { Cheerio, CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mermaid derives ids such as `my-svg-arrowhead` and `my-svg_flowchart-v2-pointEnd`; `my-svg2` is unrelated. */
const ownOrDerived = (id: string): string => `${escapeRegExp(id)}(?![A-Za-z0-9])(-?)`;

/** In CSS selectors, `url(#…)` and `href="#…"`. */
const ownOrDerivedIdReference = (id: string): RegExp => new RegExp(`#${ownOrDerived(id)}`, 'g');

const ownOrDerivedId = (id: string): RegExp => new RegExp(`^${ownOrDerived(id)}`);

/** Target ids hold no `_`, so `service` in the diagram `auth` cannot take the target id of the diagram `auth-service`. */
const renameTo =
  (uniqueId: string, before = '') =>
  (_match: string, hyphen: string): string =>
    `${before}${uniqueId}${hyphen && '_'}`;

export function renameDiagramIdPrefix(
  $: CheerioAPI,
  root: Cheerio<Element>,
  originalId: string,
  uniqueId: string
): void {
  if (originalId === uniqueId) return;
  const reference = ownOrDerivedIdReference(originalId);
  const ownId = ownOrDerivedId(originalId);

  for (const element of [root[0], ...root.find('*').toArray()]) {
    for (const [name, value] of Object.entries(element.attribs)) {
      const renamed =
        name === 'id' ? value.replace(ownId, renameTo(uniqueId)) : value.replace(reference, renameTo(uniqueId, '#'));
      if (renamed !== value) element.attribs[name] = renamed;
    }
  }

  root.find('style').each((_index, element) => {
    const style = $(element);
    const css = style.text();
    const renamedCss = css.replace(reference, renameTo(uniqueId, '#'));
    if (renamedCss !== css) style.text(renamedCss);
  });
}
