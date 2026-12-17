/** Every spelling reads: the short forms and the long ones. */
import * as yaml from 'js-yaml';

import {
  DI_NODE_TYPES,
  YAML_DUMP_OPTIONS,
  compactDiNode,
  expandDiNode,
  expandInlineFlow,
  impliedTypeName,
  inlineYamlValue,
  isExpressionType,
  isYamlValueProperty,
  keyedMapToList,
  longTypeName,
} from '@core/model/spelling';
import { EVENT_KINDS, definitionId, isRefLike, modelKey, refId } from '@core/model/names';
import { BPMN, BPMNDI } from '@core/constants';
import type { Descriptor, Metamodel, PropertyDef } from '@core/model/metamodel';
import { MODDLE_BUILTIN_TYPES } from '@core/notation/moddlePackage';
import { isElement, isMapping, type Drawing, type Element, type Value } from '@core/model/types';
import { toPrefix } from '@core/naming';

export type Warn = (message: string) => void;

/** The keys of a file's top level that are not root elements. */
export const RESERVED_DOC_KEYS = new Set(['id', 'schemas', 'definitions', 'elements', 'layout', 'diagram', 'state']);

export type YamlDoc = Record<string, unknown>;

/** The target namespace BPMN requires of every document, which a file leaves out unless it names another. */
export const TARGET_NAMESPACE = 'http://bpmn.io/schema/bpmn';

export function localKeys(descriptor: Descriptor): Set<string> {
  return new Set(descriptor.properties.map((p) => p.ns.localName));
}

/** A BPMN element with its schema type's entry becomes that type, as the file spells it, when the entry can fold. */
export function foldTyped(metamodel: Metamodel, element: Element): Element {
  const entries = element.extensionElements;
  if (!Array.isArray(entries)) return element;
  const typed = entries.filter((entry): entry is Element => isElement(entry) && metamodel.attachOf(entry.type) === element.type);
  if (typed.length !== 1) return element;
  const [entry] = typed;
  const own = localKeys(metamodel.descriptor(element.type));
  const keys = Object.keys(entry).filter((key) => key !== 'type');
  if (keys.some((key) => own.has(key) || key in element || key.includes(':'))) return element;
  const rest = entries.filter((other) => other !== entry);
  const folded: Element = { ...element, type: entry.type };
  delete folded.extensionElements;
  for (const key of keys) folded[key] = entry[key];
  if (rest.length > 0) folded.extensionElements = rest;
  return folded;
}

/** The id is the event's with `_Def`, unless the mapping names another. */
function definitionOf(key: string, value: unknown, eventId: unknown): Record<string, unknown> | undefined {
  const type = Object.keys(EVENT_KINDS).find((candidate) => EVENT_KINDS[candidate].key === key);
  if (!type) return undefined;
  const id = typeof eventId === 'string' ? { id: definitionId(eventId) } : {};
  const { main } = EVENT_KINDS[type];
  if (value === true) return { type, ...id };
  if (isMapping(value)) return { type, ...id, ...value };
  return main ? { type, ...id, [main]: value } : undefined;
}

function markerOf(value: unknown): unknown {
  if (value === true) return { type: BPMN.StandardLoopCharacteristics };
  return isMapping(value) && !('type' in value) ? { type: BPMN.StandardLoopCharacteristics, ...value } : value;
}

function isEntryValue(value: unknown): value is Record<string, unknown> | Record<string, unknown>[] {
  return isMapping(value) || (Array.isArray(value) && value.length > 0 && value.every(isMapping));
}

function entriesOf(type: string, value: unknown): Record<string, unknown>[] {
  return (Array.isArray(value) ? value : [value]).filter(isMapping).map((body) => ({ type, ...body }));
}

/** Entries keyed by their prefixed types, as the file writes them. */
function isKeyedEntries(value: unknown): value is Record<string, unknown> {
  return isMapping(value) && Object.keys(value).every((key) => key.includes(':'));
}

/** In the order written. */
function entriesIn(value: unknown[] | Record<string, unknown>): unknown[] {
  return Array.isArray(value) ? value : Object.entries(value).flatMap(([type, body]) => entriesOf(type, body));
}

export class Reader {
  readonly layout: Record<string, Drawing> = {};
  private readonly ids = new Map<string, Element>();
  private readonly references: { element: Element; key: string; many: boolean; context: string }[] = [];
  /** The data stores read inside their references, which the study holds as root elements. */
  private inline: Element[] = [];

  private readonly metamodel: Metamodel;
  private readonly warn: Warn;
  /** The definitions' declarations, including the namespaces of foreign elements. */
  private readonly namespaces: Record<string, unknown>;
  /** Whether a drawing written on an element moves to the layout: not in diagram interchange, which is drawing itself. */
  private readonly drawings: boolean;

  constructor(metamodel: Metamodel, warn: Warn, namespaces: Record<string, unknown>, drawings = true) {
    this.metamodel = metamodel;
    this.warn = warn;
    this.namespaces = namespaces;
    this.drawings = drawings;
  }

