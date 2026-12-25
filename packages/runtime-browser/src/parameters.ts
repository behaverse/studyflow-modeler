import { BPMN, STUDYFLOW } from '@core/constants';
import { literal } from '@core/engine';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import { hasPath, mergeParameters, parametersIn, splitIn } from '@core/model/parameters';
import { toLocalName } from '@core/naming';
import { filled } from '@core/placeholder';
import { PARTICIPANT } from '@core/runCheck';

export const listIn = (value: Value | undefined): Value[] => (Array.isArray(value) ? value : []);

export const elementsIn = (value: Value | undefined): Element[] => listIn(value).filter(isElement);

/** A `bpmn:Property` a container declares, or a `bpmn:DataStore` the study does. */
type PropertyDecl = { id: string; name: string; itemType?: string; dataState?: string; value?: unknown };

function readProperties(model: StudyModel, container: Element): PropertyDecl[] {
  return declarations(model, elementsIn(container.properties).filter((p) => model.host(p) === BPMN.Property));
}

/** The study's data stores; the file's state for one wins over the value it declares. */
function readStores(model: StudyModel): PropertyDecl[] {
  const state = model.study.state ?? {};
  return declarations(model, model.study.roots.filter((root) => model.host(root) === BPMN.DataStore))
    .map((store) => (store.id in state ? { ...store, value: state[store.id] } : store));
}

function declarations(model: StudyModel, declared: Element[]): PropertyDecl[] {
  const text = (value: Value | undefined): string | undefined => (typeof value === 'string' ? value : undefined);
  return declared
    .filter((p) => typeof p.id === 'string')
    .map((p) => ({
      id: p.id!,
      name: typeof p.name === 'string' && p.name.length > 0 ? p.name : p.id!,
      itemType: text(model.get(idOf(p.itemSubjectRef) ?? undefined)?.structureRef),
      dataState: isElement(p.dataState) ? text(p.dataState.name) : undefined,
      value: literal(model.attribute(p, 'value')),
    }))
    .filter((decl) => Boolean(decl.name));
}

export type BoundParameters = {
  /** The link's values and the study's seed. */
  values: Record<string, unknown>;
  /** Names the link supplied that the study already carried a value for. */
  overridden: string[];
  /** Supplied, but declared by no wired Parameters, property, data store or study attribute, and not the participant's
   * number, which the runner itself reads. */
  undeclared: string[];
  /** Declared names a `{name}` reference needs and nothing has bound; the study cannot run until they are given. */
  unbound: string[];
};

const NUMERIC_TYPE = /^(integer|int|long|short|byte|real|double|float|decimal|number)$/;
const BOOLEAN_TYPE = /^bool(ean)?$/;

/** URL parameters arrive as text; the declaration they bind to says what they are. */
function coerce(value: unknown, type: string | undefined): unknown {
  if (typeof value !== 'string') return value;
  const declared = toLocalName((type ?? '').toLowerCase());
  if (NUMERIC_TYPE.test(declared)) {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  }
  if (BOOLEAN_TYPE.test(declared)) return value === 'true' || value === '1';
  return value;
}

/** An overriding value takes the type of the one it replaces. */
function coerceLike(value: string, replaced: unknown): unknown {
  if (typeof replaced === 'number') return coerce(value, 'number');
  if (typeof replaced === 'boolean') return coerce(value, 'boolean');
  return value;
}

/** The `studyflow:Parameters` a container declares, by id, each a copy a link may change. */
function readParameterObjects(model: StudyModel, container: Element): Map<string, Record<string, unknown>> {
  const objects = new Map<string, Record<string, unknown>>();
  for (const element of elementsIn(container.flowElements)) {
    const values = parametersIn(model, element);
    if (values && element.id) objects.set(element.id, structuredClone(values));
  }
  return objects;
}

