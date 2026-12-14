/**
 * Where a run stands, in words, for the Logs drawer: the step on screen and the kind of screen that shows it, or what
 * the run is doing while none is up. The run itself speaks in phases (`play.ts`), which are the code's words.
 */
import { toLocalName } from '@core/naming';
import { humanizeLabel } from '@core/notation';
import type { FlowNode } from '@runner/flow';
import { t } from '@runner/i18n';

/** A step as a person reads it: its name, else its type's (`Text Annotation`). */
function stepName(node: Pick<FlowNode, 'type' | 'extensionType' | 'element'>): string {
  const { name } = node.element;
  return (typeof name === 'string' && name.trim()) || humanizeLabel(toLocalName(node.extensionType ?? node.type));
}

/** What the drawer says of `phase`, with `job` the screen that is up, if one is. */
export function whereOf(phase: string, job: { type: string; node: Pick<FlowNode, 'type' | 'extensionType' | 'element'> } | null): string {
  if (phase.startsWith('job:') && job) {
    return t('At {step}, on the {kind} screen', { step: stepName(job.node), kind: job.type.replace(/[-_]+/g, ' ') });
  }
  switch (phase) {
    case 'running': return t('Between two steps');
    case 'done': return t('Finished');
    case 'aborted': return t('Stopped');
    case 'invalid': return t('Not started');
    case 'error': return t('Failed');
    default: return t('Preparing the study');
  }
}
