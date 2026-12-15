import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';
import { CommandPalette, type CommandPaletteHandle } from '@modeler/app/commandPalette/CommandPalette';

const PaletteContext = createContext<{ openPalette: () => void }>({ openPalette: () => {} });

export const usePalette = () => useContext(PaletteContext);

export function PaletteProvider({ children }: { children: ReactNode }) {
  const ref = useRef<CommandPaletteHandle>(null);
  const value = useMemo(() => ({ openPalette: () => ref.current?.open() }), []);

  return (
    <PaletteContext.Provider value={value}>
      {children}
      <CommandPalette ref={ref} />
    </PaletteContext.Provider>
  );
}
