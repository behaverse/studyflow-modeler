/**
 * A file key is BPMN's property name shortened (docs/format.qmd); a shortening that clashes with another of the type's
 * properties is dropped, so each key reads back.
 */
import { BPMN } from '@core/constants';
import type { Metamodel, PropertyDef } from '@core/model/metamodel';
import { MODDLE_BUILTIN_TYPES } from '@core/notation/moddlePackage';

/** Keys named for what they hold in a study. */
const OWN: Readonly<Record<string, string>> = {
  flowElements: 'elements',
  flowNodeRef: 'nodes',
  itemRef: 'item',
  itemSubjectRef: 'item',
  dataInputAssociations: 'inputs',
  dataOutputAssociations: 'outputs',
  extensionElements: 'extensions',
  conditionExpression: 'condition',
  participantMultiplicity: 'multiplicity',
};

/** In the file a standard loop names no type (`true` when it holds nothing); a multi-instance marker names its own. */
export const LOOP_MARKERS: ReadonlySet<string> = new Set([BPMN.StandardLoopCharacteristics, BPMN.MultiInstanceLoopCharacteristics]);

/** An event's one definition is written under its kind's key, holding its main attribute. */
export const EVENT_KINDS: Readonly<Record<string, { key: string; main?: string }>> = {
  [BPMN.TimerEventDefinition]: { key: 'timer', main: 'timeDuration' },
  [BPMN.MessageEventDefinition]: { key: 'message', main: 'messageRef' },
  [BPMN.ConditionalEventDefinition]: { key: 'condition', main: 'condition' },
  [BPMN.ErrorEventDefinition]: { key: 'error', main: 'errorRef' },
  [BPMN.SignalEventDefinition]: { key: 'signal', main: 'signalRef' },
  [BPMN.EscalationEventDefinition]: { key: 'escalation', main: 'escalationRef' },
  [BPMN.LinkEventDefinition]: { key: 'link', main: 'name' },
  [BPMN.CompensateEventDefinition]: { key: 'compensation', main: 'activityRef' },
  [BPMN.CancelEventDefinition]: { key: 'cancel' },
  [BPMN.TerminateEventDefinition]: { key: 'terminate' },
};

/** The id an event's one definition takes when the file leaves it out. */
export const definitionId = (eventId: string): string => `${eventId}_Def`;

const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

function shortened(type: string, p: PropertyDef): string {
  const name = p.ns.localName;
  if (name in OWN) return OWN[name];
  if (type === BPMN.StandardLoopCharacteristics && name === 'loopCondition') return 'while';
  let key = name;
  if (LOOP_MARKERS.has(type) && /^loop[A-Z]/.test(key)) key = lower(key.slice(4));
  if (/.Ref$/.test(key)) key = key.slice(0, -3);
  if (p.type === 'Boolean' && /^is[A-Z]/.test(key)) key = lower(key.slice(2));
  return key;
}

type Names = { file: Map<string, string>; model: Map<string, string> };
const cache = new WeakMap<Metamodel, Map<string, Names>>();

function namesOf(metamodel: Metamodel, type: string): Names {
  let byType = cache.get(metamodel);
  if (!byType) cache.set(metamodel, (byType = new Map()));
  const known = byType.get(type);
  if (known) return known;
  const names: Names = { file: new Map(), model: new Map() };
  if (metamodel.has(type)) {
    const { properties, propertiesByName } = metamodel.descriptor(type);
    const keys = new Map(properties.map((p) => [p, shortened(type, p)]));
    const taken = new Map<string, number>();
    for (const key of keys.values()) taken.set(key, (taken.get(key) ?? 0) + 1);
    for (const [p, key] of keys) {
      const name = p.ns.localName;
      const clash = key !== name && ((taken.get(key) ?? 0) > 1 || (propertiesByName[key] !== undefined && propertiesByName[key] !== p));
      const fileKey = clash ? name : key;
      names.file.set(name, fileKey);
      names.model.set(fileKey, name);
    }
  }
  byType.set(type, names);
  return names;
}

/** `name` is local; one the type does not hold comes back as it is. */
export function fileKey(metamodel: Metamodel, type: string, name: string): string {
  return namesOf(metamodel, type).file.get(name) ?? name;
}

/** A key the type does not know comes back as it is. */
export function modelKey(metamodel: Metamodel, type: string, key: string): string {
  return namesOf(metamodel, type).model.get(key) ?? key;
}

/** Written as `$id`: BPMN's references, and an attribute typed by an element (a dataset's `schema`). */
export function isRefLike(metamodel: Metamodel, p: PropertyDef): boolean {
  return !!p.isReference || (!!p.isAttr && !MODDLE_BUILTIN_TYPES.has(p.type) && metamodel.has(p.type));
}

/** An id never holds it, since a BPMN id is an XML name. */
export const REF = '$';

/** A list of one is written as its one id. */
export function refValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.length === 1 ? refValue(value[0]) : value.map(refValue);
  return typeof value === 'string' ? `${REF}${value}` : value;
}

export function refId(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(refId);
  return typeof value === 'string' && value.startsWith(REF) ? value.slice(REF.length) : value;
}
