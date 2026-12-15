import type { Face } from '@modeler/app/composer/face';
import { button, chip, divider, item, keycap, material, radius, sectionLabel, space } from '@modeler/app/ui/styles';

/** Every control but its corners: a two-part control rounds one side each. */
const frame = `inline-flex items-center justify-center gap-1.5 h-7 shrink-0 transition-colors cursor-pointer
               disabled:cursor-default disabled:opacity-40`;
/** `words` or `glyph` fills it, so no class here overrides another. */
const box = `${frame} ${radius.button}`;
/** A control that says its action. */
const words = 'px-2.5 text-sm font-medium';
/** A control that shows a glyph alone, square. */
const glyph = 'w-7 text-base';
const inkFill = 'bg-action enabled:hover:bg-action-hover text-on-action';
const edged = `border border-line-control bg-field enabled:hover:bg-field-hover text-ink-secondary enabled:hover:text-ink-strong`;
const quiet = `text-ink-muted enabled:hover:text-ink-strong enabled:hover:bg-hovered`;
/** A context the bar shows, not an action: the selection, the plan's problems. */
const token = `${space.token} ${radius.button} ring-1`;

/** One family on every face, as a Mac toolbar's: at most one `primary` per face (Run, Accept), `secondary` for the rest. */
export const control = {
  primary: `${box} ${words} ${inkFill}`,
  secondary: `${box} ${words} ${edged}`,
  quiet: `${box} ${words} ${quiet}`,
  quietIcon: `${box} ${glyph} ${quiet}`,
  label: 'inline-flex items-center gap-1.5 h-7 pl-1.5 pr-1 shrink-0 text-sm font-semibold',
  mode: {
    simulation: 'text-simulation-ink',
    replay: 'text-replay-ink',
    review: 'text-review-ink',
  },
  /** The one filled control of a mode's face. */
  transport: {
    simulation: `${box} ${glyph} bg-simulation-ink enabled:hover:bg-simulation-ink/85 text-on-mode`,
    replay: `${box} ${glyph} bg-replay-ink enabled:hover:bg-replay-ink/85 text-on-mode`,
  },
} as const;

/** With several ways Run is two parts, the last way and the menu; a way that cannot run wears an edge instead of the fill. */
export const runButton = {
  group: 'inline-flex shrink-0',
  main: {
    on: `${frame} ${words} rounded-l-md ${inkFill}`,
    off: `${frame} ${words} rounded-l-md ${edged}`,
  },
  /** Ruled off from Run by a hairline of the fill's own ink. */
  more: `${frame} w-6 rounded-r-md ${inkFill} border-l border-on-action/25 data-[open]:bg-action-hover`,
  /** Run where there is one way alone. */
  only: { on: control.primary, off: control.secondary },
  /** While the way cannot run; `why` marks that there is a reason to read. */
  offWord: 'opacity-45',
  why: 'text-warning-700',
  menu: `z-[240] w-60 ${space.list} ${material.menu} ${space.anchor} focus:outline-none`,
  item: `${item.base} data-[focus]:bg-pressed data-[focus]:text-ink-strong cursor-pointer`,
  itemIcon: 'w-4 shrink-0 text-center text-ink-faint',
  itemLabel: 'flex-1',
  /** The way Run repeats. */
  itemMark: 'shrink-0 text-ink-muted',
} as const;

export const composer = {
  /** Width and tint ease between faces, so a change reads as the same bar turning, not a new one. */
  root: `fixed bottom-2 left-1/2 -translate-x-1/2 z-50 flex items-center min-h-10 px-[5px] max-w-[calc(100vw-1rem)]
         transition-[width,background-color,border-color] duration-200 ease-out`,
  // A feature's mode face sets its own width (`faces`).
  width: {
    home: 'w-[34rem]',
    design: 'w-[30rem]',
    // The chip takes up to 12rem of it, and the prompt's line still reads whole beside it.
    selection: 'w-[38rem]',
    review: 'w-[34rem]',
  } satisfies Record<Exclude<Face, 'simulation' | 'replay'>, string>,
  tint: {
    home: material.panel,
    design: material.panel,
    selection: material.panel,
    simulation: `${radius.card} border border-simulation-line bg-simulation-surface`,
    replay: `${radius.card} border border-replay-line bg-replay-surface`,
    review: `${radius.card} border border-review-line bg-review-surface`,
  } satisfies Record<Face, string>,
  face: 'flex items-center gap-1 w-full min-w-0 motion-safe:animate-[composer-in_180ms_ease-out]',

  /** Reads as the composer's field, and opens the palette out of it. */
  prompt: `flex items-center gap-2 flex-1 min-w-0 h-7 px-2.5 ${radius.button} text-sm text-ink-muted text-left
           hover:bg-hovered cursor-text transition-colors`,
  promptText: 'flex-1 truncate',
  /** Lifted 1px onto the line's middle. */
  key: `relative -top-px mx-0.5 align-middle ${keycap}`,
  divider: `${divider.vertical} mx-0.5`,

  /** The selection as a chip, the way AI apps attach context, in the selection's accent. */
  chip: `${chip.base} max-w-[12rem]`,
  chipLabel: 'truncate',
  chipClear: chip.clear,

  start: control.secondary,
  /** Opens the views dialog on the last view. */
  views: `${control.quietIcon} aria-pressed:bg-pressed aria-pressed:text-ink-strong`,

  problems: `${token} bg-warning-50 ring-warning-200 text-warning-800 hover:bg-warning-100 cursor-pointer`,
  problemsCard: `z-[240] w-80 max-h-72 overflow-y-auto ${space.list} ${material.menu} ${space.anchor} focus:outline-none`,
  problemsHeader: `${sectionLabel} ${space.listLabel}`,
  problem: 'flex items-start gap-1',
  problemShow: `${item.base} flex-1 min-w-0 items-start ${item.hover} cursor-pointer text-left`,
  fix: `inline-flex items-center h-6 px-2 shrink-0 mt-1 mr-1 text-xs font-medium ${button.secondary}`,
  warning: 'mt-0.5 shrink-0 text-warning-700',
  error: 'mt-0.5 shrink-0 text-danger-700',
} as const;

export const review = {
  label: `${control.label} ${control.mode.review}`,
  /** Opens the change list: the count and the file. */
  summary: `${control.quiet} min-w-0`,
  file: 'font-mono truncate',
  caret: 'shrink-0 text-ink-subtle',
  list: `z-[240] w-96 max-h-80 overflow-y-auto ${space.list} ${material.menu} ${space.anchor} focus:outline-none`,
  listHeader: `${sectionLabel} ${space.listLabel}`,
  row: `${item.base} ${item.hover} cursor-pointer disabled:cursor-default disabled:hover:bg-transparent`,
  rowName: 'truncate',
  rowWhat: `ml-auto pl-3 shrink-0 max-w-[12rem] truncate text-xs text-ink-muted`,
  kind: {
    added: 'shrink-0 text-success-700',
    changed: 'shrink-0 text-warning-700',
    removed: 'shrink-0 text-danger-700',
  },
  discard: control.secondary,
  accept: control.primary,
} as const;
