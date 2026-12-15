import { BPMN } from '@core/constants';
import { elementsIn, idOf, type Element, type StudyModel, type Value } from '@core/model/index';

/** Each list in document order. */
export type GraphNode = {
  node: Element;
  incoming: Element[];
  outgoing: Element[];
  boundaries: Element[];
};

/** Processes, choreographies and their sub-processes, outermost first. */
export function containers(model: StudyModel): Element[] {
  const found: Element[] = [];
  const visit = (container: Element): void => {
    found.push(container);
    for (const element of elementsIn(container.flowElements)) if (model.isA(element, BPMN.FlowElementsContainer)) visit(element);
  };
  for (const root of model.study.roots) if (model.isA(root, BPMN.FlowElementsContainer)) visit(root);
  return found;
}

/** A node's flows keep the file's order, as the runners do. */
export function graphOf(model: StudyModel, container: Element): {
  flows: Element[];
  nodes: Map<Element, GraphNode>;
  at: (ref: Value | undefined) => GraphNode | undefined;
} {
  const elements = elementsIn(container.flowElements);
  const nodes = new Map<Element, GraphNode>();
  for (const node of elements) if (model.isA(node, BPMN.FlowNode)) nodes.set(node, { node, incoming: [], outgoing: [], boundaries: [] });
  const at = (ref: Value | undefined): GraphNode | undefined => {
    const target = model.get(idOf(ref) ?? undefined);
    return target ? nodes.get(target) : undefined;
  };
  const flows = elements.filter((element) => model.isA(element, BPMN.SequenceFlow));
  for (const flow of flows) {
    at(flow.sourceRef)?.outgoing.push(flow);
    at(flow.targetRef)?.incoming.push(flow);
  }
  for (const { node } of nodes.values()) if (model.isA(node, BPMN.BoundaryEvent)) at(node.attachedToRef)?.boundaries.push(node);
  return { flows, nodes, at };
}

/** `from` and every node `next` leads on to, in depth-first order. */
export function reach(from: (GraphNode | undefined)[], next: (node: GraphNode) => (GraphNode | undefined)[]): Set<GraphNode> {
  const seen = new Set<GraphNode>();
  const queue = [...from];
  while (queue.length > 0) {
    const current = queue.pop();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    queue.push(...next(current));
  }
  return seen;
}

export function quoted(element: Element): string {
  return `"${element.name || element.id}"`;
}
