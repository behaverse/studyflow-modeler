import { useEffect, useMemo } from 'react';
import { useCell } from '@modeler/app/cell';
import { elementLabel } from '@modeler/app/elementLabel';
import { useMode } from '@modeler/app/mode';
import { useModeler } from '@modeler/app/useModeler';
import { useRevision } from '@modeler/app/editor/hooks';
import { ADD_HERE_MENU, APPEND_MENU, STYLE_MENU, INSERT_MENU, closePopupMenu, openMenu, type PopupMenuId } from '@modeler/features/palette/popupMenus';
import { usePinned } from '@modeler/features/palette/pins';
import { addMenu } from '@modeler/features/palette/popup/addMenu';
import { replaceMenu } from '@modeler/features/palette/popup/replaceMenu';
import { styleMenu } from '@modeler/features/palette/popup/styleMenu';
import { PopupMenu, type PopupMenuModel } from '@modeler/features/palette/popup/PopupMenu';
import { t } from '@modeler/app/i18n';

/** The Add panel adds only where the tools show: not while a simulation, a replay or a review holds the study. */
const ADDS: readonly PopupMenuId[] = [ADD_HERE_MENU, APPEND_MENU, INSERT_MENU];

export function PopupMenus() {
  const modeler = useModeler();
  const open = useCell(openMenu);
  /** Followed so the Add panel's pins show a click at once. */
  const pinned = usePinned();
  const mode = useMode(modeler);
  // An Add panel asked for outside editing is not shown, and is let go; so is one open as editing stops.
  const refused = open !== null && mode !== 'edit' && ADDS.includes(open.id);
  useEffect(() => {
    if (refused) closePopupMenu();
  }, [refused]);
  const revision = useRevision(modeler);

  // A drill-down, and any replacement of the document (a load, an undo, a redo), invalidates the snapshotted selection.
  useEffect(() => {
    const stops = [
      modeler.canvas.on('scope', closePopupMenu),
      modeler.study.on('change', ({ cause }) => { if (cause !== 'edit') closePopupMenu(); }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [modeler]);

  const menu = useMemo<PopupMenuModel | null>(() => {
    if (!open) return null;
    const { id, position, subject, ids } = open;
    const { study } = modeler;
    const nameOf = (id: string): string => {
      const record = study.get(id);
      return elementLabel(record?.name, record?.extension ?? record?.type ?? id);
    };

    if (id === STYLE_MENU) return styleMenu(modeler, ids);
    if (id === ADD_HERE_MENU) return addMenu(modeler, { kind: 'point', at: position.cursor }, pinned, position);
    if (id === INSERT_MENU) {
      const flow = subject === undefined ? undefined : study.get(subject);
      if (flow?.kind !== 'edge' || flow.source === undefined || flow.target === undefined) return null;
      return addMenu(modeler, { kind: 'flow', id: flow.id, from: flow.source, between: [nameOf(flow.source), nameOf(flow.target)] }, pinned, position);
    }
    const source = ids[0] === undefined ? undefined : study.get(ids[0]);
    if (!source) {
      const title = id === APPEND_MENU ? t('Append Element') : t('Change Element');
      return { title, width: 260, sections: [], emptyText: t('Select an element first') };
    }
    if (id === APPEND_MENU) return addMenu(modeler, { kind: 'element', id: source.id, name: nameOf(source.id) }, pinned, position);
    return replaceMenu(modeler, source);
    // `revision` is read only to rebuild, so the style menu's toggles show the font the last click wrote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, modeler, revision, pinned]);

  if (!open || refused || !menu) return null;
  return <PopupMenu anchor={open.position} menu={menu} onClose={closePopupMenu} />;
}
