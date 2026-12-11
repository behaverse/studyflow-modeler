import { checklistItems, type ChecklistItem } from '@core/document';
import type { Element, StudyModel } from '@core/model/index';
import { resolvePlaceholdersIn } from '@core/model/state';
import type { ElementRecord } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { elementLabel, typeLabel } from '@modeler/app/elementLabel';

export type ElementGroup = {
  id: string;
  /** The element's name, else its type's. */
  label: string;
  /** Its type as a person reads it, beside a name; none beside a label that is the type already. */
  type?: string;
  items: ChecklistItem[];
};

function buildChecklistGroup(record: ElementRecord, model: StudyModel, element: Element | undefined): ElementGroup | null {
  const checklist = element && model.attribute(element, 'checklist');
  if (typeof checklist !== 'string' || !checklist.trim()) return null;
  const items = checklistItems(checklist);
  if (items.length === 0) return null;
  return {
    id: record.id,
    // A view, like the canvas: `{reached}` in a name shows the last run's value.
    label: resolvePlaceholdersIn(model, elementLabel(element!.name, record.extension ?? record.type), record.id),
    type: typeof element!.name === 'string' && element!.name.trim() ? typeLabel(record.extension ?? record.type) : undefined,
    items,
  };
}

/** One group per element carrying a `studyflow:checklist`, in the order the study lists them. */
export function collectChecklistGroups(modeler: Editor): ElementGroup[] {
  const { study } = modeler;
  const { model } = study;
  return study.list()
    .map((record) => buildChecklistGroup(record, model, model.get(record.id)))
    .filter((group): group is ElementGroup => group !== null);
}
