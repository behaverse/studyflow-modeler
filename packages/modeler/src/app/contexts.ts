import { createContext } from 'react';
import type { Editor } from '@modeler/app/editor/port';

const noop = () => {};

/** Read through `useModeler`. */
export const ModelerContext = createContext<Editor | undefined>(undefined);

export const SettingsViewContext = createContext<{
  openSettings: () => void;
}>({ openSettings: noop });
