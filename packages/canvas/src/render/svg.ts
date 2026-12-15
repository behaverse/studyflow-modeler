/**
 * No module keeps a current document: an element is minted in the one it is drawn in, so two documents (a page and
 * its iframe, a browser's and jsdom's) never mix.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export type AttrValue = string | number | boolean | null | undefined;

/** `null`, `undefined` or `false` removes an attribute. */
export function attr<E extends Element>(element: E, attrs: Record<string, AttrValue>): E {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) {
      element.removeAttribute(name);
      continue;
    }
    element.setAttribute(name, String(value));
  }
  return element;
}

export function create<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  name: K,
  attrs?: Record<string, AttrValue>,
): SVGElementTagNameMap[K];
export function create(doc: Document, name: string, attrs?: Record<string, AttrValue>): SVGElement;
export function create(doc: Document, name: string, attrs?: Record<string, AttrValue>): SVGElement {
  const element = doc.createElementNS(SVG_NS, name) as SVGElement;
  if (attrs) attr(element, attrs);
  return element;
}

/** In `parent`'s document, as its last child. */
export function appendNew<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  name: K,
  attrs?: Record<string, AttrValue>,
): SVGElementTagNameMap[K];
export function appendNew(parent: Element, name: string, attrs?: Record<string, AttrValue>): SVGElement;
export function appendNew(parent: Element, name: string, attrs?: Record<string, AttrValue>): SVGElement {
  return append(parent, create(parent.ownerDocument, name, attrs));
}

/** For `foreignObject` content. */
export function createHtml<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  name: K,
): HTMLElementTagNameMap[K] {
  return doc.createElement(name);
}

export function append<E extends Node>(parent: Node, child: E): E {
  parent.appendChild(child);
  return child;
}

export function remove(element: Node | null | undefined): void {
  if (element && element.parentNode) element.parentNode.removeChild(element);
}

export function clear<E extends Node>(element: E): E {
  while (element.firstChild) element.removeChild(element.firstChild);
  return element;
}

export function transform(element: SVGElement, x: number, y: number): void {
  element.setAttribute('transform', `translate(${x}, ${y})`);
}

/** The origin when the element has no `translate`. */
export function translation(element: Element): { x: number; y: number } {
  const match = /translate\(\s*([^\s,)]+)[\s,]+([^\s,)]+)\s*\)/.exec(element.getAttribute('transform') ?? '');
  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 0, y: 0 };
}

export function group(doc: Document, x = 0, y = 0, attrs?: Record<string, AttrValue>): SVGGElement {
  const g = create(doc, 'g', attrs) as SVGGElement;
  if (x || y) transform(g, x, y);
  return g;
}