  /** `declared` is the type its holder expects. */
  element(raw: Record<string, unknown>, declared: string | undefined): Element {
    let node = raw;
    let type: string;
    let typed: string | undefined;
    const spelled = typeof node.type === 'string' ? node.type : undefined;
    if (spelled?.includes(':') && declared?.startsWith('bpmn:') && this.metamodel.attachOf(longTypeName(spelled))) {
      typed = longTypeName(spelled);
      type = typed;
    } else {
      const { type: _type, ...props } = node;
      const name = spelled ?? impliedTypeName(props, declared) ?? declared;
      if (!name) throw new Error(`Element is missing a 'type': ${JSON.stringify(raw).slice(0, 120)}`);
      type = longTypeName(name);
      if (!this.metamodel.has(type)) {
        // A type of a namespace only the definitions declare (BPMN XML's foreign extensions) is kept as written; any
        // other unknown type is a mistake.
        const prefix = toPrefix(type);
        if (this.metamodel.package(prefix) || typeof this.namespaces[`xmlns:${prefix}`] !== 'string') throw new Error(`unknown type <${type}>`);
        return { ...(node as Record<string, Value>), type };
      }
    }
    const host = typed ? this.metamodel.attachOf(typed)! : type;
    const own = this.metamodel.descriptor(host);
    const wrapper = typed ? this.metamodel.descriptor(typed) : undefined;
    node = { ...node };
    delete node.type;
    node = this.longForm(node, host);
    if (DI_NODE_TYPES.has(type)) expandDiNode(node);

    const element: Element = { type };
    if (this.drawings) this.inlineDrawing(node, own, host);
    for (const [key, raw] of Object.entries(node)) {
      if (raw === undefined || raw === null) continue;
      const p = own.propertiesByName[key] ?? (wrapper && !own.propertiesByName[key] ? wrapper.propertiesByName[key] : undefined);
      if (!p) {
        element[key] = raw as Value;
        // A key of a namespace no loaded schema owns is foreign by design; a bare or undeclared one is likely a typo.
        if (!key.includes(':')) this.warn(`unknown key '${key}' on ${type} kept as a raw attribute (typo, or its schema is not loaded?)`);
        else if (this.metamodel.package(toPrefix(key))) this.warn(`unknown attribute <${key}> on ${type}`);
        continue;
      }
      this.property(element, p, raw);
    }
    if (typeof element.id === 'string' && element.id) {
      if (this.ids.has(element.id)) this.warn(`the id '${element.id}' names two elements; a reference to it reaches only the last`);
      this.ids.set(element.id, element);
    }
    return typed ? element : foldTyped(this.metamodel, element);
  }

  /** Undoes the file's short forms; a key no property of `host` holds stays as it is. */
  private longForm(node: Record<string, unknown>, host: string): Record<string, unknown> {
    const own = this.metamodel.descriptor(host).propertiesByName;
    const out: Record<string, unknown> = {};
    const entries: unknown[] = [];
    for (const [key, value] of Object.entries(node)) {
      const name = modelKey(this.metamodel, host, key);
      const definition = own.eventDefinitions && !own[name] ? definitionOf(key, value, node.id) : undefined;
      if (name === 'extensionElements' && own[name] && (Array.isArray(value) || isKeyedEntries(value))) entries.push(...entriesIn(value));
      else if (name === 'loopCharacteristics' && own[name]) out[name] = markerOf(value);
      else if (own[name]) out[name] = value;
      else if (definition) out.eventDefinitions = [definition];
      else if (key.includes(':') && isEntryValue(value)) entries.push(...entriesOf(key, value));
      else out[key] = value;
    }
    if (entries.length > 0) out.extensionElements = entries;
    if (host === BPMN.DataInputAssociation && typeof out.parameter === 'string') {
      out.transformation = typeof out.transformation === 'string' ? `${out.parameter} = ${out.transformation}` : out.parameter;
      delete out.parameter;
    }
    return out;
  }

  /** Under the property's local name; a reference loses its `$`. */
  property(element: Element, p: PropertyDef, raw: unknown): void {
    const name = p.ns.localName;
    if (p.isReference && !p.isMany && isMapping(raw) && this.metamodel.isA(p.type, BPMN.DataStore)) {
      const store = this.element(raw, p.type);
      if (typeof store.id !== 'string' || !store.id) {
        this.warn(`a data store written inside '${element.id ?? element.type}' has no id; left out`);
        return;
      }
      this.inline.push(store);
      raw = store.id;
    }
    if (p.isReference) {
      element[name] = (p.isMany ? (Array.isArray(raw) ? raw : [raw]).map((id) => String(refId(id))) : String(refId(raw))) as Value;
      this.references.push({ element, key: name, many: !!p.isMany, context: element.type });
      return;
    }
    if (isRefLike(this.metamodel, p)) raw = refId(raw);
    if (p.isMany) {
      const list = Array.isArray(raw) ? raw as unknown[]
        : typeof raw === 'string' && p.type === BPMN.Documentation ? [raw]
        : keyedMapToList(raw);
      element[name] = list.map((item) => this.value(expandInlineFlow(item), p.type));
      return;
    }
    element[name] = isYamlValueProperty(p) ? yamlValue(raw) : this.value(raw, p.type);
  }

