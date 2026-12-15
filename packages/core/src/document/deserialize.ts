/* Builds moddle's tree from `writtenStudy`: the inverse of `serialize.ts`. */
import { BPMN, BPMNDI } from '@core/constants';
import { isModdleElement, type Moddle } from '@core/document/moddle';
import { literalText, PROPERTY_VALUE } from '@core/engine/graph';
import type { Metamodel } from '@core/model/metamodel';
import { DI_NODE_TYPES, expandDiNode, expandInline, isExpressionType, isYamlValueProperty, qualifiesAsInlineValue } from '@core/model/spelling';
import { isMapping, type Element, type Study } from '@core/model/types';
import { diagramElement } from '@core/model/yaml/read';
import { inferredRoot } from '@core/model/root';
import { toPrefix } from '@core/naming';
import { MODDLE_BUILTIN_TYPES } from '@core/notation/moddlePackage';

type Mapping = Record<string, any>;

/** The schema's entry goes first among its extension elements. */
function unfolded(metamodel: Metamodel, element: Element): Element | undefined {
  const split = metamodel.split(element);
  if (!split) return undefined;
  const { bpmn, entry } = split;
  const list = bpmn.extensionElements;
  bpmn.extensionElements = Array.isArray(list) ? [entry, ...list]
    : isMapping(list) && Array.isArray(list.values) ? { ...list, values: [entry, ...list.values] }
    : [entry];
  return bpmn;
}

class ModdleBuilder {
  private readonly pending: { element: any; property: string; ids: string[]; isMany: boolean }[] = [];
  private readonly byId = new Map<string, any>();
  private readonly moddle: Moddle;
  private readonly metamodel: Metamodel;
  /** The definitions' declarations, including the namespaces of foreign elements. */
  private readonly namespaces: Record<string, unknown>;

  constructor(moddle: Moddle, metamodel: Metamodel, namespaces: Record<string, unknown>) {
    this.moddle = moddle;
    this.metamodel = metamodel;
    this.namespaces = namespaces;
  }

  build(node: Mapping, declared: string | undefined): any {
    // Only where a BPMN element is expected: an extension entry is the schema's entry itself.
    const bpmn = typeof node.type === 'string' && declared?.startsWith('bpmn:') ? unfolded(this.metamodel, node as Element) : undefined;
    if (bpmn) return this.build(bpmn, declared);
    const { type = declared, ...props } = node;
    if (!this.moddle.getPackage(toPrefix(type))) return this.foreign(type, props);
    if (DI_NODE_TYPES.has(type)) expandDiNode(props);
    const el = this.moddle.create(type, {});
    const descriptor = this.moddle.getElementDescriptor(el);
    for (const [name, raw] of Object.entries(props)) {
      if (raw === undefined || raw === null) continue;
      const p = descriptor.propertiesByName?.[name];
      if (!p) el.$attrs[name] = raw;
      else if (p.isReference) {
        const ids = (p.isMany && Array.isArray(raw) ? raw : [raw]).map(String);
        this.pending.push({ element: el, property: p.name, ids, isMany: !!p.isMany });
      } else if (p.isMany) {
        // A list it cannot read (a route that is not one) is none.
        this.set(el, p.name, (Array.isArray(raw) ? raw : []).map((item) => this.value(item, p.type)));
      } else if (isYamlValueProperty(p) && isMapping(raw) && qualifiesAsInlineValue(raw)) {
        el.set(p.name, expandInline(raw));
      } else if (p.ns.name === PROPERTY_VALUE) {
        el.set(p.name, literalText(raw));
      } else {
        this.set(el, p.name, this.value(raw, p.type));
      }
    }
    if (typeof el.id === 'string' && el.id) this.byId.set(el.id, el);
    return el;
  }

  /** In the namespace the definitions declare for its prefix; each of a list's texts becomes a child element. */
  private foreign(type: string, props: Mapping): any {
    const prefix = toPrefix(type);
    const uri = this.namespaces[`xmlns:${prefix}`];
    if (typeof uri !== 'string') throw new Error(`unknown type <${type}>`);
    const el = this.moddle.createAny(type, uri, Object.fromEntries(Object.entries(props).filter(([, value]) => !Array.isArray(value))));
    el.$children = Object.entries(props).flatMap(([key, value]) => (Array.isArray(value)
      ? value.map((text) => this.moddle.createAny(`${prefix}:${key}`, uri, { $body: String(text) })) : []));
    return el;
  }

