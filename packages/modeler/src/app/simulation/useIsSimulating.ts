import { useSyncExternalStore } from 'react';
import type { Editor } from '@modeler/app/editor/port';

/** Whether the simulation is on, as it starts and stops. */
export function useIsSimulating(modeler: Editor): boolean {
  return useSyncExternalStore(modeler.simulation.subscribe, modeler.simulation.isActive);
}

/** Whether the simulation is held where it is, as it pauses and resumes. */
export function useIsSimulationPaused(modeler: Editor): boolean {
  return useSyncExternalStore(modeler.simulation.subscribe, modeler.simulation.isPaused);
}
