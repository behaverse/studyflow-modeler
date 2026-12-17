import { STUDYFLOW, NON_EXTENSION_PREFIXES } from '@core/constants';
import type { Metamodel, PropertyDef } from '@core/model/metamodel';
import { expandInline } from '@core/model/spelling';
import { inferredRoot, isHeadlessCollaboration } from '@core/model/root';
import { elementsIn, isElement, isMapping, type Element, type Study, type Value } from '@core/model/types';
import { toLocalName, toPrefix } from '@core/naming';
import { compose, partsOf, recompose, type Composed, type Parts } from '@core/notation/composed';

export type { Drawing, Element, State, Study, Value } from '@core/model/types';
export { elementsIn, isElement, isMapping, listIn } from '@core/model/types';

/** `parent` is none for a root. */
export type Holder = { parent?: Element; key: string };

export class StudyModel {
  readonly study: Study;
  readonly metamodel: Metamodel;
  private readonly byId = new Map<string, Element>();
  private readonly holders = new Map<Element, Holder>();

  constructor(study: Study, metamodel: Metamodel) {
    this.study = study;
    this.metamodel = metamodel;
    this.reindex();
  }

  /** Call after an edit adds, moves or removes elements. */
  reindex(): void {
    this.byId.clear();
    this.holders.clear();
    for (const root of this.study.roots) this.indexUnder(root, { key: 'rootElements' });
  }

  /** Without a parent, the list is the study's roots. */
  file(element: Element, parent: Element | undefined, key = 'rootElements'): void {
    const list = parent ? (Array.isArray(parent[key]) ? parent[key] as Value[] : (parent[key] = [])) : this.study.roots;
    if (!list.includes(element)) list.push(element as never);
    this.indexUnder(element, { parent, key });
  }

  /** Returns where `element` was. */
  unfile(element: Element): Holder | undefined {
    const holder = this.holders.get(element);
    if (!holder) return undefined;
    const list = holder.parent ? holder.parent[holder.key] : this.study.roots;
    if (Array.isArray(list)) {
      const at = list.indexOf(element as never);
      if (at >= 0) list.splice(at, 1);
    } else if (holder.parent && holder.parent[holder.key] === element) {
      delete holder.parent[holder.key];
    }
    const forget = (value: Value | undefined): void => {
      if (Array.isArray(value)) value.forEach(forget);
      else if (isElement(value)) {
        this.holders.delete(value);
        if (typeof value.id === 'string' && this.byId.get(value.id) === value) this.byId.delete(value.id);
        for (const [key, child] of Object.entries(value)) if (key !== 'type') forget(child);
      }
    };
    forget(element);
    return holder;
  }

  /** A write that sets a property to an element calls this. */
  indexUnder(element: Element, holder: Holder): void {
    const visit = (value: Value | undefined, at: Holder): void => {
      if (Array.isArray(value)) value.forEach((item) => visit(item, at));
      else if (isElement(value)) {
        this.holders.set(value, at);
        if (typeof value.id === 'string' && value.id) this.byId.set(value.id, value);
        for (const [key, child] of Object.entries(value)) if (key !== 'type') visit(child, { parent: value, key });
      }
    };
    visit(element, holder);
  }

  get(id: string | undefined): Element | undefined {
    return id === undefined ? undefined : this.byId.get(id);
  }

  /** In file order. */
  elements(): IterableIterator<Element> {
    return this.byId.values();
  }

  /** Ids or none, each before what it holds. */
  all(): IterableIterator<Element> {
    return this.holders.keys();
  }

  /** The nearest id up its holders: an issue is reported against it. */
  ownerOf(element: Element): string | undefined {
    for (let at: Element | undefined = element; at; at = this.parentOf(at)) if (typeof at.id === 'string') return at.id;
    return undefined;
  }

  /** An extension entry is read as its own type. */
  propertyAt(element: Element, key: string): PropertyDef | undefined {
    if (this.holders.get(element)?.key === 'extensionElements') return this.metamodel.has(element.type) ? this.metamodel.property(element.type, key) : undefined;
    return this.property(element, key);
  }

