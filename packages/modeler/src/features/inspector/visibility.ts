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

/** How wide the inspector stands over the canvas, 0 while it is closed: what a panel beside it (a plugin's view) keeps clear of. */
const width = cell(0);

export function publishInspectorWidth(next: number): void {
  width.set(next);
}

export function useInspectorWidth(): number {
  return useCell(width);
}
