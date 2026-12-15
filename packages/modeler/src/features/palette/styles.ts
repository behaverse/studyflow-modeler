import { divider, material, radius, sectionLabel, space } from '@modeler/app/ui/styles';

export const palette = {
  /* Centred below the top row, so a short window keeps it clear of the brand.
     ponytail: no scroll cap, which would clip the flyouts; under ~440px the tools spill past. */
  wrapper: `fixed left-2 top-14 bottom-2 my-auto h-fit z-[210] flex flex-col
            ${material.panel} ${space.barInset} gap-1`,

  separator: `my-1 mx-1 ${divider.horizontal}`,

  groupWithFlyout: 'group/palgroup relative flex items-center',

  toolButton: `flex items-center justify-center
               size-7 ${radius.paletteTool}
               text-ink-muted cursor-grab
               hover:bg-hovered hover:text-ink-strong
               active:bg-pressed
               transition-colors`,

  /** The pins and the +, below the kinds. */
  stack: 'flex flex-col gap-1',

  /** The +: the one filled tool, in ink, since it opens everything the others do not show. */
  addButton: `flex items-center justify-center size-7 ${radius.paletteTool}
              bg-action text-on-action hover:bg-action-hover aria-expanded:bg-action-hover
              cursor-pointer transition-colors`,

  /** A tool group's mark: a small triangle in the corner, clear of the glyph. */
  groupMark: `pointer-events-none absolute right-[2px] bottom-[2px] size-1 bg-ink-faint group-hover/palgroup:bg-ink
              [clip-path:polygon(100%_0,100%_100%,0_100%)]`,

} as const;

export const paletteFlyout = {
  panel: (isOpen: boolean) => `${isOpen ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'}
              transition-opacity duration-150
              absolute left-[calc(100%+0.75rem)] top-[-0.375rem] z-[300]
              w-[18.5rem]
              p-1.5
              ${material.menu}`,

  /** Without this the flyout closes as the cursor crosses the gap from its button. */
  gapBridge: 'absolute left-[-0.75rem] top-0 w-[0.75rem] h-full',

  header: `${sectionLabel} flex items-center gap-1.5 h-10 -mx-1.5 -mt-1.5 mb-1.5 px-4 border-b ${divider.edge}`,

  /** The tiles, and the plugins' under a rule: one scroll for both. */
  body: 'max-h-56 overflow-y-auto overflow-x-hidden overscroll-contain palette-flyout-scroll',
  grid: 'grid grid-cols-3 gap-1',
  rule: `my-1.5 mx-1 ${divider.horizontal}`,

  item: 'touch-pan-y select-none flex flex-col items-center justify-center gap-1 px-1 py-2 rounded-md text-ink-secondary hover:text-ink-strong hover:bg-hovered active:bg-pressed transition-colors cursor-grab active:cursor-grabbing min-w-0',

  /* Wide enough for the longest shipped name on one line ("Questionnaire"); a longer one breaks rather than clips. */
  itemLabel: 'text-xs leading-tight text-center text-pretty break-words w-full',
} as const;
