/**
 * The context pad's look: 28px entries with 18px glyphs on a small chrome chip, with the material and hairline of the
 * palette, so the two read as one family of floating controls. Entries wrap three to a row, and the delete entry
 * turns red on hover. A ring in the accent ties the pad to the selection it acts on, which wears the same accent on
 * the canvas, in the inspector and on the composer's chip.
 *
 * z-order: palette 210 < context pad 215 < palette flyouts 300 < popover 320.
 */

import { divider, material, space, tip } from '@modeler/app/ui/styles';

export const contextPad = {
  /** 3 × 28px entries + 2px gaps + 4px padding + 1px borders. Positioned by `transform`. */
  root: `fixed z-[215] left-0 top-0 w-[6.5rem] select-none
         flex flex-wrap gap-1 ${space.barInset} ${material.panel} ring-1 ring-accent/30`,

  /** The pad with the inline inspector under it (`features/inspector/InlineInspector.tsx`): its actions in a row, then
   *  the fields. The row sets its width where it is longer than the card, so it never wraps. */
  inline: `fixed z-[215] left-0 top-0 w-max min-w-60 flex flex-col ${material.panel} ring-1 ring-accent/30`,
  /** The row parts its entries by what they do: a rule between two groups. */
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

  /** The trash: destructive, so it turns red under the pointer.
      The `!` outranks the base entry's hover colour, which shares specificity. */
  entryDanger: 'hover:bg-danger-500/10 hover:text-danger-600! active:bg-danger-500/15',

  /** The connect entry is dragged out of the pad, so its cursor is a crosshair. */
  entryDraggable: 'cursor-crosshair',

  entryIcon: 'text-lg',

  /** Dark tooltip, hung down-and-right of the pointer, the way the browser's own `title` bubbles follow the cursor. */
  tooltip: `pointer-events-none fixed z-[216] ${tip.label}`,
} as const;
