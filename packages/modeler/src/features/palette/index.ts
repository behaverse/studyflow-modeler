import type { Feature } from '@modeler/app/feature';
import { t } from '@modeler/app/i18n';
import { PaletteColumn } from '@modeler/features/palette/Palette';
import { attachCanvasMenus } from '@modeler/features/palette/popup/openers';
import { PopupMenus } from '@modeler/features/palette/popup/PopupMenus';

/** The tools column, and the Add, Change and Style menus that it and the canvas open. */
export const feature: Feature = {
  id: 'palette',
  description: t('Tools and the Add panel'),
  attach: attachCanvasMenus,
  panels: [{ slot: 'left', Panel: PaletteColumn }, { slot: 'canvas', Panel: PopupMenus }],
};

// What the context pad and the storyboard plugin reach of it.
export { addEntries } from '@modeler/features/palette/catalog';
export { openInsertMenu } from '@modeler/features/palette/popup/openers';
export { APPEND_MENU, STYLE_MENU, REPLACE_MENU, openPopupMenu, type PopupMenuId } from '@modeler/features/palette/popupMenus';
