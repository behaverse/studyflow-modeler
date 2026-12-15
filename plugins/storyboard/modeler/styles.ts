import { material } from '@modeler/app/ui/styles';

export const storyboard = {
  /** Over the canvas it stands in for; right and bottom are set inline, clear of the inspector and composer. */
  root: 'fixed top-16 left-2 z-[40] overflow-auto bg-desk',
  head: 'flex items-center gap-3 px-2 pb-3 text-sm text-ink-muted',
  total: 'text-base font-semibold text-ink-strong',
  fill: `inline-flex items-center h-7 px-3 rounded-md border border-line-control bg-field hover:bg-field-hover text-sm font-medium
         text-ink-secondary hover:text-ink-strong cursor-pointer transition-colors`,
  strip: 'flex flex-wrap items-stretch gap-y-4 px-2 pb-6',
  card: `flex flex-col w-60 min-h-32 ${material.panel} text-left cursor-pointer`,
  cardSelected: 'ring-2 ring-accent/50',
  /** A start, an end, a choice: a bookend narrower than a step. */
  marker: `flex flex-col justify-center w-36 min-h-32 px-3 py-2 rounded-xl border border-dashed border-line-control
           text-left cursor-pointer text-ink-muted`,
  markerSelected: 'border-solid border-accent/60 bg-accent/[0.05]',
  top: `flex items-center gap-2 px-3 pt-2.5 text-xs text-ink-muted`,
  glyph: 'text-base text-ink-muted',
  name: 'px-3 pt-1 text-sm font-semibold text-ink-strong line-clamp-2',
  unnamed: 'px-3 pt-1 text-sm text-ink-subtle',
  description: 'px-3 pt-1 text-xs text-ink-muted line-clamp-3',
  length: 'mt-auto px-3 pt-2 pb-2.5 text-xs font-medium text-ink-secondary',
  noLength: 'mt-auto px-3 pt-2 pb-2.5 text-xs text-ink-subtle',
  /** Between two steps, with a + that puts a step there. */
  join: 'flex items-center justify-center w-10 shrink-0 text-ink-subtle',
  plus: `flex items-center justify-center size-6 rounded-full bg-paper border border-line-control text-ink-faint
         hover:bg-action hover:text-on-action hover:border-action cursor-pointer transition-colors`,
} as const;
