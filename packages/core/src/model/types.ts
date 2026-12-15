/** The `.studyflow.yaml` file's own structure with nothing left implicit; the BPMN XML is a projection of it. */

export type Value = string | number | boolean | null | Element | Value[] | { [key: string]: Value };

export type Element = {
  /** Qualified: `bpmn:Task`. */
  type: string;
  id?: string;
  [property: string]: Value | undefined;
};

/** How the file draws an element: `bounds: x y w h`, `waypoint: x,y x,y`, `label`, `fill`, `stroke`, `font`, ... */
export type Drawing = Record<string, Value>;

/** Keyed by element id. */
export type State = Record<string, unknown>;

export type Study = {
  /** The definitions' id. */
  id?: string;
  /** `targetNamespace`, `exporter`, namespace declarations. */
  definitions: Record<string, Value>;
  /** In file order. */
  roots: Element[];
  /** By element id, in file order. */
  layout: Record<string, Drawing>;
  /** Diagram interchange the layout cannot hold (a second diagram, a plane element the layout cannot spell). */
  diagram?: Value[];
  state?: State;
};

export function isMapping(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isElement(value: unknown): value is Element {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { type?: unknown }).type === 'string';
}

export function listIn(value: Value | undefined): Value[] {
  return Array.isArray(value) ? value : [];
}

export function elementsIn(value: Value | undefined): Element[] {
  return listIn(value).filter(isElement);
}
