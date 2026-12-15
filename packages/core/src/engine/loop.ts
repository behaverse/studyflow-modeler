import type { Graph } from '@core/engine/graph';
import type { Host, Note } from '@core/engine/host';
import type { Expression, PlanElement } from '@core/engine/plan';
import type { Values } from '@core/engine/values';

/** `completionCondition` sees BPMN's instance attributes; none is active or terminated, as instances run one after another. */
export function completes(element: PlanElement, completion: Expression, passes: number, total: number | undefined, values: Values, note: Note): boolean {
  const { loop } = element;
  if (loop?.kind !== 'multiInstance') return false;
  const instances = total ?? (loop.cardinality ? Math.trunc(Number(values.evaluate(loop.cardinality, element.id))) : passes);
  const output = loop.outputItem ? { [loop.outputItem]: values.state[element.id]?.[loop.outputItem] ?? null } : {};
  const verdict = values.evaluate(completion, element.id, {
    ...output, loopCounter: passes, numberOfInstances: instances, numberOfCompletedInstances: passes, numberOfActiveInstances: 0, numberOfTerminatedInstances: 0,
  }) === true;
  note('conditionExpression.evaluated', `    ${completion.body} → ${verdict}  [${element.id}]`, { level: 'debug' });
  return verdict;
}

/** The `loopDataInputRef` list, read once as the activity starts. */
export function loopList(element: PlanElement, graph: Graph, values: Values): { items: unknown[]; item: string | null; output: string | null; into: string | null } | undefined {
  const { loop } = element;
  if (loop?.kind !== 'multiInstance' || !loop.input) return undefined;
  const declared = graph.propertyScope(loop.input);
  const store = graph.storeOf(loop.input);
  let items: unknown;
  if (store) {
    items = values.state[store];
  } else if (declared) {
    const held = values.state[declared.scope] ?? {};
    items = declared.name in held ? held[declared.name] : graph.properties.get(declared.scope)!.get(declared.name)!.value;
  } else {
    items = values.held.get(loop.input);
  }
  if (!Array.isArray(items)) throw new Error(`${element.id} runs once per item of ${loop.input}, which holds no list this run`);
  return { items, item: loop.inputItem, output: loop.outputItem, into: loop.output };
}

/** A standard loop with no condition runs until a boundary event ends it; multi-instance passes run one after another, whatever `isSequential` says. */
export function loopsAgain(element: PlanElement, passes: number, values: Values, host: Host): boolean {
  const { loop } = element;
  if (!loop) return passes === 0;
  if (host.choose) {
    if (passes === 0 && !(loop.kind === 'standard' && loop.testBefore)) return true;
    if (loop.kind === 'standard' && loop.maximum && passes >= loop.maximum) return false;
    return host.choose(`${element.id}:again`, ['again', 'done']) === 'again';
  }
  if (loop.kind === 'multiInstance') {
    if (!loop.cardinality) return passes === 0;
    return passes < Math.trunc(Number(values.evaluate(loop.cardinality, element.id)));
  }
  if (passes === 0 && !loop.testBefore) return true;
  if (loop.maximum && passes >= loop.maximum) return false;
  if (!loop.condition) return true;
  return values.evaluate(loop.condition, element.id) === true;
}
