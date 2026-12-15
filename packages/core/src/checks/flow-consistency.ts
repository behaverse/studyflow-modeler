import { BPMN } from '@core/constants';
import { META_KEY } from '@core/model/state';
import type { Element, StudyModel } from '@core/model/index';
import type { Issue } from '@core/checks';
import { containers, graphOf, quoted } from '@core/checks/graph';

/** A run's counts (`state._meta.reached`) balance at each node: the tokens in are the tokens out. */
export function checkFlowConsistency(model: StudyModel): Issue[] {
  const reached = (model.study.state?.[META_KEY] as { reached?: Record<string, number> } | undefined)?.reached;
  if (!reached || typeof reached !== 'object') return [];
  const count = (element: Element): number => Number(reached[element.id ?? ''] ?? 0);
  const sum = (elements: Element[]): number => elements.reduce((total, element) => total + count(element), 0);

  const graphs = containers(model).map((container) => graphOf(model, container)).filter(({ flows }) => flows.length > 0);
  if (!graphs.some(({ flows }) => flows.some((flow) => (flow.id ?? '') in reached))) return [];

  const issues: Issue[] = [];
  for (const { nodes } of graphs) {
    for (const { node, incoming, outgoing, boundaries } of nodes.values()) {
      const n = count(node);
      const error = (message: string) => issues.push({ severity: 'error', elementId: node.id, message: `flow consistency at ${quoted(node)}: ${message}` });
      const inflow = sum(incoming);
      if (!model.isA(node, BPMN.StartEvent) && !model.isA(node, BPMN.BoundaryEvent) && n !== inflow) {
        error(`reached ${n} != inflow ${inflow} (${Math.abs(n - inflow)} unaccounted)`);
      }
      const [outflow, attrition] = [sum(outgoing), sum(boundaries)];
      // An inclusive split, or an activity with several flows out, takes only some of its flows, and a join merges
      // tokens: neither balances exactly.
      const parallel = model.isA(node, BPMN.ParallelGateway);
      const joins = incoming.length > 1 && (parallel || model.isA(node, BPMN.InclusiveGateway));
      const splits = outgoing.length > 1 && (parallel || model.isA(node, BPMN.InclusiveGateway) || !model.isA(node, BPMN.Gateway));
      if (joins || (splits && !parallel)) continue;
      const leaving = splits ? n * outgoing.length : n;
      if (!model.isA(node, BPMN.EndEvent) && leaving !== outflow + attrition) {
        error(`${splits ? `${n} tokens split ${outgoing.length} ways` : `inflow ${n}`} != outflow ${outflow} + attrition ${attrition} (${Math.abs(leaving - outflow - attrition)} unaccounted)`);
      }
    }
  }
  return issues;
}