  private value(raw: unknown, declared: string | undefined): Value {
    const elementType = !!declared && !MODDLE_BUILTIN_TYPES.has(declared);
    if (Array.isArray(raw)) {
      const list = elementType ? this.metamodel.elementList(declared!) : undefined;
      return list ? raw.map((item) => this.value(item, list.type)) : raw as Value;
    }
    if (isMapping(raw)) {
      if (!('type' in raw) && !elementType) return raw as Value;
      return this.simplified(this.element(raw, declared));
    }
    return raw as Value;
  }

  /** An expression or documentation of nothing but text reads as the text, a list holder as its list. */
  private simplified(element: Element): Value {
    const key = isExpressionType(element.type) ? 'body' : element.type === BPMN.Documentation ? 'text' : undefined;
    const text = key ? element[key] : undefined;
    if (typeof text === 'string' && text !== '' && Object.keys(element).every((other) => other === 'type' || other === key)) return text;
    const list = this.metamodel.elementList(element.type);
    if (list && Object.keys(element).every((key) => key === 'type' || key === list.ns.localName)) {
      const items = element[list.ns.localName];
      if (Array.isArray(items) && items.length > 0) return items;
    }
    return element;
  }


  /** Moves the drawing written on an element (`bounds`, `waypoint`, colours) to the layout. */
  private inlineDrawing(node: Record<string, unknown>, own: Descriptor, host: string): void {
    const id = typeof node.id === 'string' ? node.id : undefined;
    const diType = 'bounds' in node && !own.propertiesByName.bounds ? BPMNDI.BPMNShape
      : 'waypoint' in node && !own.propertiesByName.waypoint ? BPMNDI.BPMNEdge : diTypeOf(this.metamodel, host);
    const di = this.metamodel.descriptor(diType).propertiesByName;
    const drawing: Record<string, unknown> = {};
    for (const key of Object.keys(node)) {
      if (key === 'id' || own.propertiesByName[key] || !di[key]) continue;
      drawing[key] = node[key];
      delete node[key];
    }
    if (id && Object.keys(drawing).length > 0) this.drawn(id, diType, drawing);
  }

  /** Wins over what the element itself wrote of it. */
  drawn(id: string, diType: string, drawing: Record<string, unknown>): void {
    this.layout[id] = canonicalDrawing(this.metamodel, diType, { ...this.layout[id], ...drawing });
  }

  /** Those read since the last take, in the order met. */
  takeInline(): Element[] {
    const taken = this.inline;
    this.inline = [];
    return taken;
  }

  typeOf(id: string): string | undefined {
    return this.ids.get(id)?.type;
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  /** References to ids the file does not hold are left out, with a warning, as the BPMN reader leaves them out. */
  resolve(): void {
    for (const { element, key, many, context } of this.references) {
      const ids = (many ? element[key] as string[] : [element[key] as string]).filter((id) => {
        if (this.ids.has(id)) return true;
        this.warn(`${context}#${key} names '${id}', which no element is; left out`);
        return false;
      });
      if (many) element[key] = ids;
      else if (ids.length > 0) element[key] = ids[0];
      else delete element[key];
    }
  }
}

/** The attribute holds text, so a list, a number or a mapping with a `type` is read as its text. */
function yamlValue(raw: unknown): Value {
  const text = typeof raw === 'string' ? raw : yaml.dump(raw, YAML_DUMP_OPTIONS);
  return (inlineYamlValue(text, { type: 'YAMLString' }) ?? text) as Value;
}

/** In the file's spelling and key order. */
export function canonicalDrawing(metamodel: Metamodel, diType: string, drawing: Record<string, unknown>): Drawing {
  const expanded = { ...drawing };
  expandDiNode(expanded);
  const ordered: Record<string, unknown> = {};
  const taken = new Set<string>();
  for (const p of metamodel.descriptor(diType).properties) {
    // Written under its local name, as every property is; a colour's two vocabularies fold to one key below.
    const key = [p.ns.localName, p.ns.name].find((candidate) => candidate in expanded);
    if (key === undefined || p.ns.localName in ordered) continue;
    ordered[p.ns.localName] = expanded[key];
    taken.add(key);
  }
  for (const [key, value] of Object.entries(expanded)) if (!taken.has(key) && !(key in ordered)) ordered[key] = value;
  compactDiNode(ordered);
  return ordered as Drawing;
}

export function diTypeOf(metamodel: Metamodel, host: string): string {
  const routed = [BPMN.SequenceFlow, BPMN.MessageFlow, BPMN.Association, BPMN.DataAssociation];
  return routed.some((type) => metamodel.isA(host, type)) ? BPMNDI.BPMNEdge : BPMNDI.BPMNShape;
}

/** A reader of its own, since a diagram's ids are not the study's elements' and its references stay the ids they name. */
export function diagramElement(raw: Record<string, unknown>, metamodel: Metamodel, namespaces: Record<string, unknown>): Element {
  return new Reader(metamodel, () => {}, namespaces, false).element(raw, BPMNDI.BPMNDiagram);
}