function readInputSources(container: Element): Map<string, string[]> {
  const inputs = new Map<string, string[]>();
  for (const element of elementsIn(container.flowElements)) {
    const sources = elementsIn(element.dataInputAssociations)
      .flatMap((association) => listIn(association.sourceRef).map(idOf))
      .filter((id): id is string => typeof id === 'string');
    if (sources.length > 0 && element.id) inputs.set(element.id, sources);
  }
  return inputs;
}

/** The data elements some step reads, at any depth: a Parameters object takes effect only through such a wire. */
function wiredSources(container: Element): Set<string> {
  const ids = new Set<string>();
  const visit = (node: Element): void => {
    for (const sources of readInputSources(node).values()) for (const id of sources) ids.add(id);
    for (const element of elementsIn(node.flowElements)) if (element.flowElements) visit(element);
  };
  visit(container);
  return ids;
}

/** Every name the study declares a value for, at any depth; the Parameters wired into a sub-process declare their keys. */
function declaredNames(model: StudyModel, container: Element, attributes: Map<string, unknown>): Set<string> {
  const names = new Set<string>([...attributes.keys(), ...readStores(model).map((store) => store.name)]);
  const objects = new Map<string, Record<string, unknown>>();
  const gather = (node: Element): void => {
    for (const [id, values] of readParameterObjects(model, node)) objects.set(id, values);
    for (const element of elementsIn(node.flowElements)) if (element.flowElements) gather(element);
  };
  gather(container);
  const visit = (node: Element): void => {
    for (const property of readProperties(model, node)) names.add(property.name);
    for (const element of elementsIn(node.flowElements)) {
      if (!element.flowElements) continue;
      for (const association of elementsIn(element.dataInputAssociations)) {
        for (const source of listIn(association.sourceRef)) for (const name of Object.keys(objects.get(idOf(source) ?? '') ?? {})) names.add(name);
      }
      visit(element);
    }
  };
  visit(container);
  return names;
}

function declaredValues(model: StudyModel, container: Element): Record<string, unknown> {
  return valuesOf(readProperties(model, container));
}

function valuesOf(declared: PropertyDecl[]): Record<string, unknown> {
  return Object.fromEntries(declared.filter((p) => p.value !== undefined).map((p) => [p.name, p.value]));
}

