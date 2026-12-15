import { useSyncExternalStore } from 'react';
import type { Editor } from '@modeler/app/editor/port';

export function useIsSimulating(modeler: Editor): boolean {
  return useSyncExternalStore(modeler.simulation.subscribe, modeler.simulation.isActive);
}

export function useIsSimulationPaused(modeler: Editor): boolean {
  return useSyncExternalStore(modeler.simulation.subscribe, modeler.simulation.isPaused);
}
