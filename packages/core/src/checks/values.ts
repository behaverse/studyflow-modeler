import type { Issue } from '@core/checks';
import type { StudyModel } from '@core/model/index';
import { isYamlMappingProperty } from '@core/model/spelling';
import { isMapping } from '@core/model/types';
import { mappingError } from '@core/model/yaml/mistake';
import { toPrefix } from '@core/naming';
import { partsOf } from '@core/notation/composed';

const SCALARS: Record<string, { test: RegExp; is: string }> = {
  Integer: { test: /^[-+]?\d+$/, is: 'a whole number' },
  Real: { test: /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/, is: 'a number' },
  Boolean: { test: /^(true|false)$/, is: 'true or false' },
};

/** `runtime: godot` beside an `implementation` that names another build: the run would go by the second, and say nothing. */
export function checkComposed(model: StudyModel): Issue[] {
  return [...model.all()].flatMap((element): Issue[] => {
    const composed = model.holderOf(element)?.key === 'extensionElements' ? undefined
      : model.metamodel.catalog.composedOf(model.extensionType(element));
    const whole = composed && model.attribute(element, composed.name);
    if (!composed || !whole) return [];
    const said = partsOf(composed, whole);
    return composed.parts.flatMap(({ name }): Issue[] => {
      const held = model.attribute(element, name);
      return held === undefined || said[name] === String(held) ? [] : [{
        severity: 'error',
        elementId: element.id,
        message: `${JSON.stringify(element.id)} has ${name}: ${JSON.stringify(held)}, but its ${composed.name} is ${JSON.stringify(whole)}: keep one of them`,
      }];
    });
  });
}

/** A value a runner cannot read is a setting it quietly drops. `allowCustom` lets an enumeration take others, and a
 * `{placeholder}` is read at run time. */
export function checkValues(model: StudyModel): Issue[] {
  const { catalog } = model.metamodel;
  const issues: Issue[] = [];
  for (const element of model.all()) {
    const id = model.ownerOf(element);
    for (const [key, value] of Object.entries(element)) {
      const property = key === 'type' ? undefined : model.propertyAt(element, key);
      if (!property || property.isReference || value === undefined || value === null) continue;
      // The declaring type: an extension entry's own, the schema type for what its BPMN element lacks, else the BPMN element's.
      const host = model.host(element);
      const entry = model.holderOf(element)?.key === 'extensionElements';
      const type = entry || (host !== element.type && !model.metamodel.property(host, key)) ? element.type : host;
      const scalar = SCALARS[property.type];
      for (const held of scalar ? [value].flat() : []) {
        if (typeof held !== 'string' || held.includes('{') || scalar.test.test(held.trim())) continue;
        issues.push({ severity: 'error', elementId: id, message: `${JSON.stringify(id)} has ${property.ns.localName}: ${JSON.stringify(held)}, which is not ${scalar.is}` });
      }
      const choices = catalog.enumOf(property.type, toPrefix(type));
      const spec = catalog.instanceAttributesOf(type).find((candidate) => candidate.name === property.name || candidate.name === property.ns.name);
      if (!choices || spec?.meta?.allowCustom) continue;
      const allowed = choices.literals.map((literal) => literal.value);
      for (const held of [value].flat()) {
        if (typeof held !== 'string' || held.includes('{') || allowed.includes(held)) continue;
        issues.push({
          severity: 'error',
          elementId: id,
          message: `${JSON.stringify(id)} has ${property.ns.localName}: ${JSON.stringify(held)}, which ${choices.name} does not list (${allowed.join(', ')})`,
        });
      }
    }
  }
  return issues;
}

/** A run takes no value at all from a text that is no YAML mapping. */
export function checkMappings(model: StudyModel): Issue[] {
  const issues: Issue[] = [];
  for (const element of model.all()) {
    for (const [key, value] of Object.entries(element)) {
      const property = key === 'type' ? undefined : model.propertyAt(element, key);
      if (value === undefined || value === null || isMapping(value) || !property || !isYamlMappingProperty(property)) continue;
      // An AI may set a list or a number as data, which a save writes as YAML; JSON is YAML too.
      const mistake = mappingError(typeof value === 'string' ? value : JSON.stringify(value));
      if (!mistake) continue;
      const id = model.ownerOf(element);
      issues.push({ severity: 'error', elementId: id, message: `${JSON.stringify(id)} has a YAML mistake on line ${mistake.line} of its ${property.ns.localName}: ${mistake.reason}` });
    }
  }
  return issues;
}