/** Binds what a run was launched with to what the study declares, then substitutes `{name}` wherever it is written. */
export function bindParameters(
  model: StudyModel,
  process: Element,
  study: Element,
  given: Record<string, string>,
): BoundParameters & { wired: Map<string, Record<string, unknown>> } {
  const wired = wiredSources(process);
  const objects = readParameterObjects(model, process);
  // A link binds the study's data stores and its process's properties, a property hiding a store of its name.
  const properties = new Map([...readStores(model), ...readProperties(model, process)].map((p) => [p.name, p.itemType]));
  // The Study's one attribute a run is launched with; its others (`runtime`, `version`) are about the study, not run values.
  const attributes = new Map<string, string | undefined>([['seed', model.metamodel.property(STUDYFLOW.Study, 'seed')?.type]]);

  const values: Record<string, unknown> = {};
  const overridden: string[] = [];
  const undeclared: string[] = [];

  for (const [name, raw] of Object.entries(given)) {
    // A dotted name reaches inside a Parameters object (`Bot.Speed`); a link replaces one value, never a whole mapping or list.
    const path = name.split('.');
    const carriers = [...objects].filter(([id, carried]) => wired.has(id) && hasPath(carried, path));
    if (carriers.length > 0) {
      for (const [id, carried] of carriers) {
        const holder = path.slice(0, -1).reduce((node: any, key) => node[key], carried);
        const leaf = path[path.length - 1];
        const replaced = holder[leaf];
        if (replaced !== null && typeof replaced === 'object') {
          throw new Error(`The link sets '${name}', a whole ${Array.isArray(replaced) ? 'list' : 'mapping'} in ${id}: `
            + `set one value inside it instead, as ${name}.<key>.`);
        }
        holder[leaf] = coerceLike(raw, replaced);
      }
      overridden.push(name);
      // A name the study also declares binds there too: `{name}` reads properties, never Parameters.
      if (!properties.has(name) && !attributes.has(name)) continue;
    }
    const bound = properties.has(name) ? coerce(raw, properties.get(name))
      : attributes.has(name) ? coerce(raw, attributes.get(name))
      : raw;
    if (!properties.has(name) && !attributes.has(name) && name !== PARTICIPANT) undeclared.push(name);
    values[name] = bound;
  }

  // A study attribute: the link's value wins over the file's.
  for (const [name, type] of attributes) {
    if (name in values) {
      if (study[name] !== undefined) overridden.push(name);
      study[name] = coerce(values[name], type) as Value;
    } else if (study[name] !== undefined) {
      values[name] = study[name];
    }
  }

  // An undeclared `{name}` is someone else's placeholder (`{COMPLETION_CODE}`) and stays; a declared one left unbound
  // blocks the run.
  const declared = declaredNames(model, process, attributes);
  const unbound = new Set<string>();
  const substitute = (text: string, scope: Record<string, unknown>): string => filled(text, (name) => {
    const bound = scope[name];
    if (bound !== undefined && bound !== '') return bound;
    if (declared.has(name)) unbound.add(name);
    return undefined;
  });

  const substituteValue = (value: Value, scope: Record<string, unknown>): Value => {
    if (typeof value === 'string') return substitute(value, scope);
    if (Array.isArray(value)) return value.map((item) => substituteValue(item, scope));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substituteValue(item as Value, scope)]));
    return value;
  };

  /** Skips flow elements, bound in their own scope, and references, whose text is the named element's. */
  const substituteIn = (element: Element, scope: Record<string, unknown>, seen: Set<Element>): void => {
    if (seen.has(element)) return;
    seen.add(element);
    for (const [key, value] of Object.entries(element)) {
      if (key === 'type' || key === 'flowElements' || value === undefined || model.propertyAt(element, key)?.isReference) continue;
      if (typeof value === 'string') element[key] = substitute(value, scope);
      else if (isElement(value)) substituteIn(value, scope, seen);
      else if (Array.isArray(value)) for (const item of value) { if (isElement(item)) substituteIn(item, scope, seen); }
      else if (value && typeof value === 'object') element[key] = substituteValue(value, scope);
    }
  };

  /** An inner container's properties hide an outer's; a step reads the Parameters wired into it, from its container or
   * one around it. */
  const reads = new Map<string, Record<string, unknown>>();
  const bindContainer = (container: Element, inherited: Record<string, unknown>, outer: Map<string, Record<string, unknown>>): void => {
    const carried = container === process ? objects : readParameterObjects(model, container);
    const reachable = new Map([...outer, ...carried]);
    const inputs = readInputSources(container);
    const scope = container === process ? inherited : { ...inherited, ...declaredValues(model, container) };

    substituteIn(container, scope, new Set());
    for (const element of elementsIn(container.flowElements)) {
      const sources = [...new Set(inputs.get(element.id ?? ''))]
        .flatMap((id): [string, Record<string, unknown>][] => (reachable.has(id) ? [[id, reachable.get(id)!]] : []));
      // A key naming one of the step's attributes sets it (`instrument: WO`); the rest is a task's settings, a sub-process's
      // read-only properties.
      let rest: Record<string, unknown> = {};
      if (sources.length > 0 && element.id) {
        const split = splitIn(model, element, mergeParameters(element.id, sources));
        for (const [name, value] of Object.entries(split.attributes)) model.setAttribute(element, name, value as Value);
        rest = split.rest;
        reads.set(element.id, rest);
      }
      if (element.flowElements) bindContainer(element, { ...scope, ...rest }, reachable);
      else substituteIn(element, scope, new Set());
    }
  };

  // A link's values over the file's.
  const rootScope = { ...valuesOf(readStores(model)), ...declaredValues(model, process), ...values };
  bindContainer(process, rootScope, new Map());

  const seen = new Set<Element>([process]);
  for (const root of model.study.roots) substituteIn(root, rootScope, seen);

  return { values, overridden: [...new Set(overridden)], undeclared, unbound: [...unbound], wired: reads };
}
