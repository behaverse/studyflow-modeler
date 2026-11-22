import { createContext } from 'react';
import type { Editor } from '@modeler/app/editor/port';

const noop = () => {};

/** The editor the app was rendered with (`app/boot.ts`); read through `useModeler`. */
export const ModelerContext = createContext<Editor | undefined>(undefined);

export const SettingsViewContext = createContext<{
  openSettings: () => void;
}>({ openSettings: noop });
