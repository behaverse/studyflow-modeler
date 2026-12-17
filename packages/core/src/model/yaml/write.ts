/** The {@link Writer} keeps what the file keeps; the {@link Speller} spells it in the short forms. */
import {
  DI_NODE_TYPES,
  compactDiNode,
  impliedTypeName,
  inlineYamlValue,
  isYamlValueProperty,
  keyItemsById,
  shortTypeName,
  splitBinding,
} from '@core/model/spelling';
import { EVENT_KINDS, LOOP_MARKERS, definitionId, fileKey, isRefLike, refId, refValue } from '@core/model/names';
import { BPMN, BPMNDI, PROV, STUDYFLOW, NON_EXTENSION_PREFIXES } from '@core/constants';
import type { Metamodel, PropertyDef } from '@core/model/metamodel';
import { isElement, isMapping, type Drawing, type Element, type Study, type Value } from '@core/model/types';
import { toPrefix } from '@core/naming';
import { RESERVED_DOC_KEYS, TARGET_NAMESPACE, diagramElement, localKeys, type Warn, type YamlDoc } from '@core/model/yaml/read';
import { inferredRoot, isHeadlessCollaboration } from '@core/model/root';
import { foldedStores } from '@core/model/stores';

/** Each property in its type's order, then the keys no schema declares; empty or default values and references to ids
 * not held are left out. */
class Writer {
  /** The layout map's order. */
  readonly order: string[] = [];

  private readonly metamodel: Metamodel;
  /** A reference to any other id is left out. */
  private readonly held: { has(id: string): boolean };
  private readonly warn?: Warn;

  constructor(metamodel: Metamodel, held: { has(id: string): boolean }, warn?: Warn) {
    this.metamodel = metamodel;
    this.held = held;
    this.warn = warn;
  }

  element(element: Element): Element {
    const out: Element = { type: element.type };
    if (typeof element.id === 'string') this.order.push(element.id);
    const host = this.metamodel.hostOf(element.type);
    const own = this.metamodel.has(host) ? this.metamodel.descriptor(host) : undefined;
    const wrapper = host === element.type ? undefined : this.metamodel.descriptor(element.type);
    const written = new Set(['type']);
    for (const p of own?.properties ?? []) {
      const key = p.ns.localName;
      written.add(key);
      if (key === 'extensionElements' && wrapper) {
        // A typed element's schema attributes stand where its schema's entry would.
        for (const wp of wrapper.properties) {
          const wkey = wp.ns.localName;
          if (localKeys(own!).has(wkey)) continue;
          written.add(wkey);
          this.property(out, element, wp, wkey);
        }
      }
      this.property(out, element, p, key);
    }
    for (const [key, value] of Object.entries(element)) {
      if (!written.has(key) && value !== undefined && !wrapper?.propertiesByName[key]) out[key] = value;
    }
    return out;
  }

  property(out: Record<string, Value | undefined>, element: Element, p: PropertyDef, key: string): void {
    const value = element[key];
    if (value === undefined || value === null) return;
    if (p.default !== undefined && value === p.default) return;
    // The run state is the file's own `state:`, not a property of the study.
    if (key === 'state' && element.type === STUDYFLOW.Study) return;
    if (p.isReference) {
      const ids = (p.isMany ? value as string[] : [value as string]).filter((id) => {
        if (this.held.has(id)) return true;
        this.warn?.(`'${element.id ?? element.type}' refers by ${key} to '${id}', which the document does not hold; the reference was left out`);
        return false;
      });
      if (p.isMany ? ids.length > 0 : ids.length === 1) out[key] = p.isMany ? ids : ids[0];
      return;
    }
    if (p.isMany) {
      if (!Array.isArray(value) || value.length === 0) return;
      out[key] = value.map((item) => this.value(item, p.type));
      return;
    }
    // YAML an edit wrote as text is written as the mapping the reader makes of it, so a save after an edit spells it
    // as a save after a reload does.
    if (isYamlValueProperty(p) && typeof value === 'string') {
      out[key] = (inlineYamlValue(value, p) ?? value) as Value;
      return;
    }
    out[key] = this.value(value, p.type);
  }

  private value(value: Value, declared: string | undefined): Value {
    if (Array.isArray(value)) {
      const list = declared && this.metamodel.elementList(declared);
      return list ? value.map((item) => this.value(item, list.type)) : value;
    }
    if (isElement(value)) return this.element(value);
    return value;
  }
}

/**
 * Spells a kept element (docs/format.qmd): type unless implied, id and name, attributes, `extensions`, documentation,
 * then the lists it holds, keyed by id.
 */