  private value(raw: unknown, declared: string): unknown {
    const elementType = !MODDLE_BUILTIN_TYPES.has(declared);
    if (Array.isArray(raw)) {
      const list = elementType ? this.metamodel.elementList(declared) : undefined;
      return list ? this.build({ type: declared, [list.ns.localName]: raw }, declared) : raw;
    }
    if (isMapping(raw)) return 'type' in raw || elementType ? this.build(raw, declared) : raw;
    if (typeof raw === 'string' && isExpressionType(declared)) return this.build({ type: BPMN.FormalExpression, body: raw }, declared);
    if (typeof raw === 'string' && declared === BPMN.Documentation) return this.build({ type: BPMN.Documentation, text: raw }, declared);
    return raw;
  }

  private set(el: any, name: string, value: unknown): void {
    for (const item of Array.isArray(value) ? value : [value]) if (isModdleElement(item)) item.$parent = el;
    el.set(name, value);
  }

  /** The layout goes on the first diagram's plane, less any drawing without geometry, which diagram interchange lacks. */
  diagrams(study: Study): any[] {
    // The element each drawing draws, found before the diagrams' own ids are.
    const drawn = Object.entries(study.layout).flatMap(([id, drawing]) => {
      const type = 'bounds' in drawing ? BPMNDI.BPMNShape : 'waypoint' in drawing ? BPMNDI.BPMNEdge : undefined;
      const element = this.byId.get(id);
      return type && element ? [{ id, type, drawing, element }] : [];
    });
    const diagrams = (study.diagram ?? []).map((node) => this.build(diagramElement(node as Mapping, this.metamodel, this.namespaces), BPMNDI.BPMNDiagram));
    if (drawn.length === 0) return diagrams;
    let diagram = diagrams[0];
    if (!diagram) {
      diagram = this.moddle.create(BPMNDI.BPMNDiagram, { id: 'BPMNDiagram_1' });
      diagrams.push(diagram);
    }
    if (!diagram.plane) this.set(diagram, 'plane', this.moddle.create(BPMNDI.BPMNPlane, { id: 'BPMNPlane_1' }));
    const planeElements = diagram.plane.get('planeElement');
    for (const { id, type, drawing, element } of drawn) {
      const shape = this.build({ type, id: `${id}_di`, ...drawing }, undefined);
      shape.set('bpmnElement', element);
      shape.$parent = diagram.plane;
      planeElements.push(shape);
    }
    return diagrams;
  }

  /** One naming no element (only a diagram can) is left out. */
  resolveReferences(): void {
    for (const { element, property, ids, isMany } of this.pending) {
      const targets = ids.flatMap((id) => (this.byId.has(id) ? [this.byId.get(id)] : []));
      if (isMany) element.set(property, targets);
      else if (targets.length > 0) element.set(property, targets[0]);
    }
  }

  /** A study leaves `incoming` and `outgoing` out; BPMN XML writes them. */
  linkSequenceFlows(): void {
    for (const el of this.byId.values()) {
      if (!el.$instanceOf?.(BPMN.SequenceFlow) || !el.sourceRef || !el.targetRef) continue;
      const outgoing = el.sourceRef.get?.('outgoing');
      if (Array.isArray(outgoing) && !outgoing.includes(el)) outgoing.push(el);
      const incoming = el.targetRef.get?.('incoming');
      if (Array.isArray(incoming) && !incoming.includes(el)) incoming.push(el);
    }
  }
}

/** `study` as `writtenStudy` gives it. */
export function studyToDefinitions(study: Study, metamodel: Metamodel, moddle: Moddle): any {
  const builder = new ModdleBuilder(moddle, metamodel, study.definitions);
  const id = study.id === undefined ? {} : { id: study.id };
  const definitions = builder.build({ type: BPMN.Definitions, ...study.definitions, ...id, rootElements: study.roots }, BPMN.Definitions);
  const diagrams = builder.diagrams(study);
  for (const diagram of diagrams) diagram.$parent = definitions;
  if (diagrams.length > 0) definitions.set('diagrams', diagrams);
  builder.resolveReferences();
  builder.linkSequenceFlows();
  // A plane that names no root draws the one the reader infers.
  const plane = definitions.diagrams?.[0]?.plane;
  const root = inferredRoot(study, metamodel);
  if (plane && !plane.bpmnElement && root) plane.set('bpmnElement', definitions.rootElements[study.roots.indexOf(root)]);
  return definitions;
}
