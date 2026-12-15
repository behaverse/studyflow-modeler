import { useContext } from 'react';
import { ModelerContext } from '@modeler/app/contexts';
import type { Editor } from '@modeler/app/editor/port';

export function useModeler(): Editor {
  const modeler = useContext(ModelerContext);
  if (!modeler) throw new Error('useModeler: no editor (a view rendered outside App?)');
  return modeler;
}
