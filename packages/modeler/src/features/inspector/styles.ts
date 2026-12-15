import { button, dialog, divider, material, radius, sectionLabel, space, surface, tip } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';

/** A list's item or a suggestion field: a value's faint fill at rest, a field's while edited. */
const quietRow = `relative flex items-stretch rounded bg-sunken hover:bg-sunken-hover focus-within:bg-field
                  focus-within:ring-[3px] focus-within:ring-accent/30`;

export const inspector = {
  /* Under the nav bar's row, as the palette is on the left. */
  wrapper: 'fixed top-14 right-2 z-[220]',
  /** Width is set inline: drag-resizable, so size is state, not a class. */
  panel: `relative ${material.panel} text-ink-strong max-h-[calc(100vh-4rem)] overflow-y-auto`,
  panelHidden: 'hidden',
  panelBody: 'w-full',
  /** None of a fieldset's own frame; the fieldset lets a review make every field read-only at once. */
  fields: 'm-0 p-0 border-0 min-w-0',

  resizeHandle: `absolute top-0 bottom-0 left-0 w-1.5 -translate-x-1/2 z-10 cursor-col-resize touch-none
                 focus:outline-none group/resize
                 after:absolute after:inset-y-3 after:left-1/2 after:w-px after:-translate-x-1/2
                 after:bg-ink-strong/0 hover:after:bg-ink-strong/20 focus-visible:after:bg-ink-strong/40
                 after:transition-colors`,

  headerTitle: 'flex items-center gap-1.5 text-sm font-semibold px-3 py-2.5 text-ink-strong tracking-tight',
  headerGlyph: 'shrink-0 text-base text-ink-secondary',
  headerName: 'min-w-0 truncate',
  /** A review's note, in the colour of what it marks as changed on the canvas. */
  headerReview: 'px-3 pb-1.5 -mt-1 text-xs text-warning-800',

  section: `border-t ${divider.edge}`,
  sectionToggle: `flex items-center gap-1 w-full h-7 px-2 text-xs font-medium text-ink-secondary hover:text-ink-strong
                  cursor-pointer focus:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-accent/30`,
  sectionCaret: 'shrink-0 text-xs text-ink-faint transition-transform duration-100',
  sectionCaretOpen: 'rotate-90',
  /** The labels' column fits the longest label, up to 7.5rem. */
  sectionBody: 'grid grid-cols-[fit-content(7.5rem)_minmax(0,1fr)] gap-x-2 gap-y-0.5 items-start px-2.5 pb-2',
} as const;

/** A value at rest, a field while edited; one 24px row: a 20px line, 1px of padding and a 1px border each side. */
const quiet = `rounded border border-transparent bg-sunken hover:bg-sunken-hover placeholder-ink-faint focus:bg-field focus:border-accent/70 focus:outline-none focus:ring-[3px] focus:ring-accent/30
               disabled:bg-transparent disabled:hover:bg-transparent disabled:text-ink-secondary disabled:cursor-default`;

