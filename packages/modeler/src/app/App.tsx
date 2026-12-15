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

export function App({ editor: modeler }: { editor: Editor }) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // A plugin's view stands in for the canvas while editing (`CanvasView`).
  const canvasView = useShownCanvasView();
  const mode = useMode(modeler);

  // Fit again now that the chrome is drawn over the canvas.
  useEffect(() => {
    modeler.canvas.zoom('fit');
  }, [modeler]);

  return (
    <ModelerContext.Provider value={modeler}>
      <SettingsViewContext.Provider value={{ openSettings: () => setIsSettingsOpen(true) }}>
      <DialogProvider>
        <div className={`App flex flex-col h-screen${mode === 'edit' ? '' : ` ${mode}-active`}${canvasView && mode === 'edit' ? ' canvas-view-active' : ''}`} data-testid="modeler-app">
          <div data-testid="modeler-ready" aria-hidden="true" className="hidden" />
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
          {/* A replay is read-only: its minimap stands in for the inspector. */}
          {mode !== 'replay' && slotFilled('right') && (
            <div className="studyflow-inspector" data-testid="inspector-shell">
              <Slot name="right" />
            </div>
          )}
          {mode === 'edit' && <ViewsDialog />}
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
