import { BPMN } from '@core/constants';
import { parseChecklistLines } from '@core/document';
import { isElement, type Element, type StudyModel } from '@core/model/index';
import { resolvePlaceholdersIn } from '@core/model/state';
import { isExpandable } from '@core/document/outline';
import type { ElementRecord, Font } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { t } from '@modeler/app/i18n';

type TimingAttrs = {
  onset?: string;
  duration?: string;
  progress?: string;
};

export type Row = TimingAttrs & {
  id: string;
  label: string;
  type: string;
  /** The element's own colours, when the diagram gave it any: the bar wears them. */
  fill?: string;
  stroke?: string;
  /** The caption's own style, when the diagram gave it one: the row's label wears it. */
  font?: Font;
  /** The caption sits outside the shape (an event, a gateway): the diagram sets it smaller and lighter. */
  external?: boolean;
  /** Ids of the nearest scheduled predecessors along sequence and message flows: what this row's bar waits on. */
  after: string[];
  /** The row of the sub-process, lane or pool this element sits in: this row is indented under it and hides when it folds. */
  parent?: string;
  /** A container with rows inside it. Any of onset, duration and progress it does not state is summarized from them. */
  group?: boolean;
  /** Best-effort parse of `onset` as minutes-since-epoch-or-T0; for a row that states none, the latest end of what it waits on. */
  onsetMin?: number;
  /** The onset was not stated but taken from the rows this one waits on. */
  onsetInferred?: boolean;
  durationMin?: number;
  progressPct?: number;
  /** The figure the bar shows when it has room: `60%`, or `3/5` from a checklist. */
  progressText?: string;
};

const ATTR_NAMES: (keyof TimingAttrs)[] = ['onset', 'duration', 'progress'];

/** The container an element folds under: its nearest sub-process, else the lane or pool it sits in. */
function groupOf(record: ElementRecord, byId: ReadonlyMap<string, ElementRecord>): ElementRecord | undefined {
  let lane: ElementRecord | undefined;
  for (let parent = byId.get(record.parent ?? ''); parent; parent = byId.get(parent.parent ?? '')) {
    if (isExpandable(parent.type)) return parent;
    if (!lane && (parent.type === BPMN.Lane || parent.type === BPMN.Participant)) lane = parent;
  }
  return lane;
}

/** The delay of the timer `element` waits on, the text of its `timeDuration`. */
function timerDelay(element: Element): string | undefined {
  const definitions = Array.isArray(element.eventDefinitions) ? element.eventDefinitions : [];
  const timer = definitions.find((definition) => isElement(definition) && definition.type === BPMN.TimerEventDefinition);
  const delay = isElement(timer) ? timer.timeDuration : undefined;
  const text = isElement(delay) ? delay.body : delay;
  return typeof text === 'string' && text.trim() ? text.trim() : undefined;
}

/** How long `element` lasts, as written: its `duration`, else a timer's delay. */
export function durationOf(model: StudyModel, element: Element): string | undefined {
  return readTimingAttrs(model, element).duration;
}

function readTimingAttrs(model: StudyModel, element: Element): TimingAttrs {
  const out: TimingAttrs = {};
  for (const k of ATTR_NAMES) {
    const value = model.attributeOrDefault(element, k);
    if (typeof value === 'string' && value.trim()) out[k] = value.trim();
  }
  // A timer event lasts its delay: the file writes it once, on the timer.
  const delay = timerDelay(element);
  if (!out.duration && delay) out.duration = delay;
  return out;
}

const UNIT_MINUTES: [RegExp, number][] = [
  [/(\d+(?:\.\d+)?)\s*(?:w|wk|wks|week|weeks)\b/, 7 * 24 * 60],
  [/(\d+(?:\.\d+)?)\s*(?:d|day|days)\b/, 24 * 60],
  [/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/, 60],
  [/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/, 1],
  [/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/, 1 / 60],
];

/** A length as minutes: a bare number, ISO 8601 (`PT1H30M`), or words (`2 h 30 min`, `1 week`). */
export function parseDurationMin(raw: string): number | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(s)) return parseFloat(s);

  // ISO 8601: PT1H30M, PT45M, P1D
  const iso = s.match(/^p(?:(\d+(?:\.\d+)?)w)?(?:(\d+(?:\.\d+)?)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?$/i);
  if (iso && iso[0] !== 'p' && iso[0] !== 'pt') {
    let mins = 0;
    if (iso[1]) mins += parseFloat(iso[1]) * 7 * 24 * 60;
    if (iso[2]) mins += parseFloat(iso[2]) * 24 * 60;
    if (iso[3]) mins += parseFloat(iso[3]) * 60;
    if (iso[4]) mins += parseFloat(iso[4]);
    if (iso[5]) mins += parseFloat(iso[5]) / 60;
    if (mins > 0) return mins;
  }

  let mins = 0;
  let matched = false;
  for (const [pattern, factor] of UNIT_MINUTES) {
    const hit = s.match(pattern);
    if (hit) {
      mins += parseFloat(hit[1]) * factor;
      matched = true;
    }
  }
  return matched ? mins : undefined;
}

