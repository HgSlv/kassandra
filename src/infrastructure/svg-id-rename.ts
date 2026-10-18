import type { Cheerio, CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Characters that continue an id token. `_` is not one of them: Mermaid derives ids such as
 * `my-svg_flowchart-v2-pointEnd` from the root id, and those are renamed along with it.
 */
const ID_TOKEN_CONTINUATION = '[A-Za-z0-9-]';

/** `#<id>` used as a whole token or as the prefix of a derived id, as in CSS selectors, `url(#…)` and `href="#…"`. */
const idReferencePattern = (id: string): RegExp =>
  new RegExp(`#${escapeRegExp(id)}(?!${ID_TOKEN_CONTINUATION})`, 'g');

/** An `id` attribute value that is `id` itself or an id derived from it. */
const ownIdPattern = (id: string): RegExp => new RegExp(`^${escapeRegExp(id)}(?!${ID_TOKEN_CONTINUATION})`);

/**
 * Renames the diagram's root id `originalId` to `uniqueId` throughout its document: in every
 * `id` attribute that is or derives from it, in every `#`-reference to those ids in any other
 * attribute (href, xlink:href, marker-*, fill, style, ...) and in the text of its `<style>` elements.
 */
export function renameDiagramIdPrefix(
  $: CheerioAPI,
  root: Cheerio<Element>,
  originalId: string,
  uniqueId: string
): void {
  if (originalId === uniqueId) return;
  const reference = idReferencePattern(originalId);
  const ownId = ownIdPattern(originalId);

  for (const element of [root[0], ...root.find('*').toArray()]) {
    for (const [name, value] of Object.entries(element.attribs)) {
      const renamed = name === 'id' ? value.replace(ownId, uniqueId) : value.replace(reference, `#${uniqueId}`);
      if (renamed !== value) element.attribs[name] = renamed;
    }
  }

  root.find('style').each((_, style) => {
    const styleElement = $(style);
    const css = styleElement.text();
    const renamed = css.replace(reference, `#${uniqueId}`);
    if (renamed !== css) styleElement.text(renamed);
  });
}
