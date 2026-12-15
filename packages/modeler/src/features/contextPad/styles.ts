/** z-order: palette 210 < context pad 215 < palette flyouts 300 < popover 320. */

import { divider, material, space, tip } from '@modeler/app/ui/styles';

export const contextPad = {
  /** 3 × 28px entries + 2px gaps + 4px padding + 1px borders. The accent ring ties it to the selection, which wears the accent. */
  root: `fixed z-[215] left-0 top-0 w-[6.5rem] select-none
         flex flex-wrap gap-1 ${space.barInset} ${material.panel} ring-1 ring-accent/30`,

  /** With the inline inspector under it: the actions' row sets the width when longer than the card, so it never wraps. */
  inline: `fixed z-[215] left-0 top-0 w-max min-w-60 flex flex-col ${material.panel} ring-1 ring-accent/30`,
  inlineActions: `flex items-center gap-[3px] ${space.barInset} select-none border-b ${divider.edge}`,
  group: 'flex gap-0.5',
  rule: divider.vertical,
  /** The fields take the card's width and add nothing to it. */
  inlineBody: 'flex flex-col w-0 min-w-full',

  entry: `flex items-center justify-center w-7 h-7 rounded-md
          text-ink-muted cursor-pointer
          hover:bg-hovered hover:text-ink-strong
          active:bg-pressed
          disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-muted
          transition-colors duration-[120ms] ease-linear`,

  /** The `!` outranks the base entry's hover colour, which shares specificity. */
  entryDanger: 'hover:bg-danger-500/10 hover:text-danger-600! active:bg-danger-500/15',

  /** The connect entry is dragged out of the pad, so its cursor is a crosshair. */
  entryDraggable: 'cursor-crosshair',

  entryIcon: 'text-lg',

  tooltip: `pointer-events-none fixed z-[216] ${tip.label}`,
} as const;
