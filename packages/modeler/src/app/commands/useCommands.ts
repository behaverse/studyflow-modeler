import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { SettingsViewContext } from '@modeler/app/contexts';
import { useDialogs } from '@modeler/app/Dialogs';
import { isTyping } from '@modeler/app/keys';
import { useModeler } from '@modeler/app/useModeler';
import { allCommands, commandForKey, performCommand, type CommandContext } from '@modeler/app/commands/table';
import { isKeyTaken } from '@modeler/app/composer/keys';
import { saveLinkedFile } from '@modeler/app/diagram/save';
import { newStudy } from '@modeler/app/open/newStudy';
import type { Editor } from '@modeler/app/editor/port';
import { useIsSimulating, useIsSimulationPaused } from '@modeler/app/simulation/useIsSimulating';
import { offered } from '@modeler/app/offered';
import { openView } from '@modeler/app/views/store';

export function useCommandContext(): CommandContext {
  const modeler = useModeler();
  const { openDialog } = useDialogs();
  const { openSettings } = useContext(SettingsViewContext);
  const isSimulating = useIsSimulating(modeler);
  const isPaused = useIsSimulationPaused(modeler);
  // A string selector, so a surface does not render again through every save state transition.
  const fileName = useSyncExternalStore(modeler.link.subscribe, () => {
    const { file, opened } = modeler.link.get();
    return file?.name ?? opened?.name;
  });
  const catalog = modeler.study.model.metamodel.catalog;
  return useMemo(() => ({
    modeler,
    isSimulating,
    isPaused,
    fileName,
    documents: offered('documents', catalog),
    openDialog,
    openSettings,
    openView: (id) => openView(id),
    openUrl: (url) => { window.open(url, '_blank', 'noopener'); },
    newStudy: () => newStudy(modeler),
    saveLinkedFile: () => saveLinkedFile(modeler),
  }), [modeler, isSimulating, isPaused, fileName, catalog, openDialog, openSettings]);
}

/** A field commits its text on blur, so a save run by key blurs and refocuses it; a canvas name editor closes instead. */
function commitTyping(modeler: Editor): void {
  const field = document.activeElement as HTMLElement | null;
  if (!field || !isTyping(field)) return;
  field.blur();
  if (field.isConnected) field.focus();
  else modeler.canvas.focus();
}

/** A ⌘ key works anywhere, a bare one only where nothing else takes it (a field, a dialog, a menu). */
export function useCommandKeys(context: CommandContext, beforeRun: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const bare = !event.metaKey && !event.ctrlKey;
      if (bare && (event.defaultPrevented || isKeyTaken(event.target))) return;
      const command = commandForKey(allCommands(), context, event);
      if (!command) return;
      // A ⌘ key would otherwise reach the browser: ⌘S saves the page, not the study.
      event.preventDefault();
      if (!bare) commitTyping(context.modeler);
      beforeRun();
      void performCommand(context, command.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [context, beforeRun]);
}
