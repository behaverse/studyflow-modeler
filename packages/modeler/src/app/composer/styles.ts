import type { Face } from '@modeler/app/composer/face';
import { button, chip, divider, item, material, radius, sectionLabel, shadow, space } from '@modeler/app/ui/styles';

/** The box every control shares; `words` or `glyph` fills it, so no class here is overridden by another. */
const box = `inline-flex items-center justify-center gap-1.5 h-7 shrink-0 ${radius.button} transition-colors cursor-pointer
             disabled:cursor-default disabled:opacity-40`;
/** A control that says its action. */
const words = 'px-2.5 text-sm font-medium';
/** A control that shows a glyph alone, square. */
const glyph = 'w-7 text-base';
const accentFill = 'bg-accent enabled:hover:bg-accent-hover text-on-accent';
const raised = `border border-line-control bg-field enabled:hover:bg-field-hover text-ink-secondary enabled:hover:text-ink-strong
                shadow-[0_1px_1px_rgba(0,0,0,0.05)]`;
const quiet = `text-ink-muted enabled:hover:text-ink-strong enabled:hover:bg-hovered`;
/** A context the bar shows, not an action: the selection, the plan's problems. */
const token = `${space.token} ${radius.button} ring-1`;

/**
 * The composer's controls: one family on every face, as a Mac toolbar's are, 28px tall on the 40px bar, one corner and
 * one type size. A face has at most one `primary`, filled in the accent (Simulate, a transport's play, Accept); its
 * other actions are `secondary`, a raised field (Run, Stop, Close, Discard, Open file), and a transport's other steps
 * `quietIcon`. A face in a mode names it with `label`, in the mode's colour, the colour of its frame round the canvas.
 */
export const control = {
  primary: `${box} ${words} ${accentFill}`,
  primaryIcon: `${box} ${glyph} ${accentFill}`,
  secondary: `${box} ${words} ${raised}`,
  quiet: `${box} ${words} ${quiet}`,
  quietIcon: `${box} ${glyph} ${quiet}`,
  label: 'inline-flex items-center gap-1.5 h-7 pl-1.5 pr-1 shrink-0 text-sm font-semibold',
  /** Each mode's colour, as its label wears it. */
  mode: {
    playback: 'text-playback-ink',
    replay: 'text-replay-ink',
    review: 'text-review-ink',
  },
} as const;

export const composer = {
  /** At the bottom of the canvas, over it like the other panels. Its width eases from face to face, and a mode's
   *  tint fades in, so a change of face reads as the same bar turning, not a new one. */
  root: `fixed bottom-2 left-1/2 -translate-x-1/2 z-50 flex items-center min-h-10 px-[5px] max-w-[calc(100vw-1rem)]
         transition-[width,background-color,border-color] duration-200 ease-out`,
  // A mode a feature runs shows the face it gives, as wide as it says (`faces`).
  width: {
    home: 'w-[34rem]',
    design: 'w-[30rem]',
    selection: 'w-[34rem]',
    review: 'w-[34rem]',
  } satisfies Record<Exclude<Face, 'playback' | 'replay'>, string>,
  /** A panel; a simulation or a replay tints it the colour of the frame it puts round the canvas. */
  tint: {
    home: material.panel,
    design: material.panel,
    selection: material.panel,
    playback: `${radius.card} ${shadow.panel} border border-playback-line bg-playback-surface`,
    replay: `${radius.card} ${shadow.panel} border border-replay-line bg-replay-surface`,
    review: `${radius.card} ${shadow.panel} border border-review-line bg-review-surface`,
  } satisfies Record<Face, string>,
  /** A face's contents, faded in with a short rise each time the face changes. */
  face: 'flex items-center gap-1 w-full min-w-0 motion-safe:animate-[composer-in_180ms_ease-out]',

  /** Reads as the composer's field, and opens the palette out of it. */
  prompt: `flex items-center gap-2 flex-1 min-w-0 h-7 px-2.5 ${radius.button} text-sm text-ink-muted text-left
           hover:bg-hovered cursor-text transition-colors`,
  promptText: 'flex-1 truncate',
  /** A key as a keyboard shows it, in the prompt's line: a small raised cap, lifted 1px onto the line's middle. */
  key: `relative -top-px inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] mx-0.5 px-1 align-middle rounded
        border border-line-control bg-field shadow-[0_1px_0_rgba(0,0,0,0.10)]
        font-mono text-[0.6875rem] leading-none text-ink-muted`,
  divider: `${divider.vertical} mx-0.5`,

  /** What the commands act on: the selection, as a chip the way AI apps attach context, in the accent the selection
   *  wears everywhere (its outline, the pad, the inspector's header). */
  chip: `${chip.base} max-w-[12rem]`,
  chipLabel: 'truncate font-mono',
  chipClear: chip.clear,

  start: control.secondary,
  /** Opens the views dialog on the last view. */
  views: `${control.quietIcon} aria-pressed:bg-pressed aria-pressed:text-ink-strong`,
  /** ▶ simulates: the design faces' one primary, where an AI app puts send. */
  play: control.primaryIcon,
  /** The real run, in the runner: secondary, since it leaves the modeler. */
  run: `${control.secondary} max-sm:hidden`,
  label: `${control.label} ${control.mode.playback}`,
  /** The simulation's transport: play or pause is the face's primary, in the place ▶ had; a step is quiet. */
  playPause: control.primaryIcon,
  transport: control.quietIcon,
  stop: control.secondary,

  problems: `${token} bg-warning-50 ring-warning-200 text-warning-800 hover:bg-warning-100 cursor-pointer`,
  /** Nothing to fix: a quiet check where the count would be. */
  ready: 'inline-flex items-center justify-center size-7 shrink-0 text-base text-success-600',
  problemsCard: `z-[240] w-80 max-h-72 overflow-y-auto ${space.list} ${material.menu} ${space.anchor} focus:outline-none`,
  problemsHeader: `${sectionLabel} ${space.listLabel}`,
  problemsFooter: `flex justify-end gap-1.5 px-1.5 pt-2 pb-0.5 mt-1 border-t ${divider.edge}`,
  /** Run's question, over the composer's right end, where Run sits. */
  runCard: `absolute bottom-full right-0 mb-1.5 z-[240] w-80 max-h-72 overflow-y-auto ${space.list} ${material.menu}`,
  cancel: `${button.base} ${button.secondary}`,
  runAnyway: `${button.base} ${button.primary}`,
  /** A row: the problem, which shows its element, and its fix beside it. */
  problem: 'flex items-start gap-1',
  problemShow: `${item.base} flex-1 min-w-0 items-start ${item.hover} cursor-pointer text-left`,
  problemText: 'line-clamp-2',
  fix: `inline-flex items-center h-6 px-2 shrink-0 mt-1 mr-1 text-xs font-medium ${button.secondary}`,
  warning: 'mt-0.5 shrink-0 text-warning-700',
  error: 'mt-0.5 shrink-0 text-danger-700',
} as const;

/** The composer's review face, in the composer's control family: what came in, its changes, and the two ways out. */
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
