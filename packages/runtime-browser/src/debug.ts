import { readString, type FlowNode } from '@runner/flow';

const TRUTHY = new Set(['1', 'true', 'yes', 'on', '']);

export function isDebug(search: string): boolean {
  const params = new URLSearchParams(search);
  const value = params.get('debug');
  return value !== null && TRUTHY.has(value.toLowerCase());
}

export type DebugCard = {
  name: string;
  kind: string;
  details: Record<string, string>;
};

export function describeForDebug(node: FlowNode, kind: string): DebugCard {
  const details: Record<string, string> = { id: node.id };
  for (const key of ['instrument', 'timeline', 'platform']) {
    const value = readString(node, key);
    if (value) details[key] = value;
  }
  return { name: readString(node, 'name') || node.id, kind, details };
}
