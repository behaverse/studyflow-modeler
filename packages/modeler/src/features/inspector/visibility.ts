/**
 * Whether the inspector is open, kept with the Settings so it stays as the person left it. Closed (the default), a
 * selected step shows the inline inspector on the canvas (`InlineInspector.tsx`), whose All Properties opens this one.
 */

import { useSyncExternalStore } from 'react';
import { cell, useCell } from '@modeler/app/cell';
import { getSettings, setSettings, subscribeSettings } from '@modeler/app/settings/store';

const shown = (): boolean => getSettings().showInspector;

export function useInspectorShown(): boolean {
  return useSyncExternalStore(subscribeSettings, shown, shown);
}

export function showInspector(show: boolean): void {
  setSettings({ showInspector: show });
}

const open = (): readonly string[] => getSettings().inspectorOpen;

/** The inspector's sections that are unfolded, by their category's name: kept with the Settings, so a section stays
 *  as it was left whatever element the inspector goes on to show. */
export function useOpenSections(): readonly string[] {
  return useSyncExternalStore(subscribeSettings, open, open);
}

export function foldSection(name: string, unfolded: boolean): void {
  const others = open().filter((other) => other !== name);
  setSettings({ inspectorOpen: unfolded ? [...others, name] : others });
}

/** How wide the inspector stands over the canvas, 0 while it is closed: what a panel beside it (a plugin's view) keeps clear of. */
const width = cell(0);

export function publishInspectorWidth(next: number): void {
  width.set(next);
}

export function useInspectorWidth(): number {
  return useCell(width);
}