class Speller {
  private readonly metamodel: Metamodel;

  constructor(metamodel: Metamodel) {
    this.metamodel = metamodel;
  }

  /** An `entry` is no BPMN element, so it is spelled as it is. */
  element(element: Element, declared: string | undefined, entry = false): Record<string, unknown> {
    const el = entry ? element : this.asBpmn(element);
    const type = el.type;
    const own = this.metamodel.has(type) ? this.metamodel.descriptor(type).propertiesByName : undefined;
    const head: Record<string, unknown> = {};
    const attributes: Record<string, unknown> = {};
    const prose: Record<string, unknown> = {};
    const held: Record<string, unknown> = {};
    let entries: Value[] | undefined;
    if (type !== declared) head.type = shortTypeName(type);
    for (const [key, value] of Object.entries(el)) {
      const p = own?.[key];
      if (key === 'type' || value === undefined) continue;
      if (!p) attributes[key] = value;
      else if (key === 'id' || key === 'name') head[key] = value;
      else if (key === 'extensionElements' && Array.isArray(value)) entries = value;
      else if (key === 'documentation' && Array.isArray(value)) prose.documentation = this.documentation(value);
      else if (!this.kind(el, key, value, attributes)) this.property(type, p, value, isListOfElements(p, value) ? held : attributes);
    }
    if (type === BPMN.DataInputAssociation) splitParameter(attributes);
    const extensions = entries && entries.length > 0 ? { [fileKey(this.metamodel, type, 'extensionElements')]: this.entries(entries) } : {};
    const out = { ...head, ...attributes, ...extensions, ...prose, ...held };
    if (DI_NODE_TYPES.has(type)) compactDiNode(out);
    if (out.type !== undefined && impliedTypeName(out, declared) === type) delete out.type;
    return out;
  }

  /** The schema's entry goes first among its entries. */
  private asBpmn(element: Element): Element {
    const split = this.metamodel.split(element);
    if (!split) return element;
    split.bpmn.extensionElements = [split.entry, ...(Array.isArray(element.extensionElements) ? element.extensionElements : [])];
    return split.bpmn;
  }

  private property(type: string, p: PropertyDef, value: Value, out: Record<string, unknown>): void {
    const key = fileKey(this.metamodel, type, p.ns.localName);
    if (p.isReference && isElement(value)) out[key] = this.element(value, p.type);
    else if (isRefLike(this.metamodel, p)) out[key] = refValue(value);
    else if (isListOfElements(p, value)) {
      const items = (value as Value[]).map((item) => this.value(item, p.type));
      out[key] = keyItemsById(items) ?? items;
    } else out[key] = this.value(value, p.type);
  }

  /** Writes an event's one definition or an activity's marker under its kind's key; false when it is neither. */
  private kind(el: Element, key: string, value: Value, out: Record<string, unknown>): boolean {
    const own = this.metamodel.descriptor(el.type).propertiesByName;
    if (key === 'eventDefinitions' && Array.isArray(value) && value.length === 1 && isElement(value[0]) && typeof value[0].id === 'string') {
      const definition = value[0];
      const kind = EVENT_KINDS[definition.type];
      if (!kind || own[kind.key]) return false;
      const body = this.element(definition, definition.type);
      if (typeof el.id === 'string' && body.id === definitionId(el.id)) delete body.id;
      const main = kind.main && fileKey(this.metamodel, definition.type, kind.main);
      const keys = Object.keys(body);
      if (keys.length === 0) out[kind.key] = true;
      else if (keys.length === 1 && keys[0] === main && ['string', 'number'].includes(typeof body[main])) out[kind.key] = body[main];
      else out[kind.key] = body;
      return true;
    }
    if (key === 'loopCharacteristics' && isElement(value) && LOOP_MARKERS.has(value.type)) {
      // A standard loop names no type, so a multi-instance marker names its own.
      const body = this.element(value, BPMN.StandardLoopCharacteristics);
      out[fileKey(this.metamodel, el.type, key)] = Object.keys(body).length === 0 ? true : body;
      return true;
    }
    return false;
  }

  /** Keyed by type, run records always a list so the next run adds a line; interleaved types, which keying would
   * reorder, keep BPMN's list. */
  private entries(values: Value[]): Record<string, unknown> | unknown[] {
    const types = values.map((value) => (isElement(value) ? value.type : undefined));
    const runs = types.filter((type, index) => index === 0 || types[index - 1] !== type);
    if (types.some((type) => type === undefined) || new Set(runs).size !== runs.length) {
      return values.map((value) => (isElement(value) ? this.element(value, undefined, true) : value));
    }
    const out: Record<string, unknown> = {};
    values.forEach((value, index) => {
      const type = types[index]!;
      const body = this.element(value as Element, type, true);
      if (type === PROV.Activity) ((out[type] ??= []) as unknown[]).push(body);
      else if (!(type in out)) out[type] = body;
      else out[type] = [...(Array.isArray(out[type]) ? out[type] as unknown[] : [out[type]]), body];
    });
    return out;
  }

