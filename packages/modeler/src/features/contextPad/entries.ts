/** The entries the context pad offers for a selection, as data; the host renders and wires them. */

import { BPMN, STUDYFLOW } from '@core/constants.ts';
import { t } from '@modeler/app/i18n';

export type ContextPadAction =
  | 'append.end-event'
  | 'append.text-annotation'
  | 'append'
  | 'replace'
  | 'connect'
  | 'delete'
  | 'set-color'
  | 'flow.toggle-default'
  | 'flow.reroute'
  | 'choreography.swap-initiator'
  | 'expand.toggle'
  | 'drilldown';

export type ContextPadIcon =
  | 'end-event'
  | 'annotation'
  | 'append'
  | 'wrench'
  | 'trash'
  | 'palette'
  | 'connect'
  | 'default-flow'
  | 'reroute'
  | 'swap'
  | 'expand'
  | 'collapse'
  | 'open';

export type ContextPadAppend = {
  bpmnType: string;
  extensionType?: string;
};

export type ContextPadEntry = {
  action: ContextPadAction;
  /** Tooltip, as an English translation key. */
  title: string;
  icon: ContextPadIcon;
  /** The known successor this entry appends (previewed on hover, committed on click). */
  append?: ContextPadAppend;
};

export type ContextPadContext = {
  count: number;
  isShape: boolean;
  isConnection?: boolean;
  isLabel?: boolean;
  canAppend: boolean;
  canConnect: boolean;
  canAnnotate: boolean;
  canReplace: boolean;
  canToggleDefault?: boolean;
  isDefault?: boolean;
  isChoreographyTask: boolean;
  isExpandable?: boolean;
  isExpanded?: boolean;
  /** A container with a plane of its own to drill into (a sub-process; a pool has none). */
  hasPlane?: boolean;
};

export const END_EVENT_APPEND: ContextPadAppend = { bpmnType: BPMN.EndEvent, extensionType: STUDYFLOW.EndEvent };
export const TEXT_ANNOTATION_APPEND: ContextPadAppend = { bpmnType: BPMN.TextAnnotation };

export function contextPadEntries(context: ContextPadContext): ContextPadEntry[] {
  const entries: ContextPadEntry[] = [];
  const single = context.count === 1;
  const shape = single && context.isShape && !context.isLabel;

  if (shape && context.canAppend) {
    entries.push({ action: 'append.end-event', title: t('Append end event'), icon: 'end-event', append: END_EVENT_APPEND });
  }
  if (single && (shape || context.isConnection) && context.canAnnotate) {
    entries.push({ action: 'append.text-annotation', title: t('Add text annotation'), icon: 'annotation', append: TEXT_ANNOTATION_APPEND });
  }
  if (shape && context.canAppend) entries.push({ action: 'append', title: t('Append element'), icon: 'append' });
  if (shape && context.canReplace) entries.push({ action: 'replace', title: t('Change element'), icon: 'wrench' });

  entries.push({ action: 'delete', title: t('Delete'), icon: 'trash' });
  entries.push({ action: 'set-color', title: t('Style'), icon: 'palette' });

  if (single && context.isConnection && context.canToggleDefault) {
    entries.push({
      action: 'flow.toggle-default',
      title: context.isDefault ? t('Unset default flow') : t('Set as default flow'),
      icon: 'default-flow',
    });
  }
  if (single && context.isConnection) entries.push({ action: 'flow.reroute', title: t('Re-route'), icon: 'reroute' });
  if (shape && context.canConnect) entries.push({ action: 'connect', title: t('Connect to other element'), icon: 'connect' });
  if (single && context.isChoreographyTask) {
    entries.push({ action: 'choreography.swap-initiator', title: t('Switch initiator'), icon: 'swap' });
  }
  if (shape && context.isExpandable) {
    entries.push({ action: 'expand.toggle', ...(context.isExpanded
      ? { title: t('Collapse'), icon: 'collapse' as const }
      : { title: t('Expand'), icon: 'expand' as const }) });
    if (context.hasPlane) entries.push({ action: 'drilldown', title: t('Open contents'), icon: 'open' });
  }
  return entries;
}
