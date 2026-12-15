import { BPMN } from '@core/constants';
import { parseImplementationRef } from '@core/implementation';
import { isElement } from '@core/model/index';
import { readString, type FlowNode } from '@runner/flow';
import type { Job } from '@runner/jobs';
import type { AnyNodeDefinition, NodeDefinition } from '@runner/nodes/types';

// Standalone so node modules and the session avoid the discovery glob in `./index.ts` (Vite-only).

const TASKS: ReadonlySet<string> = new Set([BPMN.Task, BPMN.UserTask, BPMN.ScriptTask, BPMN.ServiceTask, BPMN.ManualTask, BPMN.SendTask, BPMN.ReceiveTask, BPMN.BusinessRuleTask]);

/** Its screen only shows the wait: the walk keeps the time and never hands the step over. */
export function waitsForTime(node: FlowNode): boolean {
  const definitions = Array.isArray(node.element.eventDefinitions) ? node.element.eventDefinitions : [];
  return node.type === BPMN.IntermediateCatchEvent
    && definitions.some((definition) => isElement(definition) && definition.type === BPMN.TimerEventDefinition);
}

/** Types a screen against its job (`J`) and what its `prepare` fetches (`C`). */
export function defineNode<J extends Job, C = unknown>(definition: NodeDefinition<J, C>): AnyNodeDefinition {
  return definition;
}

/** First the screen the `implementation` names, then the schema type's, the BPMN type's, and a task's fallback. */
export function findByFlowNode(nodes: readonly AnyNodeDefinition[], node: FlowNode): AnyNodeDefinition | undefined {
  // A catch event's screen shows its timer's wait, so a catch event that waits for none has no screen.
  if (node.type === BPMN.IntermediateCatchEvent && !waitsForTime(node)) return undefined;

  // A step runs as its `implementation` names, whatever its type.
  const reference = parseImplementationRef(readString(node, 'implementation'));
  const scheme = reference.ok ? reference.value.scheme : undefined;
  if (scheme) {
    const def = nodes.find((d) => 'scheme' in d.match && d.match.scheme === scheme);
    if (def) return def;
  }
  for (const def of nodes) {
    if ('extensionType' in def.match && node.extensionType === def.match.extensionType) {
      return def;
    }
  }
  for (const def of nodes) {
    if ('bpmnType' in def.match) {
      const types = Array.isArray(def.match.bpmnType) ? def.match.bpmnType : [def.match.bpmnType];
      if (types.includes(node.type)) return def;
    }
  }
  // The fallback takes any task the matchers above left.
  if (TASKS.has(node.type)) {
    return nodes.find((d) => 'fallback' in d.match && d.match.fallback === 'task');
  }
  return undefined;
}
