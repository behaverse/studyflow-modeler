/** Paper on a desk: a field or card on a panel is lighter again, and nothing is pure white, so nothing glares. */
export const surface = {
  canvas: 'bg-desk',
  chrome: 'bg-paper',
  sheet: 'bg-paper',
  menu: 'bg-paper',
  card: 'bg-field',
} as const;

/** The one shadow, under what floats over the page; a bar, a panel and a control have their hairline alone. */
export const shadow = {
  float: 'shadow-float',
} as const;

export const border = {
  hairline: 'border border-line',
} as const;

/** One tooltip material everywhere; callers add size, padding and positioning. */
export const tooltip = `bg-ink-strong text-paper rounded-md ${shadow.float}`;

/** A label is one short line; help is a paragraph whose width its caller sets. */
export const tip = {
  label: `${tooltip} px-2.5 py-1 text-xs font-medium whitespace-nowrap`,
  help: `${tooltip} p-3 text-xs font-normal leading-snug`,
} as const;

/* macOS's type scale (assets/css/modeler.css): 11, 12, 13 (`text-sm`), 15 (`text-base`); icon glyphs are exempt. */

/** macOS's two radii: 10 for a surface (panel, menu, sheet), 6 for a control (button, field, row, choice). */
export const radius = {
  pill: 'rounded-full',
  card: 'rounded-[10px]',
  button: 'rounded-md',
  field: 'rounded-md',
  /** The concentric fit inside the palette wrapper: its 10px corner less its 4px padding. */
  paletteTool: 'rounded-md',
} as const;

/** On a 4px grid; the README's Look gives the sizes. */
export const space = {
  bar: 'h-10 px-[5px] gap-1',
  /** A bar's inset on every side, for one that stands up (the tools) or wraps (the context pad). */
  barInset: 'p-[5px]',
  list: 'p-1.5',
  /** A small label over a group of a list's rows, its letters in line with theirs. */
  listLabel: 'px-2.5 pt-2 pb-1',
  anchor: '[--anchor-gap:6px]',
  card: 'p-4',
  token: 'inline-flex items-center gap-1 h-6 px-2 shrink-0 text-[0.6875rem] font-medium',
  field: 'h-8 px-2.5',
} as const;

/** Four materials: panel, menu, sheet and field (the README's Look). */
export const material = {
  panel: `${radius.card} ${surface.chrome} ${border.hairline}`,
  menu: `${radius.card} ${surface.menu} ${border.hairline} ${shadow.float}`,
  sheet: `${radius.card} ${surface.sheet} ${border.hairline} ${shadow.float}`,
} as const;

/** The hairline as a rule between things: across a bar, or under a header. */
export const divider = {
  vertical: 'w-px h-4 shrink-0 bg-line',
  horizontal: 'h-px bg-line',
  /** The colour alone, for a `border-b` or `border-t` that rules off a section. */
  edge: 'border-line',
} as const;

/** An id shown on purpose (an element's, a plugin's) in the code face; a name, a type or a time is in the app's face. */
export const idText = 'px-[5px] py-px rounded bg-sunken font-mono text-[0.6875rem] text-ink-secondary';

/** What a view is about (the selection, a filter), in the selection's accent, with a way to let it go. */
export const chip = {
  base: 'inline-flex items-center gap-1 h-6 pl-2 pr-0.5 shrink-0 rounded-md bg-accent/[0.10] ring-1 ring-accent/30 text-[0.6875rem] font-medium text-accent-ink',
  clear: 'inline-flex items-center justify-center size-5 rounded-md text-accent-ink/70 hover:text-accent-ink hover:bg-accent/[0.12] cursor-pointer',
} as const;

/** 18 tall, as wide as its glyph or word (`Space`), in the face of the words round it. */
export const keycap = `inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded
                       border border-line-control bg-field
                       text-[0.6875rem] leading-none text-ink-muted`;

/** One focus ring for every field and control: macOS's soft halo in the accent, round the field's own edge. */
export const focusRing = 'focus:outline-none focus:ring-[3px] focus:ring-accent/30 focus:border-accent/70';

/** 32 tall on the lighter fill; its caller sets its width, and a select keeps room on the right for its chevron. */
export const textField = {
  input: `h-8 px-2.5 ${radius.field} border border-line-field bg-field text-sm text-ink-strong placeholder-ink-faint ${focusRing}`,
  select: `appearance-none h-8 pl-2.5 pr-8 ${radius.field} border border-line-field bg-field text-sm text-ink-strong ${focusRing} cursor-pointer`,
  chevron: 'pointer-events-none absolute top-1/2 -translate-y-1/2 right-2.5 text-xs text-ink-faint',
} as const;

