import { createContext } from 'react';
import type { Editor } from '@modeler/app/editor/port';

const noop = () => {};

/** The editor the app was rendered with (`app/boot.ts`); read through `useModeler`. */
export const ModelerContext = createContext<Editor | undefined>(undefined);

export const SettingsViewContext = createContext<{
  openSettings: () => void;
}>({ openSettings: noop });

/** What the app is doing: editing, simulating, or replaying the provenance trail, which wins over a simulation. */
export type AppMode = 'edit' | 'simulation' | 'replay' | 'review';

/**
 * The app's mode, and the way into and out of a replay, where the inspector yields to the replay panel and the canvas
 * animates the trail. The canvas frame, the nav bar and the panels all follow `mode`.
 */
export const ModeContext = createContext<{ mode: AppMode; openReplay: () => void; exitReplay: () => void }>({
  mode: 'edit',
  openReplay: noop,
  exitReplay: noop,
});
