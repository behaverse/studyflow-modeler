/**
 * Which view the drawer under the canvas shows, if any (`views/Drawer.tsx`): the schedule, the checklists, the
 * provenance. One at a time; closing it remembers the last, which the composer's toggle opens again. Maximized, the
 * drawer stands as a dialog over the app. A provenance opened on an element (the `p` key) shows only its records until
 * the filter is cleared.
 */

import { cell, useCell } from '@modeler/app/cell';
import { ICONS } from '@modeler/icons';
import { t } from '@modeler/i18n';

export type ViewId = 'schedule' | 'checklist' | 'provenance';

/** The views, as the drawer's tabs and the command palette's Show commands (`commands/table.ts`) name them. */
export const VIEWS: readonly { id: ViewId; label: string; icon: string; keywords: string }[] = [
  { id: 'schedule', label: t('Schedule'), icon: ICONS.schedule, keywords: 'timeline gantt durations' },
  { id: 'checklist', label: t('Checklist'), icon: ICONS.checkbox, keywords: 'todo tasks review' },
  { id: 'provenance', label: t('Provenance'), icon: ICONS.history, keywords: 'runs history record' },
];

type State = { open: ViewId | null; last: ViewId; maximized: boolean; scope?: string };

const state = cell<State>({ open: null, last: 'schedule', maximized: false });

/** Open `id`; `scope` filters a provenance to one element's records. */
export function openView(id: ViewId, scope?: string): void {
  state.set({ ...state.get(), open: id, last: id, scope });
}

/** The drawer as a dialog over the app, or back under the canvas. */
export function maximizeViews(maximized: boolean): void {
  state.set({ ...state.get(), maximized });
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
