/**
 * Which view the views dialog shows, if any (`app/views/ViewsDialog.tsx`): the features give the views (`views`), the
 * schedule, the checklists, the provenance, the manuscript's figure and the reporting documents among them. One at a
 * time, a tab each; closing it remembers the last, which the composer's toggle opens again. A provenance opened on an
 * element (the `p` key) shows only its records until the filter is cleared.
 */

import { cell, useCell } from '@modeler/app/cell';
import type { CommandContext } from '@modeler/app/commands/table';
import type { View } from '@modeler/app/feature';
import { contributions } from '@modeler/app/features';

type State = { open: string | null; last?: string; scope?: string };

const state = cell<State>({ open: null });

/** The views the features that are on give, as they stand now: a view whose `when` does not hold is left out. */
export function viewsOffered(context: CommandContext): View[] {
  return contributions('views').filter((view) => view.when?.(context) ?? true);
}

/** Open `id`; `scope` filters a provenance to one element's records. */
export function openView(id: string, scope?: string): void {
  state.set({ ...state.get(), open: id, last: id, scope });
}

export function closeView(): void {
  state.set({ ...state.get(), open: null, scope: undefined });
}

/** The composer's toggle: the last view while it is still offered, else the first, or none. */
export function toggleViews(offered: readonly View[]): void {
  const { open, last } = state.get();
  if (open) closeView();
  else {
    const next = offered.find((view) => view.id === last) ?? offered[0];
    if (next) openView(next.id);
  }
}

/** The provenance filter let go: every record shows again. */
export function clearViewScope(): void {
  state.set({ ...state.get(), scope: undefined });
}

export function useViews(): State {
  return useCell(state);
}