const DATE_LIKE = /^\d{4}-\d{2}(?:-\d{2})?(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/;

function parseOnsetMin(raw: string, anchor: number): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;

  // T0, T0+30min, T+1h, T0-15min
  const rel = s.toLowerCase().match(/^t[\d.]*\s*([+-])?\s*(.+)$/);
  if (rel) {
    const offset = parseDurationMin(rel[2]);
    if (offset !== undefined) return rel[1] === '-' ? -offset : offset;
  }

  if (DATE_LIKE.test(s)) {
    const parsed = Date.parse(s);
    if (!Number.isNaN(parsed)) return (parsed - anchor) / 60_000;
  }

  return parseDurationMin(s);
}

function parseProgressPct(raw: string): number | undefined {
  const s = raw.trim().toLowerCase();
  if (s === 'done' || s === 'complete' || s === 'completed') return 100;
  if (s === 'blocked' || s === 'todo' || s === 'pending') return 0;
  if (s === 'in-progress' || s === 'in progress' || s === 'wip') return 50;
  const num = s.match(/^(\d+(?:\.\d+)?)\s*%?$/);
  if (num) return Math.min(100, Math.max(0, parseFloat(num[1])));
  return undefined;
}

/** The progress a checklist implies when the element states none: ticked task items over all task items. */
function checklistProgress(model: StudyModel, element: Element): { pct: number; label: string; text: string } | undefined {
  const text = model.attributeOrDefault(element, 'checklist');
  if (typeof text !== 'string') return undefined;
  let total = 0;
  let checked = 0;
  for (const line of parseChecklistLines(text)) {
    if (line.kind !== 'task') continue;
    total += 1;
    if (line.checked) checked += 1;
  }
  return total > 0 ? { pct: (100 * checked) / total, label: t('{checked} of {total} items', { checked, total }), text: `${checked}/${total}` } : undefined;
}

/**
 * The row for `record`, whose element `model` holds, or null when it schedules nothing; `always` gives a container
 * one for the rows inside it. `external`: its caption sits beside it.
 */
function buildScheduleRow(record: ElementRecord, model: StudyModel, anchor: number, external: boolean, always = false): Row | null {
  const element = model.get(record.id) ?? { type: record.type, id: record.id };
  const attrs = readTimingAttrs(model, element);
  if (!always && !ATTR_NAMES.some((k) => attrs[k] !== undefined)) return null;
  const checklist = attrs.progress ? undefined : checklistProgress(model, element);
  const progressPct = attrs.progress ? parseProgressPct(attrs.progress) : checklist?.pct;
  return {
    id: record.id,
    // A view, like the canvas: `{reached}` in a name shows the last run's value.
    label: resolvePlaceholdersIn(model, (typeof element.name === 'string' && element.name) || record.id || '(unnamed)', record.id),
    type: record.type,
    fill: record.fill,
    stroke: record.stroke,
    font: record.font,
    external,
    after: [],
    ...attrs,
    onsetMin: attrs.onset ? parseOnsetMin(attrs.onset, anchor) : undefined,
    durationMin: attrs.duration ? parseDurationMin(attrs.duration) : undefined,
    progress: attrs.progress ?? checklist?.label,
    progressPct,
    progressText: checklist?.text ?? (progressPct === undefined ? undefined : `${Math.round(progressPct)}%`),
  };
}

/** The flows a row waits on: from the step before it, or from the pool or step whose message starts it. */
const WAITS_ON: ReadonlySet<string> = new Set([BPMN.SequenceFlow, BPMN.MessageFlow]);

/** The scheduled elements upstream along those flows, looking through unscheduled ones (a gateway, an event). */
function predecessorsOf(record: ElementRecord, scheduled: Set<string>, byId: ReadonlyMap<string, ElementRecord>): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const stack: ElementRecord[] = [record];
  while (stack.length > 0) {
    for (const flowId of stack.pop()!.incoming ?? []) {
      const flow = byId.get(flowId);
      const source = byId.get(flow?.source ?? '');
      if (!flow || !WAITS_ON.has(flow.type) || !source || seen.has(source.id)) continue;
      seen.add(source.id);
      if (scheduled.has(source.id)) found.push(source.id);
      else stack.push(source);
    }
  }
  return found;
}

/**
 * An onset for every row that states none but waits on rows that have one: the latest end among them, so steps follow
 * one another along the flow (a rest after the sessions, a return after the rest). A container's onset is summarized
 * from its children, so only rows with no rows inside them are placed here. Placed rows place the rows after them in
 * turn, in passes until nothing moves; a loop in the flow is cut off after as many passes as there are rows.
 */
