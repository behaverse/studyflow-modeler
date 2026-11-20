/**
 * Tiny SVG DOM helpers, so the canvas needs no rendering dependency: `create`, `appendNew`, `attr`,
 * `append`, `transform`, `clear` and `remove` cover everything the drawers do.
 *
 * SVG elements must be created in the SVG namespace; `foreignObject` children live
 * in the HTML namespace. An element is minted in the {@link Document} it will be drawn in, which the caller hands
 * over: `appendNew` takes it from the parent, `create` is told. No module keeps a current one, so two canvases in two
 * documents (a page and its iframe, a browser's and jsdom's) never mint in each other's.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Attribute values accepted by {@link attr}; numbers are stringified. */
export type AttrValue = string | number | boolean | null | undefined;

/** Set (or, when the value is `null`/`undefined`, remove) attributes on an element. */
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

/** Create an SVG element of `name` in `doc`, optionally applying `attrs`: one that is not drawn into its parent yet. */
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

/** Create an SVG element of `name` as the last child of `parent`, in the document `parent` is in. */
export function appendNew<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  name: K,
  attrs?: Record<string, AttrValue>,
): SVGElementTagNameMap[K];
export function appendNew(parent: Element, name: string, attrs?: Record<string, AttrValue>): SVGElement;
export function appendNew(parent: Element, name: string, attrs?: Record<string, AttrValue>): SVGElement {
  return append(parent, create(parent.ownerDocument, name, attrs));
}

/** Create an HTML element in `doc` (for `foreignObject` content). */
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

/** Apply a `translate(x,y)` transform to a group. */
export function transform(element: SVGElement, x: number, y: number): void {
  element.setAttribute('transform', `translate(${x}, ${y})`);
}

/** Where the `translate` in an element's `transform` puts it; the origin when it has none. */
export function translation(element: Element): { x: number; y: number } {
  const match = /translate\(\s*([^\s,)]+)[\s,]+([^\s,)]+)\s*\)/.exec(element.getAttribute('transform') ?? '');
  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 0, y: 0 };
}

/** Create a `<g>` in `doc`, translated to `(x, y)`, optionally carrying `attrs`. */
export function group(doc: Document, x = 0, y = 0, attrs?: Record<string, AttrValue>): SVGGElement {
  const g = create(doc, 'g', attrs) as SVGGElement;
  if (x || y) transform(g, x, y);
  return g;
}
