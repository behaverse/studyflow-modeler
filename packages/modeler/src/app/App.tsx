import { Suspense, useEffect, useState } from 'react';
import { useShownCanvasView } from '@modeler/app/canvasView';
import { Modeler } from '@modeler/app/Modeler';
import { ModelerContext, SettingsViewContext } from '@modeler/app/contexts';
import { useMode } from '@modeler/app/mode';
import { DialogHost, DialogProvider } from '@modeler/app/Dialogs';
import { NavBar } from '@modeler/app/navbar/NavBar';
import { Composer } from '@modeler/app/composer/Composer';
import { PaletteProvider } from '@modeler/app/commandPalette/PaletteProvider';
import { Notices } from '@modeler/app/Notices';
import { Slot, slotFilled } from '@modeler/app/Slot';
import { SettingsView } from '@modeler/app/settings/SettingsView';
import { ViewsDialog } from '@modeler/app/views/ViewsDialog';
import type { Editor } from '@modeler/app/editor/port';

/** The app around `editor`, the one `boot` made before the page rendered this. */
export function App({ editor: modeler }: { editor: Editor }) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // A plugin's view stands in for the canvas while editing (`CanvasView`).
  const canvasView = useShownCanvasView();
  // A version written into the linked file elsewhere waits for the user over everything else (`app/mode.ts`).
  const mode = useMode(modeler);

  // The editor fitted its first diagram before the app drew its chrome over the canvas: fit it again, clear of it.
  useEffect(() => {
    modeler.canvas.zoom('fit');
  }, [modeler]);

  return (
    <ModelerContext.Provider value={modeler}>
      <SettingsViewContext.Provider value={{ openSettings: () => setIsSettingsOpen(true) }}>
      <DialogProvider>
        <div className={`App flex flex-col h-screen${mode === 'edit' ? '' : ` ${mode}-active`}${canvasView && mode === 'edit' ? ' canvas-view-active' : ''}`} data-testid="modeler-app">
          <div data-testid="modeler-ready" aria-hidden="true" className="hidden" />
          {/* One command palette, which the composer opens (and `/` or ⌘K); the selection's commands are in it by name. */}
          <PaletteProvider>
            <NavBar />
            <Composer />
            {mode === 'edit' && canvasView && <Suspense fallback={null}><canvasView.View /></Suspense>}
          </PaletteProvider>
          <div className="w-full h-full">
            <div className="flex flex-row h-full overflow-hidden relative">
              <Slot name="left" />
              <Modeler />
            </div>
          </div>
          {/* The right edge, the inspector's. A replay is read-only: its minimap, over the composer, stands in for it. */}
          {mode !== 'replay' && slotFilled('right') && (
            <div className="studyflow-inspector" data-testid="inspector-shell">
              <Slot name="right" />
            </div>
          )}
          {/* The views of the study, a tab each in one dialog: the schedule, the checklists, the provenance, the figure. */}
          {mode === 'edit' && <ViewsDialog />}
          {/* Over the canvas: the tools' popup menus (the Add panel, Change Element, Style) and the selection's own
              commands beside it, the context pad, each standing down where it does not apply. */}
          <Slot name="canvas" />
          <DialogHost />
          {isSettingsOpen && <SettingsView onClose={() => setIsSettingsOpen(false)} />}
          <Notices />
        </div>
      </DialogProvider>
      </SettingsViewContext.Provider>
    </ModelerContext.Provider>
  );
}
