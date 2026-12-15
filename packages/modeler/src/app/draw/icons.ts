import type { IconDef } from '@canvas/index.ts';
import { BPMN } from '@core/constants';
import { extensionTypeOf, heldAttribute, isElement, type Element } from '@core/model/index';
import { toLocalName } from '@core/naming';
import type { TypeCatalog } from '@core/notation';
import { ICONS } from '@modeler/app/icons';

/** Used when neither a template nor the extension type names a glyph; markers belong in MARKER_ICONS. */
export const BPMN_ICON_OVERRIDES: Record<string, string> = {
  [BPMN.ManualTask]:          `${ICONS.hand} rotate-90`,
  [BPMN.UserTask]:            ICONS.person,
  [BPMN.ServiceTask]:         ICONS.gear,
  [BPMN.ScriptTask]:          ICONS.script,
  [BPMN.SendTask]:            ICONS.envelope,
  [BPMN.ReceiveTask]:         ICONS.envelopeOpen,
  [BPMN.BusinessRuleTask]:    ICONS.table,
  [BPMN.ExclusiveGateway]:    ICONS.close,
  [BPMN.ParallelGateway]:     ICONS.plus,
  [BPMN.InclusiveGateway]:    ICONS.circle,
  [BPMN.ComplexGateway]:      ICONS.asterisk,
  [BPMN.EventBasedGateway]:   ICONS.pentagon,
  [BPMN.DataObjectReference]: ICONS.document,

  // Event-definition symbols; the canvas asks per definition type (`render/glyphs.ts`'s `drawEventIcons`).
  [BPMN.MessageEventDefinition]:     ICONS.envelope,
  [BPMN.TimerEventDefinition]:       'iconify tabler--clock',
  [BPMN.ErrorEventDefinition]:       'iconify tabler--bolt',
  'bpmn:ErrorEventDefinition:end':   'iconify tabler--bolt-filled',   // the throwing form, filled
  [BPMN.SignalEventDefinition]:      'iconify tabler--triangle',
  [BPMN.EscalationEventDefinition]:  'iconify tabler--navigation',
  [BPMN.ConditionalEventDefinition]: 'iconify tabler--notes',
  [BPMN.LinkEventDefinition]:        'iconify tabler--arrow-right',
  [BPMN.TerminateEventDefinition]:   'iconify tabler--circle-filled',
  [BPMN.CompensateEventDefinition]:  ICONS.compensation,
  [BPMN.CancelEventDefinition]:      ICONS.close,
};

export const MARKER_ICONS: Record<string, string> = {
  'subprocess':   ICONS.plusBox,
  'adhoc':        ICONS.tilde,
  'parallel':     `${ICONS.list} rotate-90`,
  'sequential':   ICONS.list,
  'loop':         ICONS.loop,
  'compensation': ICONS.compensation,
  'checklist':    ICONS.checkbox,
  'function':     ICONS.function,
};

