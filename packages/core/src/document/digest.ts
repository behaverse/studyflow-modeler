import { BPMN, PROV, STUDYFLOW } from '@core/constants';
import { digestOf } from '@core/digest';
import { inlineYamlValue, isExpressionType, isYamlValueProperty } from '@core/model/spelling';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index';
import { parseChecklistLines, serializeChecklistLines } from '@core/document/checklist';
import { withoutPastedImages } from '@core/model/pastedImages';

/** A run's stamp on each element it touched. */
const RUN_RECORD = PROV.Activity;

/** Drawing that sits on semantic elements: lanes partition the drawing, as the canvas files a shape into its lane. */
const DRAWING = new Set(['icon', 'laneSets']);

/** Filled in by a run or an audit, not planned; a checklist's ticks are cleared below. */
const RECORDED = new Set(['progress']);

/** Ticking an item off after the run makes no new protocol. */
const unticked = (markdown: string): string =>
  serializeChecklistLines(parseChecklistLines(markdown).map((line) => (line.kind === 'task' ? { ...line, checked: false } : line)));

/** Who answers an actor pool, which a digest for any actor leaves out; the pool's documentation describes them. */
const BINDING = new Set(['actorType', 'implementation', 'documentation']);

/** A run adds these to hold its `state` where a study had neither; empty, they hash as nothing. */
const HOLDERS: ReadonlySet<string> = new Set([STUDYFLOW.Study, BPMN.ExtensionElements]);

const sorted = (entries: [string, unknown][]): Record<string, unknown> =>
  Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * A checklist hashes as a `bpmn:Documentation` marked `checklist: true`, after the other documentation, so a run sealed
 * when checklists were documentation still matches.
 */
function addChecklistEntry(entries: [string, unknown][], checklist: string): void {
  const entry = sorted([['$type', BPMN.Documentation], ['checklist', true], ['text', unticked(checklist)]]);
  const documentation = entries.find(([key]) => key === 'documentation');
  if (documentation) (documentation[1] as unknown[]).push(entry);
  else entries.push(['documentation', [entry]]);
}

/** A value as moddle holds it, so a protocol hashes the same whether the study came from YAML or XML. */
function canonicalIn(model: StudyModel, value: Value | undefined, declared: string | undefined, anyActor: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalIn(model, item, declared, anyActor));
  if (typeof value === 'string' && declared && model.metamodel.has(declared)) {
    if (isExpressionType(declared)) return canonicalElementIn(model, { type: BPMN.FormalExpression, body: value }, false, anyActor);
    if (declared === BPMN.Documentation) return canonicalElementIn(model, { type: declared, text: value }, false, anyActor);
  }
  // Where BPMN expects an element, a schema's typed element is that BPMN element; anywhere else (an extension entry) an
  // element is its own type.
  if (isElement(value)) return canonicalElementIn(model, value, !declared?.startsWith('bpmn:'), anyActor);
  if (!value || typeof value !== 'object') return value;
  return sorted(Object.entries(value).map(([key, item]) => [key, canonicalIn(model, item as Value, undefined, anyActor)]));
}

function canonicalElementIn(model: StudyModel, element: Element, entry: boolean, anyActor: boolean): unknown {
  const host = entry ? element.type : model.host(element);
  if (!model.metamodel.has(host)) return sorted([['$type', element.type]]);
  const unbound = anyActor && model.metamodel.isA(host, STUDYFLOW.Actor);
  // An actor pool's documentation is the participant's, not its actor entry's, so it is left out on the pool.
  const pool = anyActor && !entry && model.isA(element, STUDYFLOW.Actor);
  // The attributes a plugin's kind of actor adds to the actor (a simulated actor's planted accuracies) also say who answers.
  const actorOwn = unbound ? new Set(model.metamodel.descriptor(STUDYFLOW.Actor).properties.map((p) => p.ns.localName)) : undefined;
  const typed = entry ? undefined : model.typedEntry(element);
  // For any actor, an actor is an actor, whatever kind a plugin makes it.
  const entries: [string, unknown][] = [['$type', unbound ? STUDYFLOW.Actor : host]];
  let checklist: string | undefined;
  for (const p of model.metamodel.descriptor(host).properties) {
    const key = p.ns.localName;
    if (p.isVirtual || DRAWING.has(key) || RECORDED.has(key) || (key === 'state' && host === STUDYFLOW.Study)) continue;
    if ((unbound || pool) && BINDING.has(key)) continue;
    if (unbound && !actorOwn!.has(key)) continue;
    let v: unknown = element[key];
    if (key === 'extensionElements') {
      const listed = [...(typed ? [typed] : []), ...(Array.isArray(v) ? v : isElement(v) && Array.isArray(v.values) ? v.values : [])];
      v = listed.length === 0 ? undefined : canonicalElementIn(model, { type: BPMN.ExtensionElements, values: listed }, false, anyActor);
      if (v !== undefined) entries.push([key, v]);
      continue;
    }
    // A node's flows in and out are what its container's sequence flows say, as the reader links them, after any it lists.
    if ((key === 'incoming' || key === 'outgoing') && p.isReference && !entry) v = flowsAt(model, element, key, v as Value[] | undefined);
    if (v === undefined || v === null || v === p.default) continue;
    if (key === 'checklist' && typeof v === 'string') {
      checklist = v;
      continue;
    }
    if (p.isReference) v = p.isMany ? (v as Value[]).map((ref) => idOf(ref) ?? ref) : idOf(v as Value) ?? v;
    else if (p.isMany) {
      v = (v as Value[]).filter((item) => !(isElement(item) && item.type === RUN_RECORD))
        .map((item) => canonicalIn(model, item, p.type, anyActor)).filter((item) => item !== undefined);
    } else if (isYamlValueProperty(p) && typeof v === 'string') {
      v = canonicalIn(model, (inlineYamlValue(v, p) ?? v) as Value, undefined, anyActor);
    } else v = canonicalIn(model, v as Value, p.type, anyActor);
    if (v !== undefined && !(Array.isArray(v) && v.length === 0)) entries.push([key, v]);
  }
  if (checklist !== undefined) addChecklistEntry(entries, checklist);
  return entries.length === 1 && HOLDERS.has(host) ? undefined : sorted(entries);
}

/** Those it lists first, then the rest its container holds. */
function flowsAt(model: StudyModel, element: Element, key: 'incoming' | 'outgoing', listed: Value[] | undefined): Value[] {
  const end = key === 'incoming' ? 'targetRef' : 'sourceRef';
  const siblings = model.parentOf(element)?.flowElements;
  const flows = (Array.isArray(siblings) ? siblings : []).filter((flow): flow is Element => isElement(flow)
    && model.isA(flow, BPMN.SequenceFlow) && flow[end] === element.id && typeof flow.id === 'string');
  const ids = (listed ?? []).map((ref) => idOf(ref)).filter((id): id is string => !!id);
  return [...ids, ...flows.map((flow) => flow.id!).filter((id) => !ids.includes(id))];
}

/**
 * Leaves out drawing, pasted images, run state and records, and what a run fills in; `anyActor` also leaves out who
 * answers each actor pool.
 */
export async function protocolDigest(model: StudyModel, options: { anyActor?: boolean } = {}): Promise<string> {
  const protocol = withoutPastedImages(model);
  const json = JSON.stringify(protocol.study.roots.map((root) => canonicalElementIn(protocol, root, false, options.anyActor ?? false)));
  return digestOf(json);
}
