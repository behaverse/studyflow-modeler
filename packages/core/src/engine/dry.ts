import { CONTAINER_TYPES, GATEWAY_TYPES, Graph, NOT_FLOW_NODES } from '@core/engine/graph';
import type { Plan } from '@core/engine/plan';
import type { Host } from '@core/engine/host';

/** Nothing is executed: a gateway the walk cannot decide takes a flow at random, so a dry run shows where a run may go. */
export function dryHost(plan: Plan, machine: Pick<Host, 'clock' | 'stopwatch' | 'random'>, shown: Pick<Host, 'moved' | 'passed'> = {}): Host {
  const graph = new Graph(plan);
  const performed = new Set<string>();
  for (const id of graph.walked) {
    const element = graph.elements[id];
    const routes = NOT_FLOW_NODES.has(element.type) || GATEWAY_TYPES.has(element.type) || CONTAINER_TYPES.has(element.type)
      || element.type === 'parallelGateway' || element.type.endsWith('Event');
    const { outgoing, incoming } = graph.exchange(element);
    if (!routes && outgoing.length + incoming.length === 0) performed.add(id);
  }
  for (const [id, participant] of graph.participants) if (!participant.attributes.processRef) performed.add(id);
  return {
    ...machine,
    claim: (id) => (performed.has(id) ? { name: 'dry run', live: true } : undefined),
    perform: async () => ({}),
    log: () => undefined,
    now: () => new Date(machine.clock()).toISOString(),
    decide: (_gateway, flows) => flows[Math.floor(machine.random() * flows.length)],
    // A timer passes at once; a boundary timer fires or not at random, so both ways off its activity are shown.
    wait: (_ms, _signal, at) => (graph.elements[at]?.type === 'boundaryEvent' && machine.random() < 0.5 ? new Promise(() => undefined) : Promise.resolve()),
    ...shown,
  };
}