function inferOnsets(rows: ReadonlyMap<string, Row>): void {
  const containers = new Set([...rows.values()].map((row) => row.parent));
  for (let pass = 0, moved = true; moved && pass < rows.size; pass++) {
    moved = false;
    for (const row of rows.values()) {
      if (containers.has(row.id) || (row.onsetMin !== undefined && !row.onsetInferred)) continue;
      const ends = row.after
        .map((id) => rows.get(id))
        .filter((before): before is Row => before?.onsetMin !== undefined)
        .map((before) => before.onsetMin! + (before.durationMin ?? 0));
      if (ends.length === 0) continue;
      const onset = Math.max(...ends);
      if (onset === row.onsetMin) continue;
      row.onsetMin = onset;
      row.onsetInferred = true;
      moved = true;
    }
  }
}

/** A group's onset, span and progress from its children's, for what it does not state itself. */
function summarize(group: Row, children: Row[]): void {
  const onsets = children.map((r) => r.onsetMin).filter((v): v is number => v !== undefined);
  const ends = children.map((r) => (r.onsetMin !== undefined ? r.onsetMin + (r.durationMin ?? 0) : undefined)).filter((v): v is number => v !== undefined);
  if (group.onsetMin === undefined && onsets.length > 0) group.onsetMin = Math.min(...onsets);
  if (group.durationMin === undefined && group.onsetMin !== undefined && ends.length > 0) group.durationMin = Math.max(...ends) - group.onsetMin;
  const pcts = children.map((r) => r.progressPct).filter((v): v is number => v !== undefined);
  if (group.progressPct === undefined && pcts.length > 0) {
    // ponytail: the plain mean over the children; weight by duration if a long step should count for more.
    group.progressPct = pcts.reduce((a, b) => a + b, 0) / pcts.length;
    group.progress = `${Math.round(group.progressPct)}% over ${pcts.length} item${pcts.length === 1 ? '' : 's'}`;
    group.progressText = `${Math.round(group.progressPct)}%`;
  }
}

/**
 * One row per element carrying a timing attribute, and one per container (sub-process, lane, pool) holding
 * any, in tree order: a container's rows follow it. Onsets are relative to a single shared anchor; a row that states
 * none starts where the rows it waits on end.
 */
/** The steps a person spends time in (tasks, called processes, choreography tasks) that state no length yet. */
export function unscheduledSteps(modeler: Pick<Editor, 'study'>): string[] {
  const { model } = modeler.study;
  return modeler.study.list({ kind: 'node' }).filter((record) => {
    const element = model.get(record.id);
    const step = element && [BPMN.Task, BPMN.CallActivity, BPMN.ChoreographyTask].some((type) => model.isA(element, type));
    return step && !model.attribute(element, 'duration');
  }).map((record) => record.id);
}

export function collectScheduleRows(modeler: Pick<Editor, 'study'>): Row[] {
  const { study } = modeler;
  const records = study.list();
  const { model } = study;
  const byId = new Map(records.map((record) => [record.id, record]));
  const captioned = new Set(study.list({ kind: 'label' }).map((label) => label.owner));
  const rows = new Map<string, Row>();
  const anchor = Date.now();
  const add = (record: ElementRecord, always: boolean): Row | null => {
    const row = rows.get(record.id)
      ?? buildScheduleRow(record, model, anchor, captioned.has(record.id), always);
    if (!row) return null;
    // The enclosing container (and its own) is a row too, so this one has a parent to fold under.
    const container = groupOf(record, byId);
    const parent = container && (rows.get(container.id) ?? add(container, true));
    if (parent) row.parent = parent.id;
    rows.set(row.id, row);
    return row;
  };
  records.forEach((record) => add(record, false));
  for (const row of rows.values()) row.after = predecessorsOf(byId.get(row.id)!, new Set(rows.keys()), byId);
  inferOnsets(rows);

  const childrenOf = new Map<string | undefined, Row[]>();
  for (const row of rows.values()) childrenOf.set(row.parent, [...(childrenOf.get(row.parent) ?? []), row]);
  // Depth first, children summarized before their parent reads them.
  const ordered: Row[] = [];
  const walk = (parent: string | undefined) => {
    for (const row of childrenOf.get(parent) ?? []) {
      ordered.push(row);
      const children = childrenOf.get(row.id);
      if (children) {
        row.group = true;
        walk(row.id);
        summarize(row, children);
      }
    }
  };
  walk(undefined);
  return ordered;
}

/** A tick's label: minutes since T0, in the largest unit that divides it. */
export function tickLabel(min: number): string {
  if (min === 0) return 'T0';
  const sign = min < 0 ? '-' : '+';
  const abs = Math.abs(min);
  if (abs % 10080 === 0) return `${sign}${abs / 10080} w`;
  if (abs % 1440 === 0) return `${sign}${abs / 1440} d`;
  if (abs % 60 === 0) return `${sign}${abs / 60} h`;
  return `${sign}${abs} min`;
}
