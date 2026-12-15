import { BPMN } from '@core/constants';
import type { Issue } from '@core/checks';
import { containers, graphOf, quoted, reach, type GraphNode } from '@core/checks/graph';
import { elementsIn, idOf, type Element, type StudyModel } from '@core/model/index';

/** A reference stands for the data object or store it names. */
function dataOf(model: StudyModel, element: Element): Element {
  const named = model.get(idOf(element.dataObjectRef ?? element.dataStoreRef) ?? undefined);
  return named ?? element;
}

/** A sub-process writes what its steps write. */
function writesOf(model: StudyModel, node: Element): Element[] {
  const written = elementsIn(node.dataOutputAssociations)
    .map((edge) => model.get(idOf(edge.targetRef) ?? undefined))
    .filter((data): data is Element => !!data)
    .map((data) => dataOf(model, data));
  for (const inner of elementsIn(node.flowElements)) if (model.isA(inner, BPMN.FlowNode)) written.push(...writesOf(model, inner));
  return written;
}

/** Of two steps that run at once and write one value, the last to finish sets it. Read as blocks: loops and pools are
 * not compared. */
export function checkWrites(model: StudyModel): Issue[] {
  const issues: Issue[] = [];
  const reported = new Set<string>();
  for (const container of containers(model)) {
    const { nodes, at } = graphOf(model, container);
    // Along flows and boundary events.
    const onward = (node: GraphNode): (GraphNode | undefined)[] => [...node.outgoing.map((flow) => at(flow.targetRef)), ...node.boundaries.map((boundary) => nodes.get(boundary))];
    const writes = new Map([...nodes.keys()].map((node) => [node, new Set(writesOf(model, node))]));
    for (const { node: split, outgoing } of nodes.values()) {
      const splits = model.isA(split, BPMN.ParallelGateway) || model.isA(split, BPMN.InclusiveGateway) || !model.isA(split, BPMN.Gateway);
      if (!splits || outgoing.length < 2) continue;
      const reached = outgoing.map((flow) => reach([at(flow.targetRef)], onward));
      const own = reached.map((set, i) => [...set].filter((node) => reached.every((other, j) => j === i || !other.has(node))));
      for (let i = 0; i < own.length; i += 1) {
        for (let j = i + 1; j < own.length; j += 1) {
          for (const a of own[i]) {
            for (const b of own[j]) {
              for (const data of writes.get(a.node)!) {
                if (!writes.get(b.node)!.has(data)) continue;
                const key = [data.id, ...[a.node.id, b.node.id].sort()].join(' ');
                if (reported.has(key)) continue;
                reported.add(key);
                issues.push({
                  severity: 'warning',
                  elementId: b.node.id,
                  message: `${quoted(a.node)} and ${quoted(b.node)} both write ${quoted(data)} on paths that run at once from ${quoted(split)}, so the one that finishes last sets it`,
                });
              }
            }
          }
        }
      }
    }
  }
  return issues;
}