export const field = {
  /** A row of the section's grid, label then value; a checkbox takes the label's place, and a list spans both. */
  field: 'col-span-full grid grid-cols-subgrid items-start gap-y-0.5 *:min-w-0',
  section: 'col-span-full grid grid-cols-subgrid items-start gap-y-0.5',

  /** A long label wraps rather than cuts. */
  label: 'col-start-1 flex items-center gap-1 min-h-6 py-0.5 text-xs/5 text-ink-muted',
  /** A list's or a long text's label, across the panel. */
  wideLabel: 'col-span-full flex items-center justify-between gap-1 min-h-6 text-xs/5 text-ink-muted',
  labelActions: 'flex items-center gap-1',
  labelAddBtn: 'w-5 h-5 flex items-center justify-center rounded text-ink-faint hover:text-ink-strong hover:bg-hovered cursor-pointer',
  goTo: 'shrink-0 inline-flex items-center justify-center size-4 rounded text-xs text-ink-secondary enabled:hover:text-ink-strong cursor-pointer disabled:text-ink-faint disabled:cursor-default',
  helpAnchor: 'min-w-0 break-words',
  helpTooltip: `fixed w-48 ${tip.help} z-[260]`,
  helpTooltipWide: `fixed w-64 ${tip.help} z-[260]`,
  helpTooltipName: 'font-mono text-xs font-bold text-paper',

  unit: `ml-1 text-ink-faint`,
  /** What a value says under itself: the value a placeholder stands for, what sets it. */
  note: 'col-start-2 px-1.5 text-[0.6875rem]/4 text-ink-muted',
  /** Dashed and dimmed, so a value a Parameters object sets reads as not editable here. */
  overriddenInput: 'block min-h-6 px-1.5 py-px w-full rounded border border-dashed border-line-strong bg-sunken font-sans text-[0.8125rem]/5 text-ink-secondary cursor-not-allowed',
  overriddenSource: 'font-semibold text-ink underline decoration-dotted underline-offset-2 hover:text-ink-strong cursor-pointer',
  textInput: `col-start-2 block min-h-6 px-1.5 py-px w-full font-sans text-[0.8125rem]/5 text-ink-strong ${quiet}`,
  idInput: 'font-mono text-xs/5',
  clearable: 'col-start-2 relative',
  clearableInput: 'pr-6',
  clear: 'absolute top-0 right-0 h-6 w-6 flex items-center justify-center rounded text-xs text-ink-faint hover:text-ink-strong cursor-pointer',
  /** What makes a `WrapInput` grow with its text rather than scroll it. */
  wrap: 'resize-none overflow-hidden [field-sizing:content] break-words',
  textArea: `col-span-full px-1.5 py-1 w-full font-sans text-[0.8125rem]/5 text-ink-strong ${quiet}`,

  /** At rest, references are drawn over the formula's transparent text; edited, it is text. Its language stands under
   *  the label. */
  expressionField: 'relative min-w-0 row-span-2',
  expressionLanguage: 'col-start-1 justify-self-start -mt-1 text-[0.625rem]/3 font-medium tracking-wide hover:underline underline-offset-2',
  expressionInput: `block min-h-6 px-1.5 py-px w-full font-mono text-xs/5 ${quiet}`,
  expressionText: 'text-ink-strong',
  expressionUnder: 'absolute inset-0 text-transparent',
  expressionOver: `relative z-10 min-h-6 px-1.5 py-px rounded border border-transparent bg-sunken font-mono text-xs/5
                   text-ink-strong whitespace-pre-wrap break-words pointer-events-none`,
  reference: `inline-flex items-center gap-0.5 min-w-0 h-4.5 px-1.5 rounded-full bg-pressed enabled:hover:bg-track text-ink-strong
              font-mono text-xs/4 not-italic whitespace-nowrap align-baseline cursor-pointer pointer-events-auto disabled:cursor-default`,
  referenceIcon: 'text-[0.6875rem]',
  referenceName: 'truncate',

  selectWrapper: 'relative',
  comboInput: `appearance-none h-6 pl-1.5 pr-7 w-full font-sans text-[0.8125rem]/5 text-ink-strong ${quiet}`,
  comboChevronBtn: 'absolute top-0 right-0 h-full w-6 flex items-center justify-center text-ink-faint hover:text-ink-strong cursor-pointer',
  comboChevronIndicator: 'pointer-events-none absolute top-0 right-0 h-full w-6 flex items-center justify-center text-ink-faint',
  comboChevronIcon: `${ICONS.caretDown} text-xs`,
  comboOptions: `z-[240] w-[var(--input-width)] max-h-56 overflow-auto ${material.menu} ${space.list} focus:outline-none ${space.anchor}`,
  comboOption: 'px-2.5 py-1.5 rounded-md text-sm text-ink data-[focus]:bg-hovered data-[selected]:font-semibold cursor-pointer',
  comboOptionHint: `block text-xs/4 font-normal text-ink-muted`,

  listboxBtn: `appearance-none h-6 pl-1.5 pr-7 w-full text-left truncate cursor-pointer text-[0.8125rem]/5 text-ink-strong ${quiet}`,
  listboxOptions: `z-[240] w-[var(--button-width)] max-h-56 overflow-auto ${material.menu} ${space.list} focus:outline-none ${space.anchor}`,
  labelMenuOptions: `z-[240] min-w-48 max-w-[min(20rem,calc(100vw-2rem))] w-max max-h-56 overflow-auto ${material.menu} ${space.list} focus:outline-none ${space.anchor}`,

  /** In a label's place; 24 tall with its 4 above and below. */
  checkbox: 'group block justify-self-end my-1 size-4 rounded border border-line-checkbox bg-field data-[checked]:bg-accent data-[checked]:border-accent data-[disabled]:opacity-60',
  checkboxIcon: 'stroke-on-accent opacity-0 group-data-[checked]:opacity-100',
  /** In a value's place, its text where a value's starts (inside the same 1px border). */
  checkLabel: 'flex items-center min-h-6 px-1.5 border border-transparent text-[0.8125rem]/5 text-ink cursor-pointer',
  checkList: 'flex flex-col',
  checkItem: 'flex items-center gap-2 min-h-6 px-1.5',
  checkItemLabel: 'text-[0.8125rem]/5 text-ink cursor-pointer',

  boxList: 'col-span-full flex flex-col gap-0.5',
  listRow: quietRow,

  dataFlowRow: 'flex items-center gap-1.5',
  bindRow: 'flex items-start gap-1',
  /** A flex box, so the pill sits at its 3px and not on a text line; a long name is cut to leave the field room. */
  bindReference: 'flex mt-[3px] min-w-0 max-w-[55%] shrink-0',
  dataFlowBindInput: `flex-1 min-w-0 px-1.5 py-px font-mono text-xs/5 text-ink-strong resize-none [field-sizing:content] break-words placeholder:truncate ${quiet}`,
  dataFlowEquals: 'shrink-0 self-start py-0.5 px-0.5 font-mono text-xs/5 text-ink-faint select-none',
  /** An association the file gives no id, which no edit can name: dashed, as not editable here. */
  dataFlowValue: `flex-1 min-w-0 flex flex-wrap items-center gap-1 px-1.5 py-px rounded border border-dashed border-line-field font-mono italic text-xs/5 text-ink-muted break-words`,
  dataFlowText: 'min-w-0',

  stateRow: quietRow,
  stateNameInput: 'flex-1 min-w-0 px-1.5 py-0.5 bg-transparent border-0 font-sans text-[0.8125rem]/5 text-ink-strong placeholder-ink-faint focus:outline-none',
  stateTypeField: 'relative shrink-0 flex items-stretch w-[7rem] border-l border-line',
  stateSuggestWide: 'relative flex-1 min-w-0 flex items-stretch',
  stateTypeInput: 'w-full min-w-0 pl-1.5 pr-5 py-0.5 bg-transparent border-0 font-mono text-xs/5 text-ink-muted placeholder-ink-faint placeholder:italic focus:outline-none',
  stateTypeChevronBtn: 'absolute top-0 right-0 h-full w-5 flex items-center justify-center text-ink-faint hover:text-ink-strong cursor-pointer',
  stateTypeChevron: `${ICONS.caretDown} shrink-0 text-[0.6875rem] text-ink-faint`,
  stateTypeOptions: `z-[240] w-max min-w-[var(--input-width)] max-w-[15rem] max-h-56 overflow-auto ${material.menu} ${space.list} focus:outline-none ${space.anchor}`,
  stateTypeOption: 'px-2.5 py-1.5 rounded-md font-mono text-sm text-ink truncate data-[focus]:bg-hovered data-[selected]:font-semibold cursor-pointer',
  stateTypeUntyped: `font-sans italic text-ink-muted`,
  stateTypeNew: `font-sans text-ink-muted`,
  /** A property wired Parameters set: its value where a declared one's type sits, and no remove. */
  stateLocked: 'flex items-center gap-1.5 min-h-6 rounded border border-dashed border-line-strong bg-sunken px-1.5 font-sans text-[0.8125rem]/5 text-ink-secondary cursor-not-allowed',
  stateLockedValue: `ml-auto truncate text-ink-muted`,
  stateRemoveBtn: 'shrink-0 w-6 flex items-center justify-center rounded text-ink-faint hover:text-ink-strong hover:bg-hovered cursor-pointer',
} as const;

