import * as yaml from 'js-yaml';

import { parseImplementationRef } from '@core/implementation';
import { yamlText } from '@core/model/index';
import { attributeOf, readString, type FlowNode } from '@runner/flow';
import type { Studyflow } from '@runner/studyflow';
import type { ValidationIssue } from '@runner/nodes/types';

/** BPMN's `implementation` attribute plus the node's `additionalArguments` YAML body. */
export type Implementation = {
  ref: string;
  argsYaml?: string;
};

export function readImplementation(node: FlowNode): Implementation | undefined {
  const ref = readString(node, 'implementation');
  if (!ref) return undefined;
  const withValue = yamlText(attributeOf(node, 'additionalArguments'));
  const argsYaml = withValue?.trim() ? withValue : undefined;
  return { ref, argsYaml };
}

/** The step's `additionalArguments` by name: none when they are no mapping, which core's `checkMappings` reports. */
export function argumentsOf({ argsYaml }: Implementation): [string, unknown][] {
  try {
    const loaded = argsYaml ? yaml.load(argsYaml) : undefined;
    return loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? Object.entries(loaded) : [];
  } catch {
    return [];
  }
}

export function validateImplementations(studyflow: Studyflow): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const node of studyflow.flowNodes.values()) {
    const implementation = readImplementation(node);
    if (!implementation) continue;

    const result = parseImplementationRef(implementation.ref);
    if (!result.ok) {
      issues.push({
        nodeId: node.id,
        message: `The implementation reference cannot be read: ${result.error}. `
          + 'Write it as <scheme>://<ref>[@<version>], e.g. python://mypkg.my_fn@1.2.',
      });
    }
  }

  return issues;
}