/** A small label over a group of rows or a menu. */
export const sectionLabel = `text-[0.6875rem] font-semibold text-ink-muted`;

/** A row in a list or a menu: the palette's commands, popup items, Settings' sections. */
export const item = {
  base: `flex items-center gap-2.5 w-full text-left px-2.5 py-1.5 ${radius.button} text-sm text-ink-secondary transition-colors`,
  hover: 'hover:bg-hovered hover:text-ink-strong',
  /** The row under the keys: the pressed tint, a step past the pointer's. */
  active: 'bg-pressed text-ink-strong',
} as const;

/** The selected one is the lighter field with an edge, a Mac's segmented control; off a `track` they wrap, keeping a long list whole. */
export const choice = {
  base: `inline-flex items-center justify-center gap-1.5 h-6 px-2.5 ${radius.button} text-xs font-medium transition-colors cursor-pointer`,
  idle: 'text-ink-muted hover:bg-hovered hover:text-ink-strong',
  selected: 'bg-field text-ink ring-1 ring-line-control',
  track: `flex gap-0.5 p-0.5 ${radius.button} bg-sunken`,
} as const;

export const button = {
  /** One size wherever it stands: 28 tall, a word or two. */
  base: 'inline-flex items-center justify-center gap-1.5 h-7 px-3 shrink-0 text-sm font-medium',
  /** The default button is ink, the others a field with an edge. */
  primary: `${radius.button} bg-action hover:bg-action-hover text-on-action transition-colors cursor-pointer disabled:opacity-50`,
  secondary: `${radius.button} border border-line-control bg-field hover:bg-field-hover
              text-ink-secondary hover:text-ink-strong transition-colors cursor-pointer disabled:opacity-50`,
  danger: `${radius.button} border border-danger-200 bg-danger-50 hover:bg-danger-100 text-danger-700 hover:text-danger-900
           transition-colors cursor-pointer disabled:opacity-50`,
  /** A glyph alone, in a bar, a pad or a title. */
  icon: `inline-flex items-center justify-center h-7 w-7 shrink-0 ${radius.button} text-ink-muted
         enabled:hover:text-ink-strong enabled:hover:bg-hovered enabled:active:bg-pressed
         enabled:cursor-pointer disabled:opacity-30 transition-colors`,
} as const;

/** Every dialog alike (`Modal.tsx`): it pads 24 (16 on a phone), with a ruled footer, the default button last. */
export const dialog = {
  root: 'relative z-[240] focus:outline-none',
  backdrop: 'fixed inset-0 z-10 w-screen overflow-y-auto bg-scrim',
  centerLayout: 'flex min-h-full items-center justify-center p-2 sm:p-4',

  panel: `${material.sheet} p-4 sm:p-6 duration-300 ease-out closed:transform-[scale(95%)] closed:opacity-0 z-[102]
          flex flex-col max-h-[calc(100vh-1rem)] sm:max-h-[calc(100vh-2rem)]`,
  panelSm: 'w-full max-w-md',
  panelMd: 'w-full max-w-2xl',
  panelLg: 'w-full max-w-4xl',
  panelXl: 'w-full max-w-6xl',
  panelFull: 'w-full max-w-none h-[calc(100vh-1rem)] sm:h-[calc(100vh-2rem)]',

  header: 'flex items-center gap-1 h-7 mb-4 shrink-0',
  title: 'text-base tracking-tight text-ink-strong font-semibold',
  /** The title row's glyphs: a dialog's own actions, then maximize and close. */
  headerButton: button.icon,
  /** A small inline toggle in a dialog's content (the schedule's rows). */
  titleAction: 'text-sm/6 text-ink-faint enabled:hover:text-ink-strong enabled:cursor-pointer disabled:opacity-30 transition-colors',

  label: 'text-sm font-medium text-ink',
  input: `mt-1.5 block w-full ${textField.input}`,
  helpText: `text-xs text-ink-muted mt-1.5`,
  bodyLink: 'text-ink-strong underline hover:no-underline',

  /** A picture the dialog shows (a figure, a reporting diagram): on the field's paper, not pure white. */
  preview: `${radius.card} ${surface.card} ${border.hairline} p-4`,
  empty: `text-sm text-ink-muted italic`,
  error: 'text-xs text-danger-700',
  checkbox: 'size-3.5 shrink-0 accent-accent cursor-pointer',

  footer: `mt-4 pt-4 border-t ${divider.edge} flex items-center gap-2 shrink-0`,
  primaryBtn: `${button.base} ${button.primary}`,
  secondaryBtn: `${button.base} ${button.secondary}`,
} as const;
