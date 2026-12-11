import { divider, item, keycap, material, sectionLabel, space } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';

export const commandPalette = {
  root: 'relative z-[250] focus:outline-none',
  backdrop: 'fixed inset-0 z-10 bg-scrim',
  /** The palette grows out of the composer: at the bottom, its search row last, where the composer was, as tall as the
   *  composer and a step wider than any of its editing faces, so it covers the bar it came from. */
  layout: 'fixed inset-0 z-20 flex items-end justify-center p-2 overflow-y-auto',
  panel: `flex flex-col-reverse w-full max-w-[36rem] origin-bottom ${material.sheet}
          duration-200 ease-out closed:transform-[scale(98%)] closed:opacity-0 overflow-hidden`,

  searchRow: `flex items-center gap-3 px-4 h-10 border-t ${divider.edge}`,
  searchIcon: `${ICONS.search} text-ink-faint text-sm shrink-0`,
  searchInput: `flex-1 bg-transparent text-sm text-ink placeholder-ink-faint focus:outline-none`,


  list: 'max-h-[55vh] overflow-y-auto p-1.5',
  empty: `text-sm text-ink-muted italic py-8 text-center`,

  groupLabel: `${sectionLabel} ${space.listLabel}`,

  row: {
    item: `${item.base} cursor-pointer`,
    icon: 'text-base text-ink-faint shrink-0 w-5 text-center',
    label: 'flex-1 truncate',
  },
  /** The highlighted row; a cap in it is the row's colour with a light edge, since a raised cap would be white on white. */
  itemActive: item.active,
  /** Words at a row's end: an element's type. */
  itemHint: `text-[0.6875rem] text-ink-muted shrink-0`,
  /** A command's keys at a row's end, a cap each (`keycap`). */
  keys: 'flex items-center gap-0.5 shrink-0',
  key: keycap,
} as const;
