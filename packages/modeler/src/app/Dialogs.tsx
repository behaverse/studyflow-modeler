import { createContext, createElement, useCallback, useContext, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { useDiagramPicker } from '@modeler/app/open/openFile';
import { contributions } from '@modeler/app/features';
import { OpenDialog } from '@modeler/app/open/Open';
import { useUnsavedQuestion } from '@modeler/app/open/unsaved';
import { UnsavedQuestion } from '@modeler/app/open/UnsavedQuestion';
import { SaveDialog } from '@modeler/app/export/Save';

/** A core dialog (`open`, `save`) or one a feature gives; the views have their own (`views/ViewsDialog.tsx`). */
export type DialogId = string;

export type DialogProps = { isOpen: boolean; onClose: () => void; onBrowse?: () => void };

const OWN: Record<string, ComponentType<DialogProps>> = {
  open: OpenDialog,
  save: SaveDialog,
};

function dialogOf(id: DialogId): ComponentType<DialogProps> | undefined {
  return OWN[id] ?? contributions('dialogs').find((dialog) => dialog.id === id)?.Dialog;
}

const DialogContext = createContext<{
  dialog: DialogId | null;
  openDialog: (id: DialogId) => void;
  closeDialog: () => void;
}>({ dialog: null, openDialog: () => {}, closeDialog: () => {} });

export const useDialogs = () => useContext(DialogContext);

/** One dialog shows at a time. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [dialog, openDialog] = useState<DialogId | null>(null);
  const closeDialog = useCallback(() => openDialog(null), []);
  const value = useMemo(() => ({ dialog, openDialog, closeDialog }), [dialog, closeDialog]);
  return <DialogContext.Provider value={value}>{children}</DialogContext.Provider>;
}

/** The file input is the fallback where the browser has no picker; it stays mounted for the CLI and the e2e specs. */
export function DialogHost() {
  const modeler = useModeler();
  const { dialog, closeDialog } = useDialogs();
  const answerUnsaved = useUnsavedQuestion();
  // A pick started from the Open dialog closes it once a file opens.
  const diagramPicker = useDiagramPicker(modeler, closeDialog);

  return (
    <>
      {/* Only the open dialog is mounted: mounting them all runs every dialog's hooks on boot. */}
      {dialog && dialogOf(dialog) && createElement(dialogOf(dialog)!, {
        isOpen: true,
        onClose: closeDialog,
        onBrowse: diagramPicker.open,
      })}
      {/* After it, since it opens over it: the last dialog opened alone takes Escape and a click beside it. */}
      {answerUnsaved && <UnsavedQuestion answer={answerUnsaved} />}
      <input {...diagramPicker.inputProps} />
    </>
  );
}
