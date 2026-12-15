/**
 * Each type's properties come in moddle's order (`Registry#getEffectiveDescriptor`), so a study's file writes them in its
 * BPMN XML's order.
 */

import type { Element } from '@core/model/types';
import { splitQName, toPrefix } from '@core/naming';
import { MODDLE_BUILTIN_TYPES } from '@core/notation/moddlePackage';
import type { TypeCatalog } from '@core/notation/query';

export type Ns = { name: string; prefix: string; localName: string };

export type PropertyDef = {
  name: string;
  ns: Ns;
  type: string;
  isMany?: boolean;
  isReference?: boolean;
  isAttr?: boolean;
  isBody?: boolean;
  isId?: boolean;
  isVirtual?: boolean;
  default?: unknown;
  redefines?: string;
  replaces?: string;
  meta?: Record<string, unknown>;
  /** From a super type, not declared by the type or taken from a trait. */
  inherited?: boolean;
  definedBy?: TypeDef;
  [key: string]: unknown;
};

export type TypeDef = {
  name: string;
  ns: Ns;
  superClass: string[];
  extends: string[];
  properties: PropertyDef[];
  propertiesByName: Record<string, PropertyDef>;
  /** The types that extend this one (`extends`), by name. */
  traits?: string[];
  meta: Record<string, unknown>;
  isAbstract?: boolean;
  pkg: PackageDef;
  [key: string]: unknown;
};

/** moddle's JSON form. */
export type PackageDef = {
  name?: string;
  prefix: string;
  uri: string;
  types?: Record<string, unknown>[];
  enumerations?: unknown[];
  associations?: unknown[];
  xml?: { tagAlias?: string };
  [key: string]: unknown;
};

/** From the whole type hierarchy, in order. */
export type Descriptor = {
  ns: Ns;
  name: string;
  /** Every type it is, its traits included. */
  allTypes: TypeDef[];
  allTypesByName: Record<string, TypeDef>;
  properties: PropertyDef[];
  /** By name and by local name. */
  propertiesByName: Record<string, PropertyDef>;
  pkg: PackageDef;
};

export function parseName(name: string, defaultPrefix?: string): Ns {
  const { prefix = defaultPrefix ?? '', localName } = splitQName(name);
  if (localName.includes(':')) throw new Error(`expected <prefix:localName> or <localName>, got ${name}`);
  return { name: `${prefix ? `${prefix}:` : ''}${localName}`, prefix, localName };
}

export class Metamodel {
  /** What schemas say beyond moddle: defaults, tags, palette, widgets, templates, connections. Empty for BPMN alone. */
  readonly catalog: TypeCatalog;
  private readonly packagesByKey = new Map<string, PackageDef>();
  private readonly packageList: PackageDef[] = [];
  private readonly typeMap = new Map<string, TypeDef>();
  private readonly descriptors = new Map<string, Descriptor>();

  constructor(packages: Iterable<PackageDef>, catalog: TypeCatalog) {
    this.catalog = catalog;
    for (const pkg of packages) this.register(pkg);
  }

  get packages(): readonly PackageDef[] {
    return this.packageList;
  }

  package(prefixOrUri: string): PackageDef | undefined {
    return this.packagesByKey.get(prefixOrUri);
  }

  types(): TypeDef[] {
    return [...this.typeMap.values()];
  }

  type(name: string): TypeDef | undefined {
    return this.typeMap.get(name);
  }

  has(name: string): boolean {
    return this.typeMap.has(name);
  }

  /** Throws for a type no package defines. */
  descriptor(name: string): Descriptor {
    const known = this.descriptors.get(name);
    if (known) return known;
    const ns = parseName(name);
    const builder = new DescriptorBuilder(ns);
    this.mapTypes(ns, (type, inherited) => builder.addTrait(type, inherited));
    const descriptor = builder.build();
    this.descriptors.set(name, descriptor);
    return descriptor;
  }

  /** Itself, a super type, or a trait that extends one. */
  isA(type: string, ancestor: string): boolean {
    return this.has(type) && ancestor in this.descriptor(type).allTypesByName;
  }

  /** `name` qualified or local. */
  property(type: string, name: string): PropertyDef | undefined {
    return this.has(type) ? this.descriptor(type).propertiesByName[name] : undefined;
  }