  holderOf(element: Element): Holder | undefined {
    return this.holders.get(element);
  }

  parentOf(element: Element): Element | undefined {
    return this.holders.get(element)?.parent;
  }

  host(element: Element): string {
    return this.metamodel.hostOf(element.type);
  }

  /** By its BPMN element or its schema type. */
  isA(element: Element | undefined, type: string): boolean {
    if (!element) return false;
    const host = this.host(element);
    return this.metamodel.isA(host, type) || (host !== element.type && this.metamodel.isA(element.type, type));
  }

  property(element: Element, key: string): PropertyDef | undefined {
    return this.metamodel.propertyOf(element.type, key);
  }

  /** Its own type when a schema types it, else its first schema entry's; a provenance record is no such entry. */
  extensionType(element: Element): string | undefined {
    return extensionTypeOf(element, this.host(element) !== element.type);
  }

  /** As the entry its BPMN XML writes: `{type, ...attributes}`. */
  typedEntry(element: Element): Element | undefined {
    return this.metamodel.split(element)?.entry;
  }

  /** Its own value, else its schema entry's in `extensionElements`. */
  attribute(element: Element, name: string): Value | undefined {
    return heldAttribute(element, name, this.host(element) !== element.type);
  }

  /** Its own value, else what the siblings that spell it say: `implementation` off `runtime`, and `runtime` off
   * `implementation`. */
  stated(element: Element, name: string): Value | undefined {
    const own = this.attribute(element, name);
    const composed = own === undefined ? this.composedOf(element) : undefined;
    if (!composed) return own;
    if (composed.parts.some((part) => part.name === name)) return partsOf(composed, this.attribute(element, composed.name))[name];
    if (name !== composed.name || composed.parts.every((part) => this.attribute(element, part.name) === undefined)) return undefined;
    return compose(composed, this.partsHeld(element, composed));
  }

  attributeOrDefault(element: Element, name: string): Value | undefined {
    const value = this.stated(element, name);
    if (value !== undefined) return value;
    const type = this.extensionType(element);
    // Beside a whole that leaves a part out, or that its parts do not spell, the part's default would be untrue.
    const composed = this.composedOf(element);
    if (composed?.parts.some((part) => part.name === name) && this.attribute(element, composed.name) !== undefined) return undefined;
    const declared = this.property(element, name) ?? (type ? this.metamodel.property(type, name) : undefined);
    return declared?.default as Value | undefined;
  }

  private composedOf(element: Element): Composed | undefined {
    return this.metamodel.catalog.composedOf(this.extensionType(element));
  }

  private partsHeld(element: Element, composed: Composed): Parts {
    return Object.fromEntries(composed.parts.map(({ name }) => {
      const value = this.attributeOrDefault(element, name);
      return [name, value === undefined ? undefined : String(value)];
    }));
  }

  /** The whole that `changes` to its parts make over what the element holds; undefined when they make none. */
  recomposed(element: Element, changes: Record<string, unknown>): string | undefined {
    const composed = this.composedOf(element);
    const texts = Object.fromEntries(Object.entries(changes).map(([name, value]) => [name, value === undefined || value === null ? undefined : String(value)]));
    return composed && recompose(composed, this.partsHeld(element, composed), texts);
  }

  /** `undefined` removes it. A part (`runtime`) is written as the whole it spells, and a whole replaces the parts held. */
  setAttribute(element: Element, name: string, value: Value | undefined): void {
    const composed = this.composedOf(element);
    const part = !!composed?.parts.some((candidate) => candidate.name === name);
    this.put(element, part ? composed!.name : name, part ? this.recomposed(element, { [name]: value }) : value);
    if (part || name === composed?.name) composed!.parts.forEach((candidate) => this.put(element, candidate.name, undefined));
  }

  /** On the element when it holds `name` or its type declares it, else on its schema entry. */
  private put(element: Element, name: string, value: Value | undefined): void {
    const type = this.extensionType(element);
    const entry = type && type !== element.type && !(name in element) && !this.property(element, name)
      ? this.entries(element).find((candidate) => candidate.type === type) : undefined;
    const holder = entry ?? element;
    if (value === undefined) delete holder[name];
    else holder[name] = value;
  }