/** The code and schema-column editors: the button that opens one, and its dialog. */
export const codeEditor = {
  /** Across the panel: the button names what it edits, so it takes no label of its own. */
  openButton: `${button.base} ${button.secondary} col-span-full w-full my-1`,
  /** What the value is edited as, above the button. */
  note: 'col-span-full px-1.5 text-[0.6875rem]/4 text-ink-muted',
  body: 'flex flex-col flex-1 min-h-0',
  label: `${dialog.label} block mb-1.5`,
  editorFrame: `flex-1 min-h-[50vh] w-full overflow-auto ${radius.field} bg-field border border-line-field
                focus-within:ring-[3px] focus-within:ring-accent/30 focus-within:border-accent/70`,
  editor: 'min-h-full font-mono text-sm/6 text-ink-strong',

  toolbar: 'flex items-center justify-between gap-3 mb-3',
  formats: 'flex items-center gap-4 text-sm text-ink-secondary',
  formatRadio: 'flex items-center gap-1.5 cursor-pointer',
  radio: 'size-3.5 accent-accent cursor-pointer',
  quietLink: `text-xs text-ink-muted hover:text-ink-strong cursor-pointer`,
  source: `${dialog.preview} font-mono text-xs text-ink-secondary overflow-auto`,
  table: `overflow-x-auto ${radius.card} ${surface.card} border border-line`,
  head: `text-left ${sectionLabel} bg-sunken`,
  headCell: 'px-2.5 py-2 font-semibold',
  row: `border-t ${divider.edge}`,
  cell: 'px-2.5 py-1',
  cellInput: 'w-full h-7 bg-transparent font-mono text-xs text-ink-strong focus:outline-none',
  rowButton: `inline-flex items-center justify-center size-6 ${radius.button} text-ink-faint enabled:hover:text-ink-strong
              enabled:hover:bg-hovered disabled:opacity-30 cursor-pointer`,
  removeButton: `inline-flex items-center justify-center size-6 ${radius.button} text-ink-faint hover:text-danger-700
                 hover:bg-danger-50 cursor-pointer`,
  empty: `px-2.5 py-4 text-center text-sm text-ink-muted italic`,
  tableFoot: `border-t ${divider.edge} p-1.5`,
  addButton: `${button.base} ${button.secondary}`,
} as const;

/** The inline inspector: the same fields in the same two-column grid as a section's, more compact. */
export const inline = {
  fields: 'grid grid-cols-[fit-content(6rem)_minmax(0,1fr)] gap-x-1.5 gap-y-0.5 items-start p-1.5 max-h-[45vh] overflow-y-auto',
  more: `flex items-center justify-between gap-1 mx-1.5 mb-1 px-1 py-0.5 rounded text-xs text-ink-muted
         hover:text-ink-strong hover:bg-hovered cursor-pointer transition-colors`,
} as const;

export const toggle = {
  button: button.icon,
  /** Mirrored: the glyph draws its panel on the left, and the inspector stands on the right. */
  icon: 'text-xl -scale-x-100',
} as const;