/** Only a `data:` image draws as itself, since nothing fetches an icon; anything else is a stylesheet class the canvas inlines. */
const iconFor = (icon: string): IconDef => (/^data:image\//i.test(icon) ? { href: icon } : { cssClass: icon });

/** The canvas's icon resolver: `null` means the type has no glyph, `undefined` leaves it to the canvas's own. */
export function resolveIcon(catalog: TypeCatalog, iconKey: string, element?: Element): IconDef | null | undefined {
  const marker = MARKER_ICONS[iconKey];
  if (marker) return iconFor(marker);
  if (iconKey.startsWith('iconify ') || iconKey.startsWith('i-')) return iconFor(iconKey);
  if (element) {
    const templateIcon = heldAttribute(element, 'icon');
    const extensionType = extensionTypeOf(element);
    const extEntry = catalog.getType(extensionType);
    const bpmnFallback = iconKey === 'DataObjectReference' ? undefined : BPMN_ICON_OVERRIDES[`bpmn:${iconKey}`];
    const icon = templateIcon || extEntry?.iconClass || bpmnFallback;
    if (typeof icon === 'string' && icon) return iconFor(icon);
  }
  // The canvas draws anything else with its own glyph, when it has one.
  return undefined;
}

/** BPMN's ring or diamond, as chrome draws it round a symbol (`assets/css/app.css`). */
const SHAPE_CLASSES: Record<string, string> = {
  [BPMN.StartEvent]: 'bpmn-start',
  [BPMN.IntermediateCatchEvent]: 'bpmn-intermediate',
  [BPMN.IntermediateThrowEvent]: 'bpmn-intermediate',
  [BPMN.BoundaryEvent]: 'bpmn-intermediate',
  [BPMN.EndEvent]: 'bpmn-end',
  [BPMN.ExclusiveGateway]: 'bpmn-gateway',
  [BPMN.ParallelGateway]: 'bpmn-gateway',
  [BPMN.InclusiveGateway]: 'bpmn-gateway',
  [BPMN.ComplexGateway]: 'bpmn-gateway',
  [BPMN.EventBasedGateway]: 'bpmn-gateway',
};

/** What chrome shows for an element the canvas draws no symbol on: its type's plain shape. */
const PLAIN_GLYPHS: Record<string, string> = {
  [BPMN.Task]: ICONS.bpmnTask,
  [BPMN.StartEvent]: ICONS.bpmnStartEvent,
  [BPMN.IntermediateCatchEvent]: ICONS.bpmnIntermediateEvent,
  [BPMN.IntermediateThrowEvent]: ICONS.bpmnIntermediateEvent,
  [BPMN.BoundaryEvent]: ICONS.bpmnIntermediateEvent,
  [BPMN.EndEvent]: ICONS.bpmnEndEvent,
  [BPMN.SubProcess]: `${ICONS.plusBox} bpmn-subprocess`,
  [BPMN.SequenceFlow]: ICONS.flow,
  [BPMN.MessageFlow]: ICONS.flow,
  [BPMN.Association]: ICONS.flow,
  [BPMN.DataInputAssociation]: ICONS.flow,
  [BPMN.DataOutputAssociation]: ICONS.flow,
  [BPMN.TextAnnotation]: ICONS.annotation,
  [BPMN.Lane]: ICONS.pool,
  [BPMN.DataObjectReference]: ICONS.document,
  [BPMN.DataStoreReference]: ICONS.database,
  [BPMN.Group]: ICONS.squareDashed,
  [BPMN.Participant]: ICONS.pool,
  [BPMN.ChoreographyTask]: ICONS.choreography,
};

/** The symbol the canvas draws on the element, inside BPMN's shape where BPMN draws one; else its type's plain shape. */
export function elementGlyph(catalog: TypeCatalog, element: Element): string {
  // A schema type that wraps a BPMN one (a plugin's gateway) wears that type's shape.
  const type = element.type.startsWith('bpmn:') ? element.type : catalog.getType(element.type)?.bpmnType ?? element.type;
  const definitions = element.eventDefinitions;
  const definition = Array.isArray(definitions) && isElement(definitions[0]) ? definitions[0].type : undefined;
  // A thrown error is drawn filled, as the canvas draws it on an end event.
  const symbol = definition
    ? BPMN_ICON_OVERRIDES[type === BPMN.EndEvent && BPMN_ICON_OVERRIDES[`${definition}:end`] ? `${definition}:end` : definition]
    : classOf(resolveIcon(catalog, toLocalName(type), element));
  if (symbol) return SHAPE_CLASSES[type] ? `${symbol} ${SHAPE_CLASSES[type]}` : symbol;
  return PLAIN_GLYPHS[type] ?? ICONS.square;
}

/** A glyph's class; an image (`data:`) is no class, so chrome falls back to the type's shape. */
const classOf = (icon: IconDef | null | undefined): string | undefined => (icon && 'cssClass' in icon ? icon.cssClass : undefined);