  entries(element: Element): Element[] {
    return elementsIn(element.extensionElements);
  }

  /** The root itself when typed so, else the entry it carries. */
  studyOf(root: Element | undefined): Element | undefined {
    if (!root) return undefined;
    return root.type === STUDYFLOW.Study ? root : this.entries(root).find((entry) => entry.type === STUDYFLOW.Study);
  }

  /** The root the drawing names, unless that is a collaboration with no pool; else the inferred one. */
  primaryRoot(): Element | undefined {
    const plane = this.study.diagram?.[0];
    const named = isMapping(plane) && isMapping(plane.plane) ? this.get(String(plane.plane.bpmnElement ?? '')) : undefined;
    if (named && !isHeadlessCollaboration(named)) return named;
    return inferredRoot(this.study, this.metamodel);
  }

  runtime(): string {
    const runtime = this.studyOf(this.primaryRoot())?.runtime;
    return typeof runtime === 'string' && runtime ? runtime : 'local';
  }
}

/** {@link StudyModel.extensionType} without a model: `typed` guesses from the type, one not of BPMN. */
export function extensionTypeOf(element: Element | undefined, typed = !element?.type.startsWith('bpmn:')): string | undefined {
  if (!element) return undefined;
  if (typed) return element.type;
  return elementsIn(element.extensionElements).find((entry) => isExtensionPrefix(toPrefix(entry.type)))?.type;
}

/** {@link StudyModel.attribute} without a model. */
export function heldAttribute(element: Element | undefined, name: string, typed = !element?.type.startsWith('bpmn:')): Value | undefined {
  if (!element) return undefined;
  if (name in element) return element[name];
  const type = extensionTypeOf(element, typed);
  return type && type !== element.type ? elementsIn(element.extensionElements).find((entry) => entry.type === type)?.[name] : undefined;
}

export function isExtensionPrefix(prefix: string | undefined): boolean {
  return !!prefix && !NON_EXTENSION_PREFIXES.has(prefix);
}

/** The model holds a YAML-typed value as a mapping; this dumps it. */
export function yamlText(value: Value | undefined): string | undefined {
  if (typeof value === 'string') return value;
  return value && typeof value === 'object' && !Array.isArray(value) && !isElement(value) ? expandInline(value) : undefined;
}

/** As a field shows it: the schema's default when unset, documentation as one text, a YAML-typed value as its text. */
export function readAttribute(model: StudyModel, element: Element | undefined, name: string): Value | undefined {
  if (!element) return undefined;
  const local = toLocalName(name);
  const value = model.attributeOrDefault(element, local);
  if (local === 'documentation' && Array.isArray(value)) {
    const texts = value.map((entry) => (isElement(entry) ? entry.text : entry)).filter((text): text is string => typeof text === 'string');
    return texts.length > 0 ? texts.join('\n\n') : undefined;
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && !isElement(value)) return yamlText(value);
  return value;
}

export function documentationOf(element: Element | undefined): string | undefined {
  const documentation = element?.documentation;
  const first = Array.isArray(documentation) ? documentation[0] : documentation;
  const text = isElement(first) ? first.text : first;
  return typeof text === 'string' && text.trim() ? text.trim() : undefined;
}

/** A property holds an id, or (in a long form) `{id}`. */
export function idOf(value: Value | undefined): string | null {
  if (typeof value === 'string') return value;
  return isElement(value) && typeof value.id === 'string' ? value.id : null;
}

/** A property holds its text, or an expression element. */
export function expressionOf(value: Value | undefined): { body: string; language: string | null } | undefined {
  if (typeof value === 'string') return value.trim() ? { body: value.trim(), language: null } : undefined;
  if (!isElement(value) || typeof value.body !== 'string' || !value.body.trim()) return undefined;
  return { body: value.body.trim(), language: typeof value.language === 'string' ? value.language : null };
}
