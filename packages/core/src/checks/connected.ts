import { BPMN } from '@core/constants';
import type { Issue } from '@core/checks';
import { containers, graphOf, quoted, reach, type GraphNode } from '@core/checks/graph';
import type { StudyModel } from '@core/model/index';

/** Well-formedness condition 3: each node lies on a start-to-end path. An ad-hoc sub-process has neither event: its
 * paths run from no flow in to no flow out. */
export function checkConnected(model: StudyModel): Issue[] {
  const issues: Issue[] = [];
  for (const container of containers(model)) {
    const { flows, nodes, at } = graphOf(model, container);
    if (flows.length === 0) continue;
    const all = [...nodes.values()];
    const adHoc = model.isA(container, BPMN.AdHocSubProcess);
    const boundary = ({ node }: GraphNode): boolean => model.isA(node, BPMN.BoundaryEvent);
    const starts = all.filter((graphNode) => (adHoc ? graphNode.incoming.length === 0 && !boundary(graphNode) : model.isA(graphNode.node, BPMN.StartEvent)));
    const ends = all.filter((graphNode) => model.isA(graphNode.node, BPMN.EndEvent) || (adHoc && graphNode.outgoing.length === 0));
    // Where a path stops short, an end event after it mends it: the first such node when the container has no end.
    const endAfter = (graphNode: GraphNode | undefined): Pick<Issue, 'fix'> =>
      (graphNode?.node.id && graphNode.outgoing.length === 0 ? { fix: { append: BPMN.EndEvent, after: graphNode.node.id } } : {});
    for (const [kind, found] of [['start', starts], ['end', ends]] as const) {
      if (found.length > 0 || adHoc) continue;
      issues.push({
        severity: 'error',
        elementId: container.id,
        message: `${quoted(container)} has no ${kind} event`,
        ...(kind === 'end' ? endAfter(all.find((graphNode) => graphNode.outgoing.length === 0)) : {}),
      });
    }
    if (!adHoc && (starts.length === 0 || ends.length === 0)) continue;

    const started = reach([...starts, ...all.filter(boundary)], (current) => current.outgoing.map((flow) => at(flow.targetRef)));
    // Backwards, a boundary event reaches its activity: a loop with no flow out ends through the event that interrupts it.
    const ending = reach(ends, (current) => [...current.incoming.map((flow) => at(flow.sourceRef)), at(current.node.attachedToRef)]);
    for (const graphNode of all) {
      if (started.has(graphNode) && ending.has(graphNode)) continue;
      const name = quoted(graphNode.node);
      const message = adHoc
        ? `${name} lies on no path through ${quoted(container)}: ${started.has(graphNode) ? 'it leads to no node where a path ends' : 'it lies on a cycle no node nothing flows into leads to'}`
        : (started.has(graphNode) ? `${name} leads to no end event` : `no start event leads to ${name}`);
      issues.push({
        severity: 'error',
        elementId: graphNode.node.id,
        message,
        ...(!adHoc && started.has(graphNode) ? endAfter(graphNode) : {}),
      });
    }
  }
  return issues;
}
