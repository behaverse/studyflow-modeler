/** Closing remembers the last view, which the composer's toggle opens again. */

import { cell, useCell } from '@modeler/app/cell';
import type { CommandContext } from '@modeler/app/commands/table';
import type { View } from '@modeler/app/feature';
import { featureViews } from '@modeler/app/features';

type State = { open: string | null; last?: string; scope?: string };

const state = cell<State>({ open: null });

export function viewsOffered(context: CommandContext): View[] {
  return featureViews().filter((view) => view.when?.(context) ?? true);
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

export function clearViewScope(): void {
  state.set({ ...state.get(), scope: undefined });
}

export function useViews(): State {
  return useCell(state);
}
