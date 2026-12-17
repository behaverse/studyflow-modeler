import { toLocalName } from '@core/naming';
import { MODDLE_BUILTIN_TYPES } from '@core/notation/moddlePackage';
import { BPMN_ANCESTORS, bpmnSelfAndAncestors, isBpmnSubtypeOf } from '@core/notation/bpmn';
import { citedIn, type Composed, type Part } from '@core/notation/composed';
import type {
  AttributeSpec,
  CategoryEntry,
  EnumEntry,
  SchemaEntry,
  Template,
  TypeEntry,
  TypeTag,
} from '@core/notation/types';

/** Super-class refs that never lead to a BPMN attach point: moddle built-ins, plus bare `BaseElement` (the metamodel root). */
export const NON_BPMN_SUPER_CLASSES: ReadonlySet<string> = new Set([...MODDLE_BUILTIN_TYPES, 'BaseElement']);

export function isSchemaSuperRef(ref: unknown): ref is string {
  if (typeof ref !== 'string' || ref.startsWith('bpmn:') || ref in BPMN_ANCESTORS) return false;
  return !NON_BPMN_SUPER_CLASSES.has(toLocalName(ref));
}

export class TypeCatalog {
  readonly schemas: SchemaEntry[] = [];

  readonly diagnostics: string[] = [];

  private typesByName = new Map<string, TypeEntry>();
  private enumsByName = new Map<string, EnumEntry>();
  private traitsByTarget = new Map<string, AttributeSpec[][]>();
  private traitCache = new Map<string, AttributeSpec[]>();
  private composedCache = new Map<string, Composed | undefined>();

  private resolveIn<T>(byName: Map<string, T>, ref: string, ownerPrefix?: string): T | undefined {
    if (ref.includes(':')) return byName.get(ref);
    if (ownerPrefix) {
      const owned = byName.get(`${ownerPrefix}:${ref}`);
      if (owned) return owned;
    }
    for (const schema of this.schemas) {
      const found = byName.get(`${schema.prefix}:${ref}`);
      if (found) return found;
    }
    return undefined;
  }

  getType(ref: string | undefined, ownerPrefix?: string): TypeEntry | undefined {
    return ref ? this.resolveIn(this.typesByName, ref, ownerPrefix) : undefined;
  }

  enumOf(ref: string | undefined, ownerPrefix?: string): EnumEntry | undefined {
    return ref ? this.resolveIn(this.enumsByName, ref, ownerPrefix) : undefined;
  }

  bpmnTypeOf(ref: string | undefined, ownerPrefix?: string): string | null {
    if (!ref) return null;
    if (ref.startsWith('bpmn:')) return ref;
    return this.getType(ref, ownerPrefix)?.bpmnType ?? null;
  }

  private traitAttributesOf(bpmnType: string | undefined): readonly AttributeSpec[] {
    if (!bpmnType || !bpmnType.startsWith('bpmn:')) return [];
    const cached = this.traitCache.get(bpmnType);
    if (cached) return cached;

    let merged: AttributeSpec[] = [];
    const chain = bpmnSelfAndAncestors(bpmnType).reverse();
    for (const ancestor of chain) {
      for (const traitAttrs of this.traitsByTarget.get(ancestor) ?? []) {
        merged = mergeAttributeSpecs(merged, traitAttrs);
      }
    }
    this.traitCache.set(bpmnType, merged);
    return merged;
  }

  instanceAttributesOf(typeName: string | undefined): readonly AttributeSpec[] {
    if (!typeName) return [];
    if (typeName.startsWith('bpmn:')) return this.traitAttributesOf(typeName);

    const entry = this.typesByName.get(typeName);
    if (!entry) return [];
    return mergeAttributeSpecs(this.traitAttributesOf(entry.bpmnType ?? undefined), entry.attributes);
  }

  attributeOf(typeName: string | undefined, attrName: string | undefined): AttributeSpec | undefined {
    if (!typeName || !attrName) return undefined;
    const local = toLocalName(attrName);
    return this.instanceAttributesOf(typeName).find(
      (spec) => spec.name === attrName || spec.ns.name === attrName
        || spec.name === local || spec.ns.localName === local,
    );
  }

