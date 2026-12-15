import type { ChangedIds, ElementRecord, Study } from '@canvas/index.ts';
import { toLocalName } from '@core/naming';
import type { ReviewChange } from '@modeler/app/review/store';

function named(record: ElementRecord | undefined, id: string): Pick<ReviewChange, 'label' | 'type'> {
  return { label: record?.name?.trim() || id, type: toLocalName(record?.extension ?? record?.type ?? '') };
}

/** Attributes by name, and `drawing` when it moved or was reshaped. */
function whatChanged(id: string, before: Study, after: Study): string[] {
  const values = (study: Study): Map<string, string> =>
    new Map((study.attributes(id) ?? []).map((attribute) => [attribute.name, JSON.stringify(attribute.value ?? null)]));
  const was = values(before);
  const is = values(after);
  const what = [...new Set([...was.keys(), ...is.keys()])].filter((name) => was.get(name) !== is.get(name));
  const drawing = (study: Study): string => {
    const record = study.get(id);
    return JSON.stringify([record?.bounds ?? null, record?.waypoints ?? null]);
  };
  return drawing(before) === drawing(after) ? what : [...what, 'drawing'];
}

/** `ids` is the study's answer to `adopt`; what went is read from `before`, the rest from `after`. */
export function describeChanges(ids: ChangedIds, before: Study, after: Study): ReviewChange[] {
  return [
    ...ids.added.map((id): ReviewChange => ({ id, kind: 'added', ...named(after.get(id), id), what: [] })),
    ...ids.changed.map((id): ReviewChange => ({ id, kind: 'changed', ...named(after.get(id), id), what: whatChanged(id, before, after) })),
    ...ids.removed.map((id): ReviewChange => ({ id, kind: 'removed', ...named(before.get(id), id), what: [] })),
  ];
}
