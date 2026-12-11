import { BPMN, STUDYFLOW } from '@core/constants';
import { BPMN_ICON_OVERRIDES } from '@modeler/app/draw/icons';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

export type PaletteEntry = {
  label: string;
  bpmnType: string;
  extensionType?: string;
  icon?: string;
  /** Business-object properties the variant needs (`eventDefinitions` for a timer start). */
  attributes?: Record<string, unknown>;
};

const def = (type: string) => ({ eventDefinitions: [{ type: `bpmn:${type}EventDefinition` }] });

/**
 * An event variant as BPMN draws it, its ring around the symbol the canvas draws on that event: `bpmn-start`,
 * `bpmn-intermediate` or `bpmn-end` (`assets/css/app.css`) around `BPMN_ICON_OVERRIDES`' symbol for `type`.
 */
const ring = (type: string, shape: 'start' | 'intermediate' | 'end', thrown = false) =>
  `${BPMN_ICON_OVERRIDES[`bpmn:${type}EventDefinition${thrown ? ':end' : ''}`]} bpmn-${shape}`;

export type PaletteGroup = {
  label: string;
  icon: string;
  items: PaletteEntry[];
};

export const PALETTE_GROUPS: PaletteGroup[] = [
  {
    label: t('Events'),
    icon: ICONS.circle,
    items: [
      { label: t('Start'), bpmnType: BPMN.StartEvent, extensionType: STUDYFLOW.StartEvent, icon: ICONS.bpmnStartEvent },
      { label: t('Timer Start'), bpmnType: BPMN.StartEvent, extensionType: STUDYFLOW.StartEvent, icon: ring('Timer', 'start'), attributes: def('Timer') },
      { label: t('Message Start'), bpmnType: BPMN.StartEvent, extensionType: STUDYFLOW.StartEvent, icon: ring('Message', 'start'), attributes: def('Message') },
      { label: t('Conditional Start'), bpmnType: BPMN.StartEvent, extensionType: STUDYFLOW.StartEvent, icon: ring('Conditional', 'start'), attributes: def('Conditional') },
      { label: t('Intermediate'), bpmnType: BPMN.IntermediateThrowEvent, icon: ICONS.bpmnIntermediateEvent },
      { label: t('Timer Catch'), bpmnType: BPMN.IntermediateCatchEvent, icon: ring('Timer', 'intermediate'), attributes: def('Timer') },
      { label: t('Message Catch'), bpmnType: BPMN.IntermediateCatchEvent, icon: ring('Message', 'intermediate'), attributes: def('Message') },
      { label: t('Conditional Catch'), bpmnType: BPMN.IntermediateCatchEvent, icon: ring('Conditional', 'intermediate'), attributes: def('Conditional') },
      { label: t('Message Throw'), bpmnType: BPMN.IntermediateThrowEvent, icon: 'iconify bpmn--intermediate-event-throw-message', attributes: def('Message') },
      { label: t('Error Boundary'), bpmnType: BPMN.BoundaryEvent, icon: ring('Error', 'intermediate'), attributes: def('Error') },
      { label: t('Timer Boundary'), bpmnType: BPMN.BoundaryEvent, icon: ring('Timer', 'intermediate'), attributes: def('Timer') },
      { label: t('Message Boundary'), bpmnType: BPMN.BoundaryEvent, icon: ring('Message', 'intermediate'), attributes: def('Message') },
      { label: t('End'), bpmnType: BPMN.EndEvent, extensionType: STUDYFLOW.EndEvent, icon: ICONS.bpmnEndEvent },
      { label: t('Error End'), bpmnType: BPMN.EndEvent, extensionType: STUDYFLOW.EndEvent, icon: ring('Error', 'end', true), attributes: def('Error') },
      { label: t('Terminate End'), bpmnType: BPMN.EndEvent, extensionType: STUDYFLOW.EndEvent, icon: ring('Terminate', 'end'), attributes: def('Terminate') },
    ],
  },
  {
    label: t('Activities'),
    icon: ICONS.square,
    items: [
      { label: t('Task'), bpmnType: BPMN.Task, icon: ICONS.bpmnTask },
      { label: t('User'), bpmnType: BPMN.UserTask, icon: BPMN_ICON_OVERRIDES[BPMN.UserTask] },
      { label: t('Script'), bpmnType: BPMN.ScriptTask, icon: BPMN_ICON_OVERRIDES[BPMN.ScriptTask] },
      { label: t('Service'), bpmnType: BPMN.ServiceTask, icon: BPMN_ICON_OVERRIDES[BPMN.ServiceTask] },
      { label: t('Manual'), bpmnType: BPMN.ManualTask, icon: BPMN_ICON_OVERRIDES[BPMN.ManualTask] },
      { label: t('Choreography Task'), bpmnType: BPMN.ChoreographyTask, icon: ICONS.choreography },
    ],
  },
  {
    label: t('Gateways'),
    icon: ICONS.diamond,
    items: [
      { label: t('Exclusive'), bpmnType: BPMN.ExclusiveGateway, icon: ICONS.bpmnGatewayXor },
      { label: t('Parallel'), bpmnType: BPMN.ParallelGateway, icon: ICONS.bpmnGatewayParallel },
      { label: t('Inclusive'), bpmnType: BPMN.InclusiveGateway, icon: ICONS.bpmnGatewayOr },
      { label: t('Complex'), bpmnType: BPMN.ComplexGateway, icon: ICONS.bpmnGatewayComplex },
      { label: t('Event-Based'), bpmnType: BPMN.EventBasedGateway, icon: ICONS.bpmnGatewayEventBased },
    ],
  },
  {
    label: t('Data'),
    icon: ICONS.database,
    items: [
      { label: t('Data Object'), bpmnType: BPMN.DataObjectReference, icon: ICONS.document },
      { label: t('Data Store'), bpmnType: BPMN.DataStoreReference, icon: ICONS.database },
    ],
  },
  {
    label: t('Containers'),
    icon: ICONS.squareDashed,
    items: [
      { label: t('Group'), bpmnType: BPMN.Group, icon: ICONS.squareDashed },
      { label: t('Sub-process'), bpmnType: BPMN.SubProcess, icon: `${ICONS.plusBox} bpmn-subprocess` },
      { label: t('Pool'), bpmnType: BPMN.Participant, icon: ICONS.pool },
    ],
  },
];

/** Derived from the groups above, not restated, so the two cannot drift. Variants (a timer start) do not speak for their type. */
export const PALETTE_BPMN_ICONS: Record<string, string> = Object.fromEntries(
  PALETTE_GROUPS.flatMap((group) =>
    group.items
      .filter((item): item is PaletteEntry & { icon: string } => !!item.icon && !item.attributes)
      .map((item) => [item.bpmnType, item.icon] as const)
  )
);

export function getPaletteIconForBpmnType(bpmnType: string | undefined): string | undefined {
  if (!bpmnType) return undefined;
  return PALETTE_BPMN_ICONS[bpmnType] ?? BPMN_ICON_OVERRIDES[bpmnType];
}
