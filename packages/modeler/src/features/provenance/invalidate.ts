import type { Study } from '@canvas/index.ts';
import { PROV } from '@core/constants';
import { isElement, type Element, type Value } from '@core/model/index';
import { trailTimestamp } from '@modeler/app/provenance/trail';
import { voids } from '@modeler/features/provenance/records';

const FIELDS = ['action', 'when', 'who', 'with', 'what', 'run', 'seed', 'note'] as const;

/** Whether `value` is the same record as `entry`, as another revision of the study holds it. */
function sameRecord(value: Value, entry: Element): value is Element {
  return isElement(value) && value.type === PROV.Activity && FIELDS.every((field) => String(value[field] ?? '') === String(entry[field] ?? ''));
}

/** Appends an `invalidated` marker for `entry` to element `id`; false when the entry is gone or already voided. */
export function invalidateRecord(study: Study, id: string, entry: Element, by: { who?: string; with?: string } = {}): boolean {
  let marked = false;
  const result = study.revise(id, (element) => {
    const values: Value[] = Array.isArray(element.extensionElements) ? element.extensionElements : [];
    if (!values.some((value) => sameRecord(value, entry))) return;
    const record = { when: (entry.when as string) || undefined, run: (entry.run as string) || undefined };
    if (values.some((value) => isElement(value) && value.type === PROV.Activity && value.action === 'invalidated' && voids(value as { what?: string; run?: string }, record))) return;

    const stamp: Element = { type: PROV.Activity, action: 'invalidated', when: trailTimestamp() };
    if (record.when) stamp.what = record.when;
    if (record.run) stamp.run = record.run;
    if (by.who) stamp.who = by.who;
    if (by.with) stamp.with = by.with;
    element.extensionElements = [...values, stamp];
    marked = true;
  });
  return marked && result.ok;
}
