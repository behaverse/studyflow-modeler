import * as yaml from 'js-yaml';

import { parseSchemaBody } from '@core/document/schema-body';
import type { Issue } from '@core/checks';
import { containers, quoted } from '@core/checks/graph';
import { STUDYFLOW } from '@core/constants';
import { elementsIn, idOf, yamlText, type Element, type StudyModel } from '@core/model/index';

/** `additionalArguments` keys that name columns: pandas's, and pingouin's for a test's variables in a long table. */
const COLUMN_ARGUMENTS = ['index', 'columns', 'values', 'subset', 'by', 'key', 'column', 'on', 'usecols', 'dv', 'within', 'between', 'subject'];

/** A backticked column in pandas's `expr`, with the `=` that assigns it; quoted strings match only so a backtick in one starts no name. */
const BACKTICKED = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`([^`]+)`(\s*=(?!=))?/g;

/** Levenshtein distance. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

function closest(name: string, columns: string[]): string | undefined {
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const column of columns) {
    const d = distance(name, column);
    if (d < bestDistance) [best, bestDistance] = [column, d];
  }
  return best !== undefined && bestDistance <= Math.max(name.length, best.length) / 2 ? best : undefined;
}

function schemaOf(model: StudyModel, source: Element): { name: string; columns: string[] } | undefined {
  const schema = model.get(idOf(model.attribute(source, 'schema')) ?? undefined);
  if (!schema || model.extensionType(schema) !== STUDYFLOW.Schema) return undefined;
  const columns = parseSchemaBody(yamlText(model.attribute(schema, 'body')) ?? '').columns.map((column) => column.name);
  return columns.length > 0 ? { name: String(schema.name || schema.id), columns } : undefined;
}

/** An assigned name is a column the step derives; an unquoted name may be Python's and `@name` is a local, so none is read. */
function expressionColumns(expr: unknown): string[] {
  if (typeof expr !== 'string') return [];
  const matches = [...expr.matchAll(BACKTICKED)].filter((match) => match[1] !== undefined);
  const assigned = new Set(matches.filter((match) => match[2] !== undefined).map((match) => match[1]));
  return [...new Set(matches.map((match) => match[1]))].filter((name) => !assigned.has(name));
}

function columnArguments(step: Element): string[] {
  const text = yamlText(step.additionalArguments);
  let args: any;
  try {
    args = text === undefined ? undefined : yaml.load(text);
  } catch {
    return [];
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return [];
  return [
    ...COLUMN_ARGUMENTS.flatMap((key) => [args[key]].flat()).filter((name): name is string => typeof name === 'string'),
    ...expressionColumns(args.expr),
  ];
}

/** A step names only columns its data's schema defines; a `{placeholder}` is filled at run time, so it goes unchecked. */
export function checkDataContract(model: StudyModel): Issue[] {
  const all = containers(model).flatMap((container) => elementsIn(container.flowElements));
  const issues: Issue[] = [];
  for (const step of all) {
    const associations = elementsIn(step.dataInputAssociations);
    const sources = new Set(associations.flatMap((association) => (Array.isArray(association.sourceRef) ? association.sourceRef : []))
      .map((ref) => model.get(idOf(ref) ?? undefined)).filter((source): source is Element => !!source));
    const schemas = [...sources].map((source) => schemaOf(model, source)).filter((schema) => schema !== undefined);
    const names = schemas.length > 0 ? columnArguments(step) : [];
    for (const schema of schemas) {
      for (const name of names) {
        if (schema.columns.includes(name) || name.includes('{')) continue;
        const near = closest(name, schema.columns);
        issues.push({
          severity: 'error',
          elementId: step.id,
          message: `${quoted(step)} reads column "${name}", which schema "${schema.name}" does not define${near ? ` (closest: "${near}")` : ''}`,
        });
      }
    }
  }
  return issues;
}