  /** `cognitive:Questionnaire` → `bpmn:Task`: its own `attachesTo`, else an inherited one. */
  attachOf(type: string, seen = new Set<string>()): string | undefined {
    const entry = this.type(type);
    if (!entry || seen.has(type)) return undefined;
    seen.add(type);
    if (typeof entry.meta.attachesTo === 'string') return entry.meta.attachesTo;
    for (const parent of entry.superClass) {
      const found = this.attachOf(parent.includes(':') ? parent : `${toPrefix(type)}:${parent}`, seen);
      if (found) return found;
    }
    return undefined;
  }

  /** For a schema's typed element, the BPMN type it attaches to. */
  hostOf(type: string): string {
    return type.startsWith('bpmn:') ? type : this.attachOf(type) ?? type;
  }

  /** Its BPMN host's first, then its schema type's. */
  propertyOf(type: string, key: string): PropertyDef | undefined {
    const host = this.hostOf(type);
    return this.property(host, key) ?? (host === type ? undefined : this.property(type, key));
  }

  /** A BPMN type's only content when that is one list (`extensionElements`'s `values`). */
  elementList(type: string): PropertyDef | undefined {
    if (!this.has(type)) return undefined;
    const descriptor = this.descriptor(type);
    if (descriptor.ns.prefix !== 'bpmn') return undefined;
    const content = descriptor.properties.filter((p) => !p.isAttr && !p.isReference && !p.isBody);
    return content.length === 1 && content[0].isMany ? content[0] : undefined;
  }

  /** The entry takes the keys only the schema declares. */
  split(element: Element): { bpmn: Element; entry: Element } | undefined {
    const host = this.hostOf(element.type);
    if (host === element.type) return undefined;
    const own = this.descriptor(host).propertiesByName;
    const typed = this.descriptor(element.type).propertiesByName;
    const bpmn: Element = { type: host };
    const entry: Element = { type: element.type };
    for (const [key, value] of Object.entries(element)) {
      if (key === 'type') continue;
      if (typed[key] && !own[key]) entry[key] = value;
      else bpmn[key] = value;
    }
    return { bpmn, entry };
  }

  private register(definition: PackageDef): void {
    const pkg = { ...definition };
    for (const key of ['prefix', 'uri'] as const) {
      if (this.packagesByKey.has(pkg[key])) throw new Error(`package with ${key} <${pkg[key]}> already defined`);
    }
    for (const type of pkg.types ?? []) this.registerType(type, pkg);
    this.packagesByKey.set(pkg.uri, pkg);
    this.packagesByKey.set(pkg.prefix, pkg);
    this.packageList.push(pkg);
  }

  private registerType(definition: Record<string, unknown>, pkg: PackageDef): void {
    const ns = parseName(String(definition.name), pkg.prefix);
    const properties = ((definition.properties as Record<string, unknown>[] | undefined) ?? []).map((raw): PropertyDef => {
      const propertyNs = parseName(String(raw.name), ns.prefix);
      const type = String(raw.type);
      return { ...raw, type: MODDLE_BUILTIN_TYPES.has(type) ? type : parseName(type, propertyNs.prefix).name, ns: propertyNs, name: propertyNs.name } as PropertyDef;
    });
    const type: TypeDef = {
      ...definition,
      superClass: [...((definition.superClass as string[] | undefined) ?? [])],
      extends: [...((definition.extends as string[] | undefined) ?? [])],
      properties,
      propertiesByName: Object.fromEntries(properties.map((p) => [p.name, p])),
      meta: { ...((definition.meta as Record<string, unknown> | undefined) ?? {}) },
      ns,
      name: ns.name,
      pkg,
    };
    for (const extended of type.extends) {
      const target = this.typeMap.get(parseName(extended, ns.prefix).name);
      if (!target) throw new Error(`<${type.name}> extends <${extended}>, which no package defines`);
      (target.traits ??= []).push(type.name);
    }
    this.typeMap.set(type.name, type);
  }

  /** As moddle walks it: super types, the type, then its traits. */
  private mapTypes(ns: Ns, iterator: (type: TypeDef, inherited: boolean) => void, trait = false): void {
    // A built-in a type extends (a `String` subtype) is a type it is too, one that holds nothing.
    const type = MODDLE_BUILTIN_TYPES.has(ns.name) ? builtin(ns.name) : this.typeMap.get(ns.name);
    if (!type) throw new Error(`unknown type <${ns.name}>`);
    const traverse = (name: string, asTrait: boolean): void => {
      this.mapTypes(parseName(name, MODDLE_BUILTIN_TYPES.has(name) ? '' : ns.prefix), iterator, asTrait);
    };
    for (const name of type.superClass) traverse(name, trait);
    iterator(type, !trait);
    for (const name of type.traits ?? []) traverse(name, true);
  }
}

