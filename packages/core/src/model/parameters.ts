/**
 * A Parameters key that names one of the step's attributes sets it; the rest is the step's configuration. Only a wire
 * makes a Parameters object take effect.
 */
import * as yaml from 'js-yaml';

import { STUDYFLOW } from '@core/constants';
import { elementsIn, idOf, isMapping, listIn, type Element, type StudyModel } from '@core/model/index';
import type { TypeCatalog } from '@core/notation';

type Mapping = Record<string, unknown>;

/** `path` as in `Bot.Speed` or `Streams.0`. */
export function hasPath(node: unknown, path: string[]): boolean {
  for (const key of path) {
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, key)) return false;
    node = (node as Mapping)[key];
  }
  return true;
}

/** A value two of them set is an error, since nothing drawn orders the wires. */
export function mergeParameters(readerId: string, sources: [string, Mapping][]): Mapping {
  const into = (target: Mapping, source: Mapping, id: string, path: string[]): void => {
    for (const [key, value] of Object.entries(source)) {
      const at = [...path, key];
      if (!Object.hasOwn(target, key)) {
        target[key] = structuredClone(value);
      } else if (isMapping(target[key]) && isMapping(value)) {
        into(target[key], value, id, at);
      } else {
        const [other] = sources.find(([, carried]) => hasPath(carried, at))!;
        throw new Error(`${readerId} reads ${at.join('.')} from both ${other} and ${id}: set it in one of them.`);
      }
    }
  };
  const merged: Mapping = {};
  for (const [id, carried] of sources) into(merged, carried, id, []);
  return merged;
}

export function parametersIn(model: StudyModel, element: Element | undefined): Record<string, unknown> | undefined {
  if (!element || model.extensionType(element) !== STUDYFLOW.Parameters) return undefined;
  const entry = element.type === STUDYFLOW.Parameters ? element : model.entries(element).find((candidate) => candidate.type === STUDYFLOW.Parameters);
  let values: unknown = entry?.values;
  if (typeof values === 'string') {
    try {
      values = yaml.load(values);
    } catch {
      return undefined;
    }
  }
  return values && typeof values === 'object' && !Array.isArray(values) && Object.keys(values).length > 0 ? values as Record<string, unknown> : undefined;
}

/** The XML attributes its schema type declares. */
export function overridableIn(model: StudyModel, element: Element): Set<string> {
  const type = model.extensionType(element);
  if (!type) return new Set();
  return new Set(model.metamodel.descriptor(type).properties
    .filter((p) => p.isAttr && p.ns.prefix !== 'bpmn')
    .map((p) => p.ns.localName));
}

/** In the order its associations are written. */
export function wiredSourcesIn(model: StudyModel, element: Element): [string, Mapping][] {
  const sources: [string, Mapping][] = [];
  for (const association of elementsIn(element.dataInputAssociations)) {
    for (const ref of listIn(association.sourceRef)) {
      const id = idOf(ref);
      const values = parametersIn(model, model.get(id ?? undefined));
      if (id && values && !sources.some(([known]) => known === id)) sources.push([id, values]);
    }
  }
  return sources;
}

/** An attribute takes one value, never a mapping or a list. */
export function splitIn(model: StudyModel, element: Element, values: Mapping): { attributes: Mapping; rest: Mapping } {
  const names = overridableIn(model, element);
  const attributes: Mapping = {};
  const rest: Mapping = {};
  for (const [key, value] of Object.entries(values)) {
    if (!names.has(key)) rest[key] = value;
    else if (value === null || typeof value === 'object') {
      const got = value === null ? 'nothing' : Array.isArray(value) ? 'a list' : 'a mapping';
      throw new Error(`${element.id} reads ${key}, one of its attributes, which takes one value, not ${got}.`);
    } else attributes[key] = value;
  }
  return { attributes, rest };
}

export function wiredIn(model: StudyModel, element: Element): { attributes: Mapping; rest: Mapping } | undefined {
  const sources = wiredSourcesIn(model, element);
  return sources.length === 0 ? undefined : splitIn(model, element, mergeParameters(element.id!, sources));
}

export type AttributeOverride = {
  /** Its local name. */
  attribute: string;
  value: unknown;
  /** More than one is a clash a run refuses. */
  sources: Element[];
};

export function attributeOverridesIn(model: StudyModel, element: Element): Map<string, AttributeOverride> {
  const overrides = new Map<string, AttributeOverride>();
  const sources = wiredSourcesIn(model, element);
  if (sources.length === 0) return overrides;
  const names = overridableIn(model, element);
  for (const [id, values] of sources) {
    const source = model.get(id)!;
    for (const [key, value] of Object.entries(values)) {
      if (!names.has(key)) continue;
      const known = overrides.get(key);
      if (known) known.sources.push(source);
      else overrides.set(key, { attribute: key, value, sources: [source] });
    }
  }
  return overrides;
}

/** A sub-process reads each key that sets none of its attributes as a read-only property. */
export function wiredPropertiesIn(model: StudyModel, element: Element): { name: string; value: unknown; source: Element }[] {
  const names = overridableIn(model, element);
  return wiredSourcesIn(model, element).flatMap(([id, values]) => Object.entries(values)
    .filter(([key]) => !names.has(key))
    .map(([name, value]) => ({ name, value, source: model.get(id)! })));
}

/** Derived, not stored: an activity that names an `implementation` and is no instrument. */
export function isDataOperation(catalog: TypeCatalog, extensionType: string | undefined, implementation: unknown): boolean {
  if (extensionType && catalog.hasTag(extensionType, 'instrument')) return false;
  return typeof implementation === 'string' && implementation.trim() !== '';
}

export function isDataOperationIn(model: StudyModel, element: Element): boolean {
  return isDataOperation(model.metamodel.catalog, model.extensionType(element), model.attributeOrDefault(element, 'implementation'));
}
