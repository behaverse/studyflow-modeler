/**
 * The command table (`app/commands/table.ts`) wired to the app: the context its commands read and reach, and the one
 * listener that runs their keys.
 */
import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { SettingsViewContext } from '@modeler/app/contexts';
import { useDialogs } from '@modeler/app/Dialogs';
import { isTyping } from '@modeler/app/keys';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/app/editor/bus';
import { commandForKey, performCommand, type CommandContext } from '@modeler/app/commands/table';
import { isKeyTaken } from '@modeler/app/composer/keys';
import { pressRun } from '@modeler/features/run/run';
import { saveLinkedFile } from '@modeler/app/diagram/save';
import type { Editor } from '@modeler/app/editor/port';
import { useIsSimulating, useIsSimulationPaused } from '@modeler/app/simulation/useIsSimulating';
import { reportingDocuments } from '@modeler/skillModules';
import { openView } from '@modeler/app/views/store';

/** The context the commands run in, as it stands now. */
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
    documents: reportingDocuments(catalog),
    // A dialog opened by a command is unscoped; only `p` on a selection scopes a provenance.
    openDialog: (id) => openDialog(id),
    openSettings,
    openView: (id) => openView(id),
    openUrl: (url) => { window.open(url, '_blank', 'noopener'); },
    send: (command) => executeCommand(modeler, command),
    pressRun: () => pressRun(modeler),
    saveLinkedFile: () => saveLinkedFile(modeler),
  }), [modeler, isSimulating, isPaused, fileName, catalog, openDialog, openSettings]);
}

/** A field commits its text when it loses the focus. A command run by key therefore blurs the field and focuses it
 * again, or a save would lack that text. The blur also closes a name editor on the canvas, which leaves the focus on
 * the canvas. */
function commitTyping(modeler: Editor): void {
  const field = document.activeElement as HTMLElement | null;
  if (!field || !isTyping(field)) return;
  field.blur();
  if (field.isConnected) field.focus();
  else modeler.canvas.focus();
}

/**
 * Runs the commands' keys. A key with ⌘ (Ctrl) works anywhere, a field being typed in committing its text first; a
 * bare one only where nothing else takes it (a field, a dialog, a menu). `beforeRun` lets the palette close first.
 */
export function useCommandKeys(context: CommandContext, beforeRun: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const bare = !event.metaKey && !event.ctrlKey;
      if (bare && (event.defaultPrevented || isKeyTaken(event.target))) return;
      const command = commandForKey(context, event);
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
