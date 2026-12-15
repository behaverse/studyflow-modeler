import * as yaml from 'js-yaml';

import { parseImplementationRef } from '@core/implementation';
import { yamlText } from '@core/model/index';
import { attributeOf, readString, type FlowNode } from '@runner/flow';
import type { Studyflow } from '@runner/studyflow';
import type { ValidationIssue } from '@runner/nodes/types';
import { t } from '@runner/i18n';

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

/** The step's `additionalArguments` by name: none when they are no mapping, which `validateImplementations` reports. */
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

    if (implementation.argsYaml) {
      let loaded: unknown;
      try {
        loaded = yaml.load(implementation.argsYaml);
      } catch (err) {
        issues.push({
          nodeId: node.id,
          message: t('additionalArguments is not valid YAML: {message}. Check the indentation and quoting.', { message: (err as Error).message }),
        });
        continue;
      }
      if (loaded == null || typeof loaded !== 'object' || Array.isArray(loaded)) {
        issues.push({
          nodeId: node.id,
          message: t('additionalArguments must be a YAML mapping of argument names to values, one per line, e.g. "column: rt".'),
        });
      }
    }
  }

  return issues;
}
