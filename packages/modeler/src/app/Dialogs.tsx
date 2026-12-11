import { createContext, createElement, useCallback, useContext, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { useDiagramPicker } from '@modeler/app/open/openFile';
import { contributions } from '@modeler/app/features';
import { OpenDialog } from '@modeler/app/open/Open';
import { SaveDialog } from '@modeler/app/export/Save';

/** The app's dialogs, opened from the command palette, a key, or the nav bar's file card: the core's, Open and Save,
 * and those the features give (`dialogs`), the New Study dialog's start page (`new`) among them. The views have their own
 * (`app/views/ViewsDialog.tsx`), opened by `openView`. */
export type DialogId = string;

export type DialogProps = { isOpen: boolean; onClose: () => void; scopeId?: string; onBrowse?: () => void };

const OWN: Record<string, ComponentType<DialogProps>> = {
  open: OpenDialog,
  save: SaveDialog,
};

/** The dialog `id` names, the core's or one a feature that is on gives. */
function dialogOf(id: DialogId): ComponentType<DialogProps> | undefined {
  return OWN[id] ?? contributions('dialogs').find((dialog) => dialog.id === id)?.Dialog;
}

type ShownDialog = { id: DialogId; scopeId?: string };

const DialogContext = createContext<{
  dialog: ShownDialog | null;
  openDialog: (id: DialogId, scopeId?: string) => void;
  closeDialog: () => void;
}>({ dialog: null, openDialog: () => {}, closeDialog: () => {} });

export const useDialogs = () => useContext(DialogContext);

/** Which dialog is open, for everything inside to read and change. One shows at a time. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<ShownDialog | null>(null);
  const openDialog = useCallback((id: DialogId, scopeId?: string) => setDialog({ id, scopeId }), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  const value = useMemo(() => ({ dialog, openDialog, closeDialog }), [dialog, openDialog, closeDialog]);
  return <DialogContext.Provider value={value}>{children}</DialogContext.Provider>;
}

/**
 * The open dialog, and the hidden file input a pick falls back to where the browser has no picker. The input stays
 * mounted: the CLI and the e2e specs drive it (`open-file-input`).
 */
export function DialogHost() {
  const modeler = useModeler();
  const { dialog, closeDialog } = useDialogs();
  // The pick may have been started from the Open dialog, which has nothing left to say once a file opens.
  const diagramPicker = useDiagramPicker(modeler, closeDialog);

  return (
    <>
      {/* Only the open dialog is mounted: mounting them all runs every dialog's hooks on boot. */}
      {dialog && dialogOf(dialog.id) && createElement(dialogOf(dialog.id)!, {
        isOpen: true,
        onClose: closeDialog,
        scopeId: dialog.scopeId,
        onBrowse: diagramPicker.open,
      })}
      <input {...diagramPicker.inputProps} />
    </>
  );
}
