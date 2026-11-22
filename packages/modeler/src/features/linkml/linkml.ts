/**
 * A LinkML schema for the diagram's data elements: each becomes a class whose `class_uri` is its studyflow type and
 * whose attributes are the type's declared properties, ranged by their schema types. Nothing reads it back.
 */
import type { ExportFormat } from '@modeler/app/diagram/formats';
import * as yaml from 'js-yaml';
import { toLocalName } from '@core/naming';
import type { AttributeSpec } from '@core/notation';
import type { ExportedElement, ExportModel } from '@modeler/app/export/model';

const EXPORT_NS = 'https://behaverse.org/schemas/studyflow/';

function toIdentifier(s: string): string {
  return s.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'Element';
}

const BUILTIN_RANGES: Record<string, string> = {
  String: 'string',
  Boolean: 'boolean',
  Integer: 'integer',
  Real: 'float',
  Float: 'float',
  Double: 'double',
};

/** The LinkML range of `spec`: its scalar type, or `dataType`, the data element type it ranges over (`ExportedElement.dataTypes`). */
function rangeOf(spec: AttributeSpec, dataType: string | undefined): string {
  if (spec.isEnum) return 'string';
  const builtin = BUILTIN_RANGES[spec.type];
  if (builtin) return builtin;

  if (dataType) return dataType;

  if (/^(uri|url)$/i.test(spec.ns.localName)) return 'uri';
  return 'string';
}

export function exportToLinkML(model: ExportModel): string {
  const diagramName = model.diagramName;
  const id = `${EXPORT_NS}exports/${toIdentifier(diagramName)}.linkml`;

  const classes: Record<string, unknown> = {};
  for (const element of model.dataElements) {
    const className = toIdentifier(element.name);
    const key = classes[className] ? `${className}_${toIdentifier(element.id)}` : className;
    classes[key] = buildClass(element);
  }

  const doc: Record<string, unknown> = {
    id,
    name: toIdentifier(diagramName).toLowerCase(),
    title: `${diagramName}`,
    description: `Auto-generated LinkML schema for the data elements of the Studyflow diagram "${diagramName}". Each class carries a class_uri pointing back to its Studyflow type.`,
    license: 'MIT',
    prefixes: {
      linkml: 'https://w3id.org/linkml/',
      studyflow: EXPORT_NS,
      csvw: 'http://www.w3.org/ns/csvw#',
    },
    default_prefix: 'studyflow',
    imports: ['linkml:types'],
  };

  doc.classes = Object.keys(classes).length > 0 ? classes : {
    EmptyDataPlane: {
      description: 'No data-plane elements were found in this diagram. Add a Schema, Dataset, Table, or another data element to populate the export.',
    },
  };

  return yaml.dump(doc, { lineWidth: 100, sortKeys: false, noRefs: true });
}

function buildClass(element: ExportedElement): Record<string, unknown> {
  const cls: Record<string, unknown> = {
    description: element.documentation ?? `${toLocalName(element.type)} from the Studyflow diagram.`,
    class_uri: element.type,
  };

  const annotations: Record<string, unknown> = {
    studyflow_id: element.id,
    studyflow_type: element.type,
  };
  if (element.attributes.format) annotations.format = element.attributes.format;
  cls.annotations = annotations;

  const attributes: Record<string, unknown> = {};
  for (const spec of element.specs) {
    const name = spec.ns.localName;
    const attribute: Record<string, unknown> = { range: rangeOf(spec, element.dataTypes[name]) };
    if (spec.isMany) attribute.multivalued = true;
    const description = spec.description?.trim();
    if (description) attribute.description = description;
    attributes[name] = attribute;
  }

  if (Object.keys(attributes).length > 0) cls.attributes = attributes;
  return cls;
}

export const format: ExportFormat = {
  id: 'linkml', group: 'Interchange', label: 'LinkML schema', extension: '.linkml.yaml', mimeType: 'text/yaml;charset=utf-8',
  encode: ({ exportModel }) => exportToLinkML(exportModel()),
};

export const LINKML_FORMATS: ExportFormat[] = [format];
