/** Pinned tools: Add panel entries by id, in pin order, kept with each viewer's Settings. */

import { useSyncExternalStore } from 'react';
import { getSettings, setSettings, subscribeSettings } from '@modeler/app/settings/store';

const pinnedIds = (): readonly string[] => getSettings().pinnedTools;

export function usePinned(): readonly string[] {
  return useSyncExternalStore(subscribeSettings, pinnedIds, pinnedIds);
}

export function togglePin(id: string): void {
  const pinned = getSettings().pinnedTools;
  setSettings({ pinnedTools: pinned.includes(id) ? pinned.filter((other) => other !== id) : [...pinned, id] });
}