  /** The attribute of the type its siblings spell; a type has one at most. */
  composedOf(typeName: string | undefined): Composed | undefined {
    if (!typeName) return undefined;
    if (!this.composedCache.has(typeName)) {
      const spec = this.instanceAttributesOf(typeName).find((candidate) => candidate.meta?.composedOf);
      const template = spec?.meta?.composedOf ?? '';
      const parts = [...new Set(citedIn(template))].map((name): Part => {
        const part = this.attributeOf(typeName, name);
        const values = part?.isEnum ? this.enumOf(part.type, part.ns.prefix)?.literals.map((literal) => String(literal.value)) : undefined;
        return { name, ...(values ? { values } : {}), ...(part?.default === undefined ? {} : { default: String(part.default) }) };
      });
      this.composedCache.set(typeName, spec ? { name: spec.ns.localName, template, parts } : undefined);
    }
    return this.composedCache.get(typeName);
  }

  /** What a new element is given; a part of a composed attribute is not, since the whole it would spell may be given. */
  defaultsOf(typeName: string | undefined): Record<string, unknown> {
    const parts = this.composedOf(typeName)?.parts.map(({ name }) => name) ?? [];
    return Object.fromEntries(Object.entries(this.typesByName.get(typeName ?? '')?.defaults ?? {}).filter(([name]) => !parts.includes(toLocalName(name))));
  }

  allTypes(): TypeEntry[] {
    return [...this.typesByName.values()];
  }

  allTemplates(): Template[] {
    return this.schemas.flatMap((schema) => schema.templates);
  }

  schemaFor(prefix: string | undefined): SchemaEntry | undefined {
    return this.schemas.find((schema) => schema.prefix === prefix);
  }

  hasTag(typeName: string | undefined, tag: TypeTag): boolean {
    if (!typeName) return false;
    return this.typesByName.get(typeName)?.tags.includes(tag) === true;
  }

  categories(): CategoryEntry[] {
    const merged = new Map<string, CategoryEntry>();
    for (const schema of this.schemas) {
      for (const category of schema.categories) {
        if (!merged.has(category.name)) merged.set(category.name, category);
      }
    }
    // Every schema that does not declare General gets a tab of its own name right after it: where its attributes file by default.
    const afterGeneral = (merged.get('General')?.order ?? 0) + 1;
    for (const schema of this.schemas) {
      if (this.defaultCategoryOf(schema.prefix) === 'General' || merged.has(schema.name)) continue;
      merged.set(schema.name, { name: schema.name, order: afterGeneral, description: schema.description, synthetic: false });
    }
    return [...merged.values()].sort((a, b) => a.order - b.order);
  }

  /** The tab an attribute of this schema files under when it names none. */
  defaultCategoryOf(prefix: string | undefined): string {
    const schema = this.schemaFor(prefix);
    return schema && !schema.categories.some((category) => category.name === 'General') ? schema.name : 'General';
  }

  /** The schema's own `connection.create` rule. `'defer'` means the source declares no allow-list, leaving BPMN's own rules to decide. */
  connectionRule(sourceRef: string | undefined, targetRef: string | undefined): boolean | 'defer' {
    const source = sourceRef && !sourceRef.startsWith('bpmn:') ? this.getType(sourceRef) : undefined;
    const allowed = source?.meta?.connectsTo;
    if (!Array.isArray(allowed) || allowed.length === 0) return 'defer';

    const target = targetRef && !targetRef.startsWith('bpmn:') ? this.getType(targetRef) : undefined;
    const targetBpmnType = targetRef?.startsWith('bpmn:') ? targetRef : target?.bpmnType ?? null;

    for (const ref of allowed) {
      if (typeof ref !== 'string') continue;
      if (ref === '*') return true;
      if (target && (target.name === ref || target.ns.localName === ref)) return true;
      if (ref.startsWith('bpmn:') && targetBpmnType && isBpmnSubtypeOf(targetBpmnType, ref)) return true;
    }
    return false;
  }

  register(schema: SchemaEntry, traits: Array<{ targets: string[]; attributes: AttributeSpec[] }>): void {
    this.schemas.push(schema);
    for (const type of schema.types) {
      this.typesByName.set(type.name, type);
    }
    for (const enumEntry of schema.enums) this.enumsByName.set(enumEntry.name, enumEntry);
    for (const trait of traits) {
      for (const target of trait.targets) {
        const list = this.traitsByTarget.get(target) ?? [];
        list.push(trait.attributes);
        this.traitsByTarget.set(target, list);
      }
    }
    this.traitCache.clear();
  }
}

/** Later specs replace earlier ones they redefine or shadow. */
export function mergeAttributeSpecs(base: readonly AttributeSpec[], incoming: readonly AttributeSpec[]): AttributeSpec[] {
  const merged = [...base];
  for (const spec of incoming) {
    const replaces = spec.redefinedName ?? spec.ns.localName;
    const index = merged.findIndex((existing) => existing.ns.localName === replaces);
    if (index >= 0) merged[index] = spec;
    else merged.push(spec);
  }
  return merged;
}
