/** Whether the inspector is open, kept in Settings so it stays as the person left it; closed by default. */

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

/** Unfolded sections by category name, kept in Settings so each stays as left whichever element is shown. */
export function useOpenSections(): readonly string[] {
  return useSyncExternalStore(subscribeSettings, open, open);
}

export function foldSection(name: string, unfolded: boolean): void {
  const others = open().filter((other) => other !== name);
  setSettings({ inspectorOpen: unfolded ? [...others, name] : others });
}

/** The inspector's width over the canvas, 0 while closed, which a plugin's view beside it keeps clear of. */
const width = cell(0);

export function publishInspectorWidth(next: number): void {
  width.set(next);
}

export function useInspectorWidth(): number {
  return useCell(width);
}