  private documentation(list: Value[]): unknown {
    if (list.every((item) => typeof item === 'string')) return list.length === 1 ? list[0] : list;
    return list.map((item) => (typeof item === 'string' ? { text: item } : this.value(item, BPMN.Documentation)));
  }

  private value(value: Value, declared: string | undefined): unknown {
    if (Array.isArray(value)) {
      const list = declared && this.metamodel.elementList(declared);
      return list ? value.map((item) => this.value(item, list.type)) : value.map((item) => (isElement(item) ? this.element(item, declared) : item));
    }
    if (isElement(value)) return this.element(value, declared);
    return value;
  }
}

/** The file writes one keyed by id. */
function isListOfElements(p: PropertyDef, value: Value): boolean {
  return !!p.isMany && !p.isReference && p.type !== BPMN.Documentation && Array.isArray(value) && value.some(isElement);
}

/** An input's transformation, `parameter = selection`, as its two keys, where the text is just that. */
function splitParameter(attributes: Record<string, unknown>): void {
  const text = attributes.transformation;
  if (typeof text !== 'string') return;
  const { slot, selection } = splitBinding(text);
  if (!slot || (selection === undefined ? slot : `${slot} = ${selection}`) !== text) return;
  const entries = Object.entries(attributes).flatMap(([key, value]): [string, unknown][] => (key !== 'transformation' ? [[key, value]]
    : [['parameter', slot], ...(selection === undefined ? [] : [['transformation', selection] as [string, unknown]])]));
  for (const key of Object.keys(attributes)) delete attributes[key];
  Object.assign(attributes, Object.fromEntries(entries));
}

/** By a writer of its own that keeps every reference. */
export function spelledElement(metamodel: Metamodel, element: Element, declared?: string): Record<string, unknown> {
  return new Speller(metamodel).element(new Writer(metamodel, { has: () => true }).element(element), declared);
}

function heldIds(study: Study): Set<string> {
  const ids = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isElement(value)) {
      if (typeof value.id === 'string') ids.add(value.id);
      Object.values(value).forEach(visit);
    }
  };
  study.roots.forEach(visit);
  return ids;
}

/** One the BPMN writer restores on its own. */
function redundantNamespace(metamodel: Metamodel, name: string, value: Value): boolean {
  if (!name.startsWith('xmlns:')) return false;
  const prefix = name.slice('xmlns:'.length);
  if (prefix === 'xsi') return true;
  return metamodel.packages.some((pkg) => pkg.prefix === prefix || (typeof value === 'string' && pkg.uri === value));
}

/** The file leaves out a diagram that only names the root the reader infers, or a collaboration with no pool, which
 * draws that same root. */
function redundantDiagram(node: Value, study: Study, metamodel: Metamodel): boolean {
  if (!isMapping(node) || Object.keys(node).some((key) => !['type', 'id', 'plane'].includes(key))) return false;
  const plane = node.plane;
  if (!isMapping(plane)) return true;
  if (Object.keys(plane).some((key) => !['type', 'id', 'bpmnElement'].includes(key))) return false;
  const named = refId(plane.bpmnElement);
  return named === undefined || named === inferredRoot(study, metamodel)?.id
    || study.roots.some((root) => root.id === named && isHeadlessCollaboration(root));
}

/** Both the YAML and the BPMN XML are written from this. `warn` hears each reference left out. */
export function writtenStudy(study: Study, metamodel: Metamodel, warn?: Warn): Study {
  const writer = new Writer(metamodel, heldIds(study), warn);
  const definitions: Record<string, Value> = {};
  const own = metamodel.descriptor(BPMN.Definitions);
  const holder: Element = { ...study.definitions, type: BPMN.Definitions };
  for (const p of own.properties) if (p.ns.localName !== 'id') writer.property(definitions, holder, p, p.ns.localName);
  for (const [key, value] of Object.entries(study.definitions)) {
    if (!(key in definitions) && !own.propertiesByName[key] && !redundantNamespace(metamodel, key, value)) definitions[key] = value;
  }
  const roots = study.roots.map((root) => writer.element(root));
  // Each drawing in the order its element is written, so the layout reads as the elements do.
  const layout = Object.fromEntries(writer.order.filter((id) => study.layout[id]).map((id) => [id, study.layout[id]]));
  const written: Study = { ...(study.id === undefined ? {} : { id: study.id }), definitions, roots, layout };
  const diagram = (study.diagram ?? []).filter((node, index, all) => !(index === 0 && all.length === 1 && redundantDiagram(node, study, metamodel)));
  if (diagram.length > 0) written.diagram = diagram;
  if (study.state && Object.keys(study.state).length > 0) written.state = study.state;
  return written;
}

