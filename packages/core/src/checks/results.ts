import type { Issue } from '@core/checks';
import { containers, graphOf } from '@core/checks/graph';
import { cited } from '@core/expression/feel';
import { elementsIn, expressionOf, type StudyModel } from '@core/model/index';
import { toPrefix } from '@core/naming';

/** `result.<field>`, any filters or indices, then an inner field: `result.blocks[…].trials`. */
const PATH = /\bresult\.([A-Za-z_]\w*)(?:\[[^\]]*\])*(?:\.([A-Za-z_]\w*))?/g;

const qualified = (name: string, by: string): string => (name.includes(':') ? name : `${toPrefix(by)}:${name}`);

/** A `result` field the step type's `meta.returns` does not declare would only read as null at run time. */
export function checkResults(model: StudyModel): Issue[] {
  const issues: Issue[] = [];
  const holds = (type: string): string => model.metamodel.descriptor(type).properties.map((p) => p.ns.localName).join(', ');
  for (const container of containers(model)) {
    for (const { node } of graphOf(model, container).nodes.values()) {
      const type = model.extensionType(node);
      const declared = type ? model.metamodel.type(type)?.meta.returns : undefined;
      if (!type || typeof declared !== 'string' || typeof node.id !== 'string') continue;
      const result = qualified(declared, type);
      if (!model.metamodel.has(result)) continue;
      for (const edge of elementsIn(node.dataOutputAssociations)) {
        const body = expressionOf(edge.transformation)?.body;
        if (!body) continue;
        const code = cited(body).replace(/"(?:[^"\\]|\\.)*"/g, '""');
        for (const [, field, inner] of code.matchAll(PATH)) {
          const property = model.metamodel.property(result, field);
          if (!property) {
            issues.push({ severity: 'error', elementId: node.id, message: `${JSON.stringify(node.id)} reads result.${field}, which a ${result} does not hold (it holds ${holds(result)})` });
            continue;
          }
          const item = qualified(property.type, result);
          if (inner && model.metamodel.has(item) && !model.metamodel.property(item, inner)) {
            issues.push({ severity: 'error', elementId: node.id, message: `${JSON.stringify(node.id)} reads ${inner} of result.${field}, whose ${item} does not hold it (it holds ${holds(item)})` });
          }
        }
      }
    }
  }
  return issues;
}
