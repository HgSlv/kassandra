import type { Cheerio, CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `_` is left out: Mermaid derives ids such as `my-svg_flowchart-v2-pointEnd`, which are renamed too. */
const ID_CONTINUATION = '[A-Za-z0-9-]';

/** Matches in CSS selectors, `url(#…)` and `href="#…"`. */
const ownOrDerivedIdReference = (id: string): RegExp => new RegExp(`#${escapeRegExp(id)}(?!${ID_CONTINUATION})`, 'g');

const ownOrDerivedId = (id: string): RegExp => new RegExp(`^${escapeRegExp(id)}(?!${ID_CONTINUATION})`);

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
      const renamed = name === 'id' ? value.replace(ownId, uniqueId) : value.replace(reference, `#${uniqueId}`);
      if (renamed !== value) element.attribs[name] = renamed;
    }
  }

  root.find('style').each((_index, element) => {
    const style = $(element);
    const css = style.text();
    const renamedCss = css.replace(reference, `#${uniqueId}`);
    if (renamedCss !== css) style.text(renamedCss);
  });
}
