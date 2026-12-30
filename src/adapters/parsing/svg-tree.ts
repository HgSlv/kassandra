import { is, selectAll } from 'css-select';
import render from 'dom-serializer';
import { cloneNode, DomHandler, Element, Text } from 'domhandler';
import type { AnyNode, ChildNode } from 'domhandler';
import { appendChild, prepend, textContent } from 'domutils';
import { Parser } from 'htmlparser2';

/** Every call needs it: in HTML mode, text inside a `<style>` is written unescaped and `foreignObject` is not found. */
const XML = { xmlMode: true };

/** Browsers and this parser disagree on where some comments end, so markup hidden in one could come alive. */
class CommentDroppingHandler extends DomHandler {
  oncomment(): void {}
  onprocessinginstruction(): void {}
}

/** The first element of the markup. */
export function parseSvg(markup: string): Element {
  const handler = new CommentDroppingHandler(undefined, XML);
  new Parser(handler, XML).end(markup);
  const root = handler.dom.find((node) => node instanceof Element);
  if (!root) throw new Error('The markup holds no element.');
  return root;
}

export const serializeSvg = (root: Element): string => render(root, XML);

/** In document order, without `root` itself; a selector starting with `>` finds only its children. */
export const findAll = (root: Element, selector: string): Element[] => selectAll<AnyNode, Element>(selector, root, XML);

export const matches = (element: Element, selector: string): boolean => is<AnyNode, Element>(element, selector, XML);

export const textOf = (nodes: readonly Element[]): string => nodes.map((node) => textContent(node)).join('');

export function replaceText(element: Element, text: string): void {
  element.children = [];
  appendChild(element, new Text(text));
}

export function wrapIn(wrapper: Element, element: Element): void {
  prepend(element, wrapper);
  appendChild(wrapper, element);
}

export const copyChildren = (element: Element): ChildNode[] => element.children.map((child) => cloneNode(child, true));

export { appendChild, Element };
