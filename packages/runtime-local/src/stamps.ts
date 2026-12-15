/* `prov:Activity` entries on the study's elements (plugins/studyflow/prov.moddle.yaml), which the next run reads back as
 * its records. */
import { PROV } from '@core/constants';
import { isElement, type Element } from '@core/model/index';

/** The fields of a record, in the order they are written. */
export const TIMELINE_FIELDS = ['action', 'when', 'who', 'with', 'what', 'run', 'seed', 'allocationSeed', 'plan', 'clock', 'commit', 'note'] as const;

export type Stamp = Partial<Record<(typeof TIMELINE_FIELDS)[number], string | number | undefined>>;

/** `what` is what it decided; `commit` holds the step as it ran. */
export type ElementRecord = { run: string; when: string; what?: string; commit?: string };

/** As git writes an author; `email` may be empty. */
export type Author = { name: string; email: string };

/** Takes apart `Name <email>` or a name alone, as git and a record's `who` write it. */
export function signed(text: string): Author {
  const match = /^(.*?)\s*<([^<>]*)>\s*$/.exec(text);
  return { name: (match ? match[1] : text).trim(), email: match ? match[2].trim() : '' };
}

export function authorOf(given: string): Author {
  const author = signed(given);
  if (!author.name || /[<>]/.test(author.name)) throw new Error(`--author wants 'Name <email>' or a name alone, got '${given}'`);
  return author;
}

/** As a record's `who` and `Prov-Who` name them. */
export const signature = ({ name, email }: Author): string => (email ? `${name} <${email}>` : name);

const activitiesOf = (element: Element): Element[] =>
  (Array.isArray(element.extensionElements) ? element.extensionElements : []).filter((value): value is Element => isElement(value) && value.type === PROV.Activity);

const text = (value: unknown): string | undefined => (value === undefined || value === null ? undefined : String(value));

/** An element's `executed` entries in document (chronological) order, and its `invalidated` markers. */
function timelineOf(element: Element): { executed: ElementRecord[]; markers: { run?: string; what?: string }[] } {
  const executed: ElementRecord[] = [];
  const markers: { run?: string; what?: string }[] = [];
  for (const entry of activitiesOf(element)) {
    if (entry.action === 'executed' && entry.run) executed.push({ run: text(entry.run)!, when: text(entry.when)!, what: text(entry.what), commit: text(entry.commit) });
    else if (entry.action === 'invalidated') markers.push({ run: text(entry.run), what: text(entry.what) });
  }
  return { executed, markers };
}

/** The newest `executed` entry, unless a marker voids it: by its `when` (the marker's `what`), or, lacking a `what`, by
 * run. Older entries never stand. */
export function elementRecords(elements: Iterable<Element>): Map<string, ElementRecord> {
  const records = new Map<string, ElementRecord>();
  for (const element of elements) {
    const { executed, markers } = timelineOf(element);
    const newest = executed.at(-1);
    if (!newest) continue;
    const voided = markers.some(({ run, what }) => (what ? what === newest.when : !run || run === newest.run));
    if (!voided && element.id) records.set(element.id, newest);
  }
  return records;
}

/** Only a marker naming the newest record's `when` branches; one without a `what` re-runs its step in place. */
export function invalidatedElements(elements: Iterable<Element>): string[] {
  const marked: string[] = [];
  for (const element of elements) {
    const { executed, markers } = timelineOf(element);
    const newest = executed.at(-1)?.when;
    if (newest && element.id && markers.some(({ what }) => what && what === newest)) marked.push(element.id);
  }
  return marked;
}

/** Drops the entries of the action `replace` names first; `invalidated` markers are history, never deleted. */
export function stampElement(element: Element, stamp: Stamp, replace?: string): void {
  const values = Array.isArray(element.extensionElements) ? element.extensionElements : (element.extensionElements = []);
  if (replace) {
    for (let i = values.length - 1; i >= 0; i -= 1) {
      const value = values[i];
      if (isElement(value) && value.type === PROV.Activity && value.action === replace) values.splice(i, 1);
    }
  }
  values.push({ type: PROV.Activity, ...Object.fromEntries(TIMELINE_FIELDS.flatMap((name) => (stamp[name] ? [[name, stamp[name]]] : []))) });
}
