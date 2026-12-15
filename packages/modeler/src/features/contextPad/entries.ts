import { BPMN, STUDYFLOW } from '@core/constants.ts';
import { ICONS } from '@modeler/app/icons';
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

/** The pad lists its groups in this order. */
export type ContextPadGroup = 'add' | 'connect' | 'change' | 'delete';

/** A group's name, for a reader that cannot see where the pad parts its entries. */
export const PAD_GROUP_TITLES: Record<ContextPadGroup, string> = {
  add: t('Add'),
  connect: t('Connect'),
  change: t('Change'),
  delete: t('Delete'),
};

export type ContextPadAppend = {
  bpmnType: string;
  extensionType?: string;
};

export type ContextPadEntry = {
  action: ContextPadAction;
  group: ContextPadGroup;
  /** What its tooltip and its palette row say. */
  title: string;
  /** An Iconify class. */
  icon: string;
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
    entries.push({ action: 'append.end-event', group: 'add', title: t('Append End Event'), icon: ICONS.bpmnEndEvent, append: END_EVENT_APPEND });
  }
  if (single && (shape || context.isConnection) && context.canAnnotate) {
    entries.push({ action: 'append.text-annotation', group: 'add', title: t('Add Text Annotation'), icon: ICONS.annotation, append: TEXT_ANNOTATION_APPEND });
  }
  if (shape && context.canAppend) entries.push({ action: 'append', group: 'add', title: t('Append Element'), icon: ICONS.append });

  if (shape && context.canConnect) entries.push({ action: 'connect', group: 'connect', title: t('Connect to Other Element'), icon: ICONS.connect });

  if (shape && context.canReplace) entries.push({ action: 'replace', group: 'change', title: t('Change Element'), icon: ICONS.replace });
  entries.push({ action: 'set-color', group: 'change', title: t('Style'), icon: ICONS.paintBrush });
  if (single && context.isConnection && context.canToggleDefault) {
    entries.push({
      action: 'flow.toggle-default',
      group: 'change',
      title: context.isDefault ? t('Unset Default Flow') : t('Set as Default Flow'),
      icon: ICONS.slash,
    });
  }
  if (single && context.isConnection) entries.push({ action: 'flow.reroute', group: 'change', title: t('Re-route'), icon: ICONS.reroute });
  if (single && context.isChoreographyTask) {
    entries.push({ action: 'choreography.swap-initiator', group: 'change', title: t('Switch Initiator'), icon: ICONS.switchInitiator });
  }
  if (shape && context.isExpandable) {
    entries.push({ action: 'expand.toggle', group: 'change', ...(context.isExpanded
      ? { title: t('Collapse'), icon: ICONS.collapse }
      : { title: t('Expand'), icon: ICONS.expand }) });
    if (context.hasPlane) entries.push({ action: 'drilldown', group: 'change', title: t('Open Contents'), icon: ICONS.drilldown });
  }

  entries.push({ action: 'delete', group: 'delete', title: t('Delete'), icon: ICONS.trash });
  return entries;
}

/** Each run of one group, in the entries' order. */
export function padGroups(entries: readonly ContextPadEntry[]): { group: ContextPadGroup; entries: ContextPadEntry[] }[] {
  const groups: { group: ContextPadGroup; entries: ContextPadEntry[] }[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last?.group === entry.group) last.entries.push(entry);
    else groups.push({ group: entry.group, entries: [entry] });
  }
  return groups;
}
