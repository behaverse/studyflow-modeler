import { PROV } from '@core/constants';
import type { StudyModel } from '@core/model/index';
import type { Editor } from '@modeler/app/editor/port';

export type TrailStamp = {
  action: string;
  when: string;
  who?: string;
  with?: string;
  what?: string;
  run?: string;
  seed?: string | number;
  note?: string;
};

/** One record of the study's own, on its root: the fields of `prov:Activity`. */
export type TrailRecord = TrailStamp;

const RECORD_FIELDS = ['action', 'when', 'who', 'with', 'what', 'run', 'seed', 'note'] as const;

function toRecord(source: TrailStamp): TrailRecord {
  const record: Record<string, any> = {};
  for (const field of RECORD_FIELDS) {
    let value = source[field];
    if (value == null || value === '') continue;
    if (field === 'seed' && typeof value === 'string' && /^-?\d+$/.test(value)) value = Number(value);
    record[field] = value;
  }
  return record as TrailRecord;
}

/** Oldest first: the runs' and the modeler's. */
export function readTrail(model: StudyModel): TrailRecord[] {
  const root = model.primaryRoot();
  return (root ? model.entries(root) : []).filter((entry) => entry.type === PROV.Activity) as unknown as TrailRecord[];
}

/** ISO 8601 at second precision, in this machine's timezone. */
export function trailTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

export function appendTrailEntry(model: StudyModel, stamp: TrailStamp): TrailRecord | undefined {
  const root = model.primaryRoot();
  if (!root) return undefined;
  const record = toRecord(stamp);
  root.extensionElements = [...(Array.isArray(root.extensionElements) ? root.extensionElements : []), { type: PROV.Activity, ...record }];
  return record;
}

/** `created` on a study with no trail, `modified` when edited since the last stamp; an open re-anchors it, so an unedited reopen gets none. */
export function stampTrailForExport(
  modeler: Editor,
  identity: { who?: string; tool: string },
): TrailRecord | undefined {
  const { revision } = modeler.study;
  const trail = readTrail(modeler.study.model);
  const edited = revision !== modeler.link.stampedRevision;
  if (trail.length > 0 && !edited) return undefined;

  // Amending the last undo step means a save adds no step: undo takes the stamp back with its edit.
  let entry: TrailRecord | undefined;
  modeler.study.amend(modeler.study.root.id, (_root, model) => {
    entry = appendTrailEntry(model, {
      action: trail.length === 0 ? 'created' : 'modified',
      when: trailTimestamp(),
      who: identity.who,
      with: identity.tool,
    });
  });
  // The stamp is itself a commit: the baseline is the revision after it, so it never counts as an edit.
  if (entry) modeler.link.set({ stampedRevision: modeler.study.revision });
  // Nor is it a change to save, except into a linked file, which lacks it.
  if (!modeler.link.get().file) modeler.link.carry(revision);
  return entry;
}
