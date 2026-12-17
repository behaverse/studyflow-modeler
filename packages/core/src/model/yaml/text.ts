import * as yaml from 'js-yaml';
import {
  Document as YAMLDocument,
  isMap,
  isPair,
  isScalar,
  isSeq,
  visit,
  type Scalar,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

import { DI_NODE_TYPES, expandInlineFlow, keyedMapToList, longTypeName } from '@core/model/spelling';
import { modelKey, refId } from '@core/model/names';
import { BPMN, BPMNDI, PROV } from '@core/constants';
import type { Metamodel } from '@core/model/metamodel';
import { MODDLE_BUILTIN_TYPES } from '@core/notation/moddlePackage';
import { isElement, isMapping, type Element, type State, type Study, type Value } from '@core/model/types';
import { RESERVED_DOC_KEYS, Reader, TARGET_NAMESPACE, diTypeOf, diagramElement, type Warn, type YamlDoc } from '@core/model/yaml/read';
import { spelledElement, writeStudy } from '@core/model/yaml/write';

/** A box or a route alone is written as its text; a mapping's keys become BPMN's. */
function layoutDrawing(metamodel: Metamodel, line: unknown): Record<string, unknown> | undefined {
  if (typeof line === 'string') return { [line.includes(',') ? 'waypoint' : 'bounds']: line };
  if (!isMapping(line)) return undefined;
  const diType = 'waypoint' in line ? BPMNDI.BPMNEdge : BPMNDI.BPMNShape;
  return Object.fromEntries(Object.entries(line).map(([key, value]) => [modelKey(metamodel, diType, key), value]));
}

/** `source` may be parsed already (a schema template's elements). */
export function readStudy(source: string | YamlDoc, metamodel: Metamodel, warn: Warn = (message) => console.warn(`[studyflow read] ${message}`)): Study {
  const doc = (typeof source === 'string' ? yaml.load(source) : source) as YamlDoc;
  if (!isMapping(doc) || !('schemas' in doc || 'definitions' in doc)) throw new Error("Not a studyflow YAML document (missing 'schemas').");
  const definitions: Record<string, Value> = { ...(doc.definitions as Record<string, Value> ?? {}) };
  // A schema a loaded package declares is the package's; any other the definitions declare, so its elements are kept.
  for (const [prefix, uri] of Object.entries(isMapping(doc.schemas) ? doc.schemas : {})) {
    if (typeof uri === 'string' && metamodel.package(prefix)?.uri !== uri) definitions[`xmlns:${prefix}`] = uri;
  }
  definitions.targetNamespace ??= TARGET_NAMESPACE;
  const reader = new Reader(metamodel, warn, definitions);
  const id = doc.id ?? definitions.id;
  delete definitions.id;
  // The definitions' content besides their attributes (documentation, imports, extension elements) is read as an
  // element's would be.
  const holder: Element = { type: BPMN.Definitions };
  for (const p of metamodel.descriptor(BPMN.Definitions).properties) {
    const raw = definitions[p.ns.localName];
    if (raw === undefined || raw === null || p.isReference || MODDLE_BUILTIN_TYPES.has(p.type)) continue;
    reader.property(holder, p, raw);
    definitions[p.ns.localName] = holder[p.ns.localName]!;
  }
  const raws: unknown[] = [];
  for (const [key, body] of Object.entries(doc)) {
    if (RESERVED_DOC_KEYS.has(key)) continue;
    if (!isMapping(body)) {
      warn(`top-level key '${key}' is not an element and was ignored`);
      continue;
    }
    raws.push(...keyedMapToList({ [key]: body }));
  }
  if (Array.isArray(doc.elements)) raws.push(...doc.elements);
  else if (doc.elements) raws.push(...keyedMapToList(doc.elements));
  // A data store written inside its one reference follows the root that draws it (`model/stores.ts`).
  const roots = raws.flatMap((raw) => [reader.element(expandInlineFlow(raw) as Record<string, unknown>, BPMN.RootElement), ...reader.takeInline()]);
  if (typeof source === 'string') {
    for (const root of roots) {
      if (metamodel.isA(metamodel.hostOf(root.type), BPMN.RootElement)) continue;
      warn(`unrecognized element <${root.type}>${root.id ? ` '${root.id}'` : ''} at the top level, which holds only root elements such as a process or a collaboration`);
    }
  }
  if (isMapping(doc.layout)) {
    for (const [elementId, line] of Object.entries(doc.layout)) {
      const type = reader.typeOf(elementId);
      const drawing = layoutDrawing(metamodel, line);
      if (!type || !drawing) {
        warn(`layout draws '${elementId}', which no element is; left out`);
        continue;
      }
      // A drawing with no geometry yet holds the look a route or a box will take when it is drawn.
      const diType = 'bounds' in drawing ? BPMNDI.BPMNShape : 'waypoint' in drawing ? BPMNDI.BPMNEdge : diTypeOf(metamodel, metamodel.hostOf(type));
      reader.drawn(elementId, diType, drawing as Record<string, unknown>);
    }
  }
  const diagram = Array.isArray(doc.diagram) ? readDiagrams(doc.diagram, reader, metamodel, definitions) : undefined;
  reader.resolve();
  const study: Study = { ...(id === undefined ? {} : { id: String(id) }), definitions, roots, layout: reader.layout };
  if (diagram && diagram.length > 0) study.diagram = diagram;
  if (isMapping(doc.state)) study.state = doc.state as State;
  impliedFlowLists(study, metamodel);
  return study;
}

/** Each plane element of the first diagram that the layout can hold moves to it; the rest stay. */
function readDiagrams(raws: unknown[], reader: Reader, metamodel: Metamodel, namespaces: Record<string, unknown>): Value[] {
  const kept: Value[] = [];
  raws.forEach((raw, index) => {
    if (!isMapping(raw)) return;
    const diagram = diagramElement(raw, metamodel, namespaces);
    const plane = isElement(diagram.plane) ? diagram.plane : undefined;
    if (plane && index === 0) {
      const spelled = spelledElement(metamodel, diagram, BPMNDI.BPMNDiagram).plane as Record<string, unknown> | undefined;
      const elements = keyedMapToList(spelled?.planeElement);
      const targetOf = (pe: Record<string, unknown>): unknown => refId(pe.bpmnElement);
      const counts = new Map<string, number>();
      for (const pe of elements) {
        const target = isMapping(pe) ? targetOf(pe) : undefined;
        if (typeof target === 'string') counts.set(target, (counts.get(target) ?? 0) + 1);
      }
      const moved = new Set<unknown>();
      for (const pe of elements) {
        if (!isMapping(pe)) continue;
        const type = typeof pe.type === 'string' ? longTypeName(pe.type) : undefined;
        const target = targetOf(pe);
        if (!type || !DI_NODE_TYPES.has(type) || typeof target !== 'string' || counts.get(target) !== 1 || !reader.has(target)) continue;
        const { type: _type, id, bpmnElement: _ref, ...written } = pe;
        // The drawing under BPMN's keys, as the layout holds it.
        const drawing = Object.fromEntries(Object.entries(written).map(([key, value]) => [modelKey(metamodel, type, key), value]));
        if (Object.keys(drawing).some((key) => ['sourceElement', 'targetElement', 'choreographyActivityShape'].includes(key))) continue;
        reader.drawn(target, type, drawing);
        moved.add(id);
      }
      const rest = (Array.isArray(plane.planeElement) ? plane.planeElement : []).filter((pe) => !(isElement(pe) && moved.has(pe.id)));
      if (rest.length > 0) plane.planeElement = rest;
      else delete plane.planeElement;
    }
    kept.push(diagram);
  });
  return kept;
}

/** `incoming` and `outgoing` lists that say only what the sequence flows say: the file leaves them out. */
function impliedFlowLists(study: Study, metamodel: Metamodel): void {
  const visit = (container: Element): void => {
    const children = (container.flowElements as Value[] | undefined) ?? [];
    const flows = children.filter((child): child is Element => isElement(child) && metamodel.isA(metamodel.hostOf(child.type), BPMN.SequenceFlow));
    for (const child of children) {
      if (!isElement(child)) continue;
      for (const [key, end] of [['incoming', 'targetRef'], ['outgoing', 'sourceRef']] as const) {
        const listed = child[key];
        if (!Array.isArray(listed)) continue;
        const implied = flows.filter((flow) => flow[end] === child.id).map((flow) => flow.id);
        if (implied.length === listed.length && implied.every((id, i) => id === listed[i])) delete child[key];
      }
      visit(child);
    }
  };
  study.roots.forEach(visit);
}

/** Their elements, keyed by id, are separated by a blank line. */
const ELEMENT_LISTS = new Set(['elements', 'messageFlows', 'artifacts', 'properties', 'inputs', 'outputs', 'laneSets', 'lanes',
  'eventDefinitions', 'categoryValue', 'flowElements', 'participants', 'dataInputAssociations', 'dataOutputAssociations']);

/** The head of the file, which no blank line divides. */
const HEAD_KEYS = new Set(['id', 'schemas', 'definitions']);

const TEXT_OPTIONS = { lineWidth: 120, minContentWidth: 0, flowCollectionPadding: false } as const;

/** Nothing in `node` breaks across lines, however long. */
function unbounded(node: YAMLMap | YAMLSeq): void {
  const write = node.toString.bind(node) as YAMLMap['toString'];
  (node as { toString: YAMLMap['toString'] }).toString = (ctx, ...rest) => write(ctx && { ...ctx, options: { ...ctx.options, lineWidth: 0 } }, ...rest);
}

export function studyText(study: Study, metamodel: Metamodel, warn?: Warn): string {
  return documentText(writeStudy(study, metamodel, warn));
}

/** YAML 1.1 quotes what any YAML reader could take for another type (a date, `1:1`, `yes`). */
export function documentText(doc: YamlDoc): string {
  const document = new YAMLDocument(doc, { version: '1.1' });
  visit(document, {
    Pair(_, pair, path) {
      const map = path[path.length - 1];
      const holder = path[path.length - 2];
      if (!isMap(map) || !isScalar(pair.key)) return;
      const key = String(pair.key.value);
      const part = path.length === 2 ? pair : path[2];
      const drawing = isPair(part) && isScalar(part.key) && part.key.value === 'layout';
      if (path.length === 2 && drawing && isMap(pair.value)) unbounded(pair.value);
      // Prose too long for its line folds into a block, as a paragraph reads.
      const indent = 2 * (path.filter((node) => isMap(node) || isSeq(node)).length - 1);
      const text = isScalar(pair.value) ? pair.value.value : undefined;
      if (!map.flow && !drawing && typeof text === 'string' && !text.includes('\n') && indent + key.length + 2 + text.length > TEXT_OPTIONS.lineWidth) {
        (pair.value as Scalar).type = 'BLOCK_FOLDED';
      }
      if (map.items.indexOf(pair as never) === 0) return;
      const topLevel = path.length === 2 && !HEAD_KEYS.has(key);
      const listed = isPair(holder) && isScalar(holder.key) && ELEMENT_LISTS.has(String(holder.key.value)) && isMap(pair.value);
      if (topLevel || listed) pair.key.spaceBefore = true;
    },
    Scalar(key, scalar) {
      // A literal block unless a line is too wide. Its lines alone decide: the library counts indentation in, and
      // would fold the same text a level deeper.
      const text = scalar.value;
      if (key === 'key' || typeof text !== 'string' || !text.includes('\n')) return;
      if (text.split('\n').every((line) => line.length <= TEXT_OPTIONS.lineWidth)) scalar.type = 'BLOCK_LITERAL';
    },
    Map(_, map, path) {
      const holder = path[path.length - 1];
      const layout = path[path.length - 3];
      if (isPair(holder) && isPair(layout) && isScalar(layout.key) && layout.key.value === 'layout' && path.length === 5) map.flow = true;
    },
    Seq(_, seq, path) {
      const holder = path[path.length - 1];
      if (!isPair(holder) || !isScalar(holder.key) || holder.key.value !== PROV.Activity) return;
      unbounded(seq);
      for (const item of seq.items) if (isMap(item)) item.flow = true;
    },
  });
  return document.toString(TEXT_OPTIONS);
}
