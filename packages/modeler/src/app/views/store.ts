/**
 * Which view the views dialog shows, if any (`app/views/ViewsDialog.tsx`): the schedule, the checklists, the provenance,
 * the manuscript's figure, the reporting documents. One at a time, a tab each; closing it remembers the last, which the
 * composer's toggle opens again. A provenance opened on an element (the `p` key) shows only its records until the
 * filter is cleared.
 */

import { cell, useCell } from '@modeler/app/cell';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

export type ViewId = 'schedule' | 'checklist' | 'provenance' | 'manuscript' | 'reporting';

/** The views, as the dialog's tabs and the command palette's Show commands (`app/commands/table.ts`) name them. */
export const VIEWS: readonly { id: ViewId; label: string; icon: string; keywords: string }[] = [
  { id: 'schedule', label: t('Schedule'), icon: ICONS.schedule, keywords: 'timeline gantt durations' },
  { id: 'checklist', label: t('Checklist'), icon: ICONS.checkbox, keywords: 'todo tasks review' },
  { id: 'provenance', label: t('Provenance'), icon: ICONS.history, keywords: 'runs history record' },
  { id: 'manuscript', label: t('Manuscript'), icon: ICONS.manuscript, keywords: 'figure svg png tiff drawio paper export' },
  // Offered only while a skill in use draws a reporting document (`app/commands/table.ts`, `app/views/ViewsDialog.tsx`).
  { id: 'reporting', label: t('Reporting'), icon: ICONS.reporting, keywords: 'guideline consort spirit diagram' },
];

type State = { open: ViewId | null; last: ViewId; scope?: string };

const state = cell<State>({ open: null, last: 'schedule' });

/** Open `id`; `scope` filters a provenance to one element's records. */
export function openView(id: ViewId, scope?: string): void {
  state.set({ ...state.get(), open: id, last: id, scope });
}

export function closeView(): void {
  state.set({ ...state.get(), open: null, scope: undefined });
}

/** The composer's toggle: the last view, or none. */
export function toggleViews(): void {
  const { open, last } = state.get();
  if (open) closeView();
  else openView(last);
}

/** The provenance filter let go: every record shows again. */
export function clearViewScope(): void {
  state.set({ ...state.get(), scope: undefined });
}

export function useViews(): State {
  return useCell(state);
}
