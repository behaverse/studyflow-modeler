import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { PaletteColumn } from '@modeler/features/palette/Palette';
import { attachCanvasMenus } from '@modeler/features/palette/popup/openers';
import { PopupMenus } from '@modeler/features/palette/popup/PopupMenus';

/**
 * The tools: the column at the left edge, the Add panel it opens (and the canvas opens, after the selection, on a
 * flow, or where it is double-clicked), and the menus that change an element or its style.
 */
export const feature: Feature = {
  id: 'palette',
  label: t('Tools'),
  description: t('The tools at the left edge, the Add panel, and the menus that change an element or its style.'),
  attach: attachCanvasMenus,
  panels: [{ slot: 'left', Panel: PaletteColumn }, { slot: 'canvas', Panel: PopupMenus }],
};

export * as bus from '@modeler/features/palette/commands';

// What the context pad and the storyboard skill reach of it.
export { addEntries } from '@modeler/features/palette/catalog';
export { openInsertMenu } from '@modeler/features/palette/popup/openers';
export { APPEND_MENU, COLOR_MENU, REPLACE_MENU, openPopupMenu, type PopupMenuId } from '@modeler/features/palette/popupMenus';