/** An attribute a trait lends an element is written bare, so only its schema's declaration names it; the core's is
 * always listed. */
function schemasOf(metamodel: Metamodel, written: Study): Record<string, string> {
  const prefixes = new Set(['studyflow']);
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isElement(value)) {
      for (const [key, item] of Object.entries(value)) {
        if (key.includes(':')) prefixes.add(toPrefix(key));
        else if (key !== 'type' && metamodel.has(value.type)) {
          const prefix = metamodel.propertyOf(value.type, key)?.ns.prefix;
          if (prefix && !NON_EXTENSION_PREFIXES.has(prefix)) prefixes.add(prefix);
        }
        if ((key === 'type' || key === 'structureRef') && typeof item === 'string' && item.includes(':') && !item.includes('://')) prefixes.add(toPrefix(item));
        visit(item);
      }
    }
  };
  written.roots.forEach(visit);
  const out: Record<string, string> = {};
  for (const prefix of [...prefixes].sort()) {
    const uri = metamodel.package(prefix)?.uri ?? written.definitions[`xmlns:${prefix}`];
    if (prefix !== 'bpmn' && typeof uri === 'string') out[prefix] = uri;
  }
  for (const [key, uri] of Object.entries(written.definitions)) {
    if (key.startsWith('xmlns:') && typeof uri === 'string') out[key.slice('xmlns:'.length)] = uri;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** A box or a route alone is its text; anything more a mapping under the file's keys. */
function layoutLine(metamodel: Metamodel, drawing: Drawing): unknown {
  const keys = Object.keys(drawing);
  if (keys.length === 1 && (keys[0] === 'bounds' || keys[0] === 'waypoint') && typeof drawing[keys[0]] === 'string') return drawing[keys[0]];
  const diType = 'waypoint' in drawing ? BPMNDI.BPMNEdge : BPMNDI.BPMNShape;
  return Object.fromEntries(Object.entries(drawing).map(([key, value]) => [fileKey(metamodel, diType, key), value]));
}

export function writeStudy(study: Study, metamodel: Metamodel, warn?: Warn): YamlDoc {
  const written = writtenStudy(study, metamodel, warn);
  const speller = new Speller(metamodel);
  const doc: YamlDoc = {};
  if (written.id !== undefined) doc.id = written.id;
  doc.schemas = schemasOf(metamodel, written);
  const { type: _type, ...definitions } = speller.element({ ...written.definitions, type: BPMN.Definitions }, BPMN.Definitions);
  for (const key of Object.keys(definitions)) if (key.startsWith('xmlns:')) delete definitions[key];
  if (definitions.targetNamespace === TARGET_NAMESPACE) delete definitions.targetNamespace;
  if (Object.keys(definitions).length > 0) doc.definitions = definitions;
  const unkeyable: unknown[] = [];
  const folded = foldedStores(metamodel, written.roots);
  for (const [id, reference] of folded) reference.dataStoreRef = written.roots.find((root) => root.id === id)!;
  const roots = written.roots.filter((root) => !folded.has(String(root.id))).map((root) => speller.element(root, BPMN.RootElement));
  const keyed = keyItemsById(roots);
  if (!keyed) unkeyable.push(...roots);
  else {
    for (const [key, body] of Object.entries(keyed)) {
      if (!RESERVED_DOC_KEYS.has(key) && !(key in doc)) doc[key] = body;
      else unkeyable.push({ id: key, ...(body as object) });
    }
  }
  if (unkeyable.length > 0) doc.elements = unkeyable;
  if (Object.keys(written.layout).length > 0) {
    doc.layout = Object.fromEntries(Object.entries(written.layout).map(([id, drawing]) => [id, layoutLine(metamodel, drawing)]));
  }
  if (written.diagram) {
    doc.diagram = written.diagram.map((node) => speller.element(diagramElement(node as Record<string, unknown>, metamodel, written.definitions), BPMNDI.BPMNDiagram));
  }
  if (written.state) doc.state = written.state;
  return doc;
}