const BUILTIN_PACKAGE: PackageDef = { prefix: '', uri: '' };

function builtin(name: string): TypeDef {
  return { name, ns: parseName(name), superClass: [], extends: [], properties: [], propertiesByName: {}, meta: {}, pkg: BUILTIN_PACKAGE };
}

/** One type's descriptor, assembled as moddle's `DescriptorBuilder` does. */
class DescriptorBuilder {
  private readonly ns: Ns;
  private readonly allTypes: TypeDef[] = [];
  private readonly allTypesByName: Record<string, TypeDef> = Object.create(null);
  private readonly properties: PropertyDef[] = [];
  private readonly propertiesByName: Record<string, PropertyDef> = Object.create(null);
  private bodyProperty?: PropertyDef;
  private idProperty?: PropertyDef;

  constructor(ns: Ns) {
    this.ns = ns;
  }

  build(): Descriptor {
    return {
      ns: this.ns,
      name: this.ns.name,
      allTypes: this.allTypes,
      allTypesByName: this.allTypesByName,
      properties: this.properties,
      propertiesByName: this.propertiesByName,
      pkg: this.allTypes[this.allTypes.length - 1]?.pkg,
    };
  }

  addTrait(type: TypeDef, inherited: boolean): void {
    if (inherited && type.extends.length > 0) throw new Error(`cannot create <${type.name}> extending <${type.extends}>`);
    if (type.name in this.allTypesByName) return;
    for (const declared of type.properties) {
      const p: PropertyDef = { ...declared, name: declared.ns.localName, inherited };
      Object.defineProperty(p, 'definedBy', { value: type });
      const { replaces, redefines } = p;
      if (replaces || redefines) {
        this.redefineProperty(p, (replaces ?? redefines)!, !!replaces);
      } else {
        if (p.isBody) this.setBodyProperty(p, true);
        if (p.isId) this.setIdProperty(p, true);
        this.addProperty(p, undefined, true);
      }
    }
    this.allTypes.push(type);
    this.allTypesByName[type.name] = type;
  }

  private addProperty(p: PropertyDef, index: number | undefined, validate: boolean): void {
    this.addNamedProperty(p, validate);
    if (index === undefined) this.properties.push(p);
    else this.properties.splice(index, 0, p);
  }

  private addNamedProperty(p: PropertyDef, validate: boolean): void {
    if (validate) {
      const defined = this.propertiesByName[p.name];
      if (defined) throw new Error(`property <${p.name}> already defined; override of <${defined.definedBy?.ns.name}#${defined.ns.name}> by <${p.definedBy?.ns.name}#${p.ns.name}> not allowed without redefines`);
    }
    this.propertiesByName[p.ns.name] = p;
    this.propertiesByName[p.ns.localName] = p;
  }

  private redefineProperty(p: PropertyDef, target: string, replace: boolean): void {
    const [typeName, attribute] = target.split('#');
    const name = parseName(typeName, p.ns.prefix);
    const attrName = parseName(attribute, name.prefix).name;
    const redefined = this.propertiesByName[attrName];
    if (!redefined) throw new Error(`refined property <${attrName}> not found`);
    this.replaceProperty(redefined, p, replace);
    delete p.redefines;
  }

  private replaceProperty(old: PropertyDef, next: PropertyDef, replace: boolean): void {
    if (old.isId) {
      if (!next.isId) throw new Error(`property <${next.ns.name}> must be id property to refine <${old.ns.name}>`);
      this.setIdProperty(next, false);
    }
    if (old.isBody) {
      if (!next.isBody) throw new Error(`property <${next.ns.name}> must be body property to refine <${old.ns.name}>`);
      this.setBodyProperty(next, false);
    }
    const index = this.properties.indexOf(old);
    if (index === -1) throw new Error(`property <${old.ns.name}> not found in property list`);
    this.properties.splice(index, 1);
    this.addProperty(next, replace ? undefined : index, old.name !== next.name);
    this.propertiesByName[old.ns.name] = next;
    this.propertiesByName[old.ns.localName] = next;
  }

  private setBodyProperty(p: PropertyDef, validate: boolean): void {
    if (validate && this.bodyProperty) throw new Error(`body property defined multiple times (<${this.bodyProperty.ns.name}>, <${p.ns.name}>)`);
    this.bodyProperty = p;
  }

  private setIdProperty(p: PropertyDef, validate: boolean): void {
    if (validate && this.idProperty) throw new Error(`id property defined multiple times (<${this.idProperty.ns.name}>, <${p.ns.name}>)`);
    this.idProperty = p;
  }
}
