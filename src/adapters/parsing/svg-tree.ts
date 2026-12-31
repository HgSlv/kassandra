import { selectAll, selectOne } from 'css-select';
import render from 'dom-serializer';
import { cloneNode, DomHandler, Element, Text } from 'domhandler';
import type { AnyNode, ChildNode } from 'domhandler';
import { appendChild, prepend, removeElement, textContent } from 'domutils';
import { Parser } from 'htmlparser2';

/** Every call needs it: in HTML mode, text inside a `<style>` is written unescaped and `foreignObject` is not found. */
const XML_MODE = { xmlMode: true };

/** Nothing reads the rest, and a browser may end a written comment earlier than this parser did. */
class ContentOnlyHandler extends DomHandler {
  oncomment(): void {}
  onprocessinginstruction(): void {}
}

export function parseElement(markup: string): Element {
  const handler = new ContentOnlyHandler(undefined, XML_MODE);
  new Parser(handler, XML_MODE).end(markup);
  const root = handler.dom.find((node) => node instanceof Element);
  if (!root) throw new Error('The markup holds no element.');
  return root;
}

export const serializeElement = (element: Element): string => render(element, XML_MODE);

/** In document order, without `root` itself; a selector starting with `>` finds only its children. */
export const findAll = (root: Element, selector: string): Element[] =>
  selectAll<AnyNode, Element>(selector, root, XML_MODE);

export const findFirst = (root: Element, selector: string): Element | null =>
  selectOne<AnyNode, Element>(selector, root, XML_MODE);

export function replaceText(element: Element, text: string): void {
  element.children = [];
  appendChild(element, new Text(text));
}

export function wrapIn(wrapper: Element, element: Element): void {
  prepend(element, wrapper);
  appendChild(wrapper, element);
}

export const copyChildren = (element: Element): ChildNode[] => element.children.map((child) => cloneNode(child, true));

export { appendChild, Element, removeElement, textContent };
