import { BPMN } from '@core/constants';
import { parseImplementationRef } from '@core/implementation';
import { isElement } from '@core/model/index';
import { readString, type FlowNode } from '@runner/flow';
import type { Job } from '@runner/jobs';
import type { AnyNodeDefinition, NodeDefinition } from '@runner/nodes/types';

// Standalone so node modules and the session avoid the discovery glob in `./index.ts` (Vite-only).

/** BPMN's tasks: `bpmn:Task` and its subtypes. */
const TASKS: ReadonlySet<string> = new Set([BPMN.Task, BPMN.UserTask, BPMN.ScriptTask, BPMN.ServiceTask, BPMN.ManualTask, BPMN.SendTask, BPMN.ReceiveTask, BPMN.BusinessRuleTask]);

/** A catch event that waits for a timer. Its screen shows that wait, which is the walk's: the walk keeps the time, and
 * the step is never handed to the screen. */
export function waitsForTime(node: FlowNode): boolean {
  const definitions = Array.isArray(node.element.eventDefinitions) ? node.element.eventDefinitions : [];
  return node.type === BPMN.IntermediateCatchEvent
    && definitions.some((definition) => isElement(definition) && definition.type === 'bpmn:TimerEventDefinition');
}

/** One screen as its node module exports it (in its `nodes`), checked against the job it takes (`J`) and what its
 * `prepare` fetches (`C`). */
export function defineNode<J extends Job, C = unknown>(definition: NodeDefinition<J, C>): AnyNodeDefinition {
  return definition;
}

/** The screen among `nodes` that plays `node`, if any: the one its `implementation` names first, then its schema
 * type's, then its BPMN type's, then, for a task, the fallback. */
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
  // `{ fallback: 'task' }` catches any task (a `bpmn:Task` subtype) the more specific matchers left unclaimed.
  if (TASKS.has(node.type)) {
    return nodes.find((d) => 'fallback' in d.match && d.match.fallback === 'task');
  }
  return undefined;
}
