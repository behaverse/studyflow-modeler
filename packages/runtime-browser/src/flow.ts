import type { Element, StudyModel, Value } from '@core/model/index';

export type FlowNode = {
  id: string;
  /** The BPMN element the step is (`bpmn:UserTask`); its schema type is `extensionType`. */
  type: string;
  extensionType?: string;
  /** A run reads it, never writes it. */
  element: Element;
  /** For what the element refers to by id (`model.get`). */
  model: StudyModel;
  /** The `studyflow:Parameters` wired into the step, merged. */
  parameters: Record<string, unknown>;
};

/** Its own value, else its schema entry's, else the schema's default. */
export function attributeOf(node: FlowNode, name: string): Value | undefined {
  return node.model.attributeOrDefault(node.element, name);
}

export function readString(node: FlowNode, name: string): string | undefined {
  const value = attributeOf(node, name);
  return typeof value === 'string' && value ? value : undefined;
}
