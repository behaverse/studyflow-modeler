import type { Host } from '@core/engine/host';
import type { PlanElement } from '@core/engine/plan';

/** A decision as the gateway's record keeps it. */
export type Taken = { taken: PlanElement[]; how: string; marks?: Record<string, unknown> };

/** Which conditioned flows of a split may hold together, the smallest sets first. */
function subsets<T>(items: T[]): T[][] {
  const all: T[][] = [];
  for (let mask = 1; mask < 1 << items.length; mask += 1) all.push(items.filter((_item, i) => mask & (1 << i)));
  return all.sort((a, b) => a.length - b.length);
}

/** BPMN 2.0: the flows that held, each without a condition, and the default only when none held. */
function inclusiveTaken(flows: PlanElement[], held: PlanElement[], fallback: unknown): PlanElement[] {
  return flows.filter((flow) => held.includes(flow)
    || (!flow.condition && (flow.id !== fallback || held.length === 0)));
}

/** Any one or more of `flows`, or with `none` none of them, so that the default is taken. */
export function chooseFlows(host: Host, id: string, flows: PlanElement[], none: boolean): PlanElement[] {
  const options = subsets(flows).map((taken) => taken.map((flow) => flow.id).join('+'));
  const chosen = host.choose!(id, none ? ['none', ...options] : options);
  return chosen === 'none' ? [] : flows.filter((flow) => chosen.split('+').includes(flow.id));
}

/** BPMN's implicit split out of an activity or event: each flow without a condition, each that held, the default when none did. */
export function splitTaken(element: PlanElement, flows: PlanElement[], held: PlanElement[]): PlanElement[] {
  const bare = flows.filter((flow) => !flow.condition && flow.id !== element.attributes.default);
  const fallback = held.length === 0 ? flows.filter((flow) => flow.id === element.attributes.default) : [];
  return [...bare, ...held, ...fallback];
}

/** An inclusive gateway may choose no condition only when a flow without one, or the default, is then taken. */
export function explored(host: Host, element: PlanElement, flows: PlanElement[]): PlanElement[] {
  if (element.type === 'inclusiveGateway') {
    const conditional = flows.filter((flow) => flow.condition);
    const held = conditional.length > 0 ? chooseFlows(host, element.id, conditional, conditional.length < flows.length) : [];
    return inclusiveTaken(flows, held, element.attributes.default);
  }
  const chosen = host.choose!(element.id, flows.map((flow) => flow.id));
  return [flows.find((flow) => flow.id === chosen) ?? flows[0]];
}

/** Once no exclusive condition held, an exclusive gateway takes its default, else its one flow without a condition. */
export function afterConditions(element: PlanElement, flows: PlanElement[], held: PlanElement[]): Taken | undefined {
  if (element.type === 'inclusiveGateway') {
    const taken = inclusiveTaken(flows, held, element.attributes.default);
    const how = taken.map((flow) => flow.condition?.body ?? (flow.id === element.attributes.default ? 'default' : 'no condition'));
    return taken.length > 0 ? { taken, how: how.join('; '), marks: how.includes('default') ? { default: true } : {} } : undefined;
  }
  const chosen = flows.find((flow) => flow.id === element.attributes.default);
  if (chosen) return { taken: [chosen], how: 'default', marks: { default: true } };
  const bare = flows.filter((flow) => !flow.condition);
  if (bare.length === 1) return { taken: bare, how: 'otherwise', marks: { otherwise: true } };
  return undefined;
}
