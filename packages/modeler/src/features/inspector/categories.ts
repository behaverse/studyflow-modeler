import { getAttributeSpec } from '@core/element';
import { isExtensionPrefix, readAttribute, type Element, type StudyModel } from '@core/model/index';
import { UNDECLARED_CATEGORY_ORDER, type AttributeSpec, type TypeCatalog } from '@core/notation';
import { toLocalName } from '@core/naming';
import { supportsLoopCharacteristics } from '@modeler/features/inspector/loopCharacteristics';
import { isScopeContainer } from '@modeler/features/inspector/stateProperties';

export function isAttributeVisible(model: StudyModel, attrDef: AttributeSpec | undefined, element: Element | undefined): boolean {
  if (!attrDef || !element) return true;
  if (attrDef.meta?.hidden) return false;
  if (!attrDef.meta?.condition) return true;

  const conditions = attrDef.meta.condition;
  const matches = (actual: unknown, expected: unknown): boolean => {
    if (expected === '$set') return actual != null && actual !== '';
    if (Array.isArray(expected)) return expected.includes(actual);
    if (expected && typeof expected === 'object' && '$not' in expected) return !matches(actual, (expected as { $not: unknown }).$not);
    return actual === expected;
  };
  return Object.entries(conditions).every(([key, expected]) => matches(readAttribute(model, element, key), expected));
}

/** The tabs an attribute files under: the ones it names, else its schema's default (`TypeCatalog.defaultCategoryOf`). */
export function categoriesOf(catalog: TypeCatalog, attrDef: AttributeSpec): string[] {
  return attrDef.meta?.categories ?? [catalog.defaultCategoryOf(attrDef.ns?.prefix)];
}

function declaredCategories(catalog: TypeCatalog): Map<string, { order: number; synthetic: boolean }> {
  return new Map(catalog.categories().map((category) => [
    category.name,
    { order: category.order, synthetic: category.synthetic },
  ]));
}

function isIdentity(attrDef: AttributeSpec): boolean {
  const name = attrDef?.ns?.name ?? attrDef?.name;
  const localName = attrDef?.ns?.localName ?? toLocalName(name);
  return (
    attrDef?.isId
    || name === 'bpmn:id'
    || name === 'bpmn:name'
    || localName === 'id'
    || localName === 'name'
  );
}

export function getAttributesByCategory(model: StudyModel, element: Element): Record<string, AttributeSpec[]> {
  const byCategory: Record<string, AttributeSpec[]> = {};
  const host = model.host(element);
  const extensionType = model.extensionType(element);
  const { catalog } = model.metamodel;
  const extAttrDefs = extensionType ? catalog.instanceAttributesOf(extensionType) : [];
  const seen = new Set<string>();

  const overridden = new Set(
    extAttrDefs
      .map((attrDef) => attrDef.redefinedName ?? attrDef.ns?.localName ?? attrDef.name)
      .filter((name): name is string => Boolean(name))
  );

  const identity = [
    getAttributeSpec(catalog, host, 'bpmn:id'),
    getAttributeSpec(catalog, host, 'bpmn:name'),
  ].filter((d): d is AttributeSpec => Boolean(d));

  const collect = (attrDefs: readonly AttributeSpec[], predicate: (attrDef: AttributeSpec) => boolean) => {
    attrDefs.forEach((attrDef) => {
      if (!predicate(attrDef)) return;
      if (!isAttributeVisible(model, attrDef, element)) return;

      const key = attrDef.ns?.name ?? attrDef.name;
      if (seen.has(key)) return;
      seen.add(key);

      categoriesOf(catalog, attrDef).forEach((category: string) => {
        (byCategory[category] ??= []).push(attrDef);
      });
    });
  };

  collect(identity, () => true);

  // Schema-declared attributes render; plain BPMN natives don't.
  const isDeclared = (attrDef: AttributeSpec) => isExtensionPrefix(attrDef.ns?.prefix) || !!attrDef.redefines;

  collect(catalog.instanceAttributesOf(host), (attrDef: AttributeSpec) =>
    !overridden.has(attrDef.ns?.localName ?? attrDef.name)
    && !isIdentity(attrDef)
    && isDeclared(attrDef)
  );

  collect(extAttrDefs, isDeclared);

  if (supportsLoopCharacteristics(model, element) || isScopeContainer(model, element)) {
    byCategory['Execution'] ??= [];
  }

  // Identity sorts as order 0: after a negative order, before every other.
  const orderOf = (attrDef: AttributeSpec) => (identity.includes(attrDef) ? 0 : attrDef.meta?.order ?? Infinity);
  for (const attrDefs of Object.values(byCategory)) {
    attrDefs.sort((a, b) => orderOf(a) - orderOf(b));
  }

  const declared = declaredCategories(catalog);

  return Object.fromEntries(
    Object.entries(byCategory)
      .filter(([name, attrDefs]) => attrDefs.length > 0 || declared.get(name)?.synthetic === true)
      .sort(([a], [b]) =>
        (declared.get(a)?.order ?? UNDECLARED_CATEGORY_ORDER)
        - (declared.get(b)?.order ?? UNDECLARED_CATEGORY_ORDER))
  );
}

/** The inline inspector's fields (`InlineInspector.tsx`): the id, then the ones the type's schema marks `showInline`,
 * in the inspector's order, each once. The name is not among them: it is edited on the canvas. */
export function inlineFields(model: StudyModel, element: Element): AttributeSpec[] {
  const all = Object.values(getAttributesByCategory(model, element)).flat();
  const keyOf = (attrDef: AttributeSpec): string => attrDef.ns?.name ?? attrDef.name;
  const id = all.filter((attrDef) => keyOf(attrDef) === 'bpmn:id').slice(0, 1);
  const marked = all.filter((attrDef, index) => attrDef.meta?.showInline
    && all.findIndex((other) => keyOf(other) === keyOf(attrDef)) === index);
  return [...id, ...marked];
}
