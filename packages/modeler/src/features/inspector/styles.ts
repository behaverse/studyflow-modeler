import { button, dialog, divider, material, radius, sectionLabel, space, surface, textField, tip } from '@modeler/app/ui/styles';
import { ICONS } from '@modeler/app/icons';

/** A row of fields at rest (a list's item, a suggestion field): a value's faint fill, a field's while one is edited. */
const quietRow = `relative flex items-stretch rounded bg-sunken hover:bg-sunken-hover focus-within:bg-field
                  focus-within:ring-[3px] focus-within:ring-accent/30`;

export const inspector = {
  /* Under the nav bar's row, as the palette is on the left. */
  wrapper: 'fixed top-14 right-2 z-[220]',
  /** Width is set inline (see `features/inspector/panelWidth`): drag-resizable, so size is state, not a class. */
  panel: `relative ${material.panel} text-ink-strong max-h-[calc(100vh-4rem)] overflow-y-auto`,
  panelHidden: 'hidden',
  panelBody: 'w-full',
  /** A section's fields in a fieldset, so a review makes every one read-only at once: none of a fieldset's own frame. */
  fields: 'm-0 p-0 border-0 min-w-0',

  resizeHandle: `absolute top-0 bottom-0 left-0 w-1.5 -translate-x-1/2 z-10 cursor-col-resize touch-none
                 focus:outline-none group/resize
                 after:absolute after:inset-y-3 after:left-1/2 after:w-px after:-translate-x-1/2
                 after:bg-ink-strong/0 hover:after:bg-ink-strong/20 focus-visible:after:bg-ink-strong/40
                 after:transition-colors`,

  /** One line: the canvas's symbol, then the name. */
  headerTitle: 'flex items-center gap-1.5 text-sm font-semibold px-3 py-2.5 text-ink-strong tracking-tight',
  headerGlyph: 'shrink-0 text-base text-ink-secondary',
  headerName: 'min-w-0 truncate',
  /** A review's note, in the colour of what it marks as changed on the canvas. */
  headerReview: 'px-3 pb-1.5 -mt-1 text-xs text-warning-800',

  /** A section of the list: a rule above it, its title, which folds it, and its fields. */
  section: `border-t ${divider.edge}`,
  sectionToggle: `flex items-center gap-1 w-full h-7 px-2 text-xs font-medium text-ink-secondary hover:text-ink-strong
                  cursor-pointer focus:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-accent/30`,
  /** The caret points at a folded section's title, and down while its fields show. */
  sectionCaret: 'shrink-0 text-xs text-ink-faint transition-transform duration-100',
  sectionCaretOpen: 'rotate-90',
  /** A section's fields as one grid (`field.field`): the labels' column as wide as the longest of them, up to 7.5rem. */
  sectionBody: 'grid grid-cols-[fit-content(7.5rem)_minmax(0,1fr)] gap-x-2 gap-y-0.5 items-start px-2.5 pb-2',
} as const;

/**
 * A value at rest: a faint fill and no frame, as a property list draws it; a field again, with its frame and the focus
 * ring, while it is edited. One 24px row: a 20px line, 1px of padding and the 1px border above and below.
 */
const quiet = `rounded border border-transparent bg-sunken hover:bg-sunken-hover placeholder-ink-faint focus:bg-field focus:border-accent/70 focus:outline-none focus:ring-[3px] focus:ring-accent/30
               disabled:bg-transparent disabled:hover:bg-transparent disabled:text-ink-secondary disabled:cursor-default`;

export const field = {
  /**
   * A field is a row of its section's grid (`inspector.sectionBody`, `inline.fields`), whose columns it shares: its label in
   * the first, its value and what follows it in the second. A checkbox stands where a label does, at the column's end
   * by its own label, which stands where a value does; a list, or a text of paragraphs, runs across both under its
   * label (`wideLabel`).
   */
  field: 'col-span-full grid grid-cols-subgrid items-start gap-y-0.5 *:min-w-0',
  /** A section's fields, rows of the same grid. */
  section: 'col-span-full grid grid-cols-subgrid items-start gap-y-0.5',

  /** Muted, 24 tall beside a one-line value; a long one wraps rather than cuts. Hovered, it shows its help. */
  label: 'col-start-1 flex items-center gap-1 min-h-6 py-0.5 text-xs/5 text-ink-muted',
  /** The label of a list, or of a text of paragraphs: across the panel, its add button at the end. */
  wideLabel: 'col-span-full flex items-center justify-between gap-1 min-h-6 text-xs/5 text-ink-muted',
  labelActions: 'flex items-center gap-1',
  labelAddBtn: 'w-5 h-5 flex items-center justify-center rounded text-ink-faint hover:text-ink-strong hover:bg-hovered cursor-pointer',
  /** The link to what a field refers to (`GoTo`): before its label, or at the start of its row. */
  goTo: 'shrink-0 inline-flex items-center justify-center size-4 rounded text-xs text-ink-secondary enabled:hover:text-ink-strong cursor-pointer disabled:text-ink-faint disabled:cursor-default',
  /** A label's text, which shows the attribute's name and description while the pointer rests on it. */
  helpAnchor: 'min-w-0 break-words',
  helpTooltip: `fixed w-48 ${tip.help} z-[260]`,
  helpTooltipWide: `fixed w-64 ${tip.help} z-[260]`,
  helpTooltipName: 'font-mono text-xs font-bold text-paper',

  unit: `ml-1 text-ink-faint`,
  /** What a value says under itself: the value a placeholder stands for, what sets it. */
  note: 'col-start-2 px-1.5 text-[0.6875rem]/4 text-ink-muted',
  /** An attribute a Parameters object sets: dashed and dimmed, with the lock by its name, so it reads as not editable here. */
  overriddenInput: 'block min-h-6 px-1.5 py-px w-full rounded border border-dashed border-line-strong bg-sunken font-sans text-[0.8125rem]/5 text-ink-secondary cursor-not-allowed',
  overriddenSource: 'font-semibold text-ink underline decoration-dotted underline-offset-2 hover:text-ink-strong cursor-pointer',
  /** A field's text: one line, taller as `WrapInput` wraps it; in the value's column, under a checkbox's label too. */
  textInput: `col-start-2 block min-h-6 px-1.5 py-px w-full font-sans text-[0.8125rem]/5 text-ink-strong ${quiet}`,
  /** An element's id, shown to read and to copy: the code face, on the field's own faint ground (`idText`). */
  idInput: 'font-mono text-xs/5',
  /** A text that may be absent (`OptionalStringInput`): its field, and the button that empties it, at the field's end. */
  clearable: 'col-start-2 relative',
  clearableInput: 'pr-6',
  clear: 'absolute top-0 right-0 h-6 w-6 flex items-center justify-center rounded text-xs text-ink-faint hover:text-ink-strong cursor-pointer',
  /** What makes a `WrapInput` grow with its text rather than scroll it. */
  wrap: 'resize-none overflow-hidden [field-sizing:content] break-words',
  /** A text of paragraphs, across the panel under its label. */
  textArea: `col-span-full px-1.5 py-1 w-full font-sans text-[0.8125rem]/5 text-ink-strong ${quiet}`,

  /** A formula (`ExpressionRow`): its text as code across the value's column, beside its label and the row under it,
   *  where its language stands under the label. At rest, the names it reads that stand for something are drawn over
   *  the text as references (`reference`), the text itself under them; edited, it is text. */
  expressionField: 'relative min-w-0 row-span-2',
  expressionLanguage: 'col-start-1 justify-self-start -mt-1 text-[0.625rem]/3 font-medium tracking-wide hover:underline underline-offset-2',
  expressionInput: `block min-h-6 px-1.5 py-px w-full font-mono text-xs/5 ${quiet}`,
  expressionText: 'text-ink-strong',
  expressionUnder: 'absolute inset-0 text-transparent',
  expressionOver: `relative z-10 min-h-6 px-1.5 py-px rounded border border-transparent bg-sunken font-mono text-xs/5
                   text-ink-strong whitespace-pre-wrap break-words pointer-events-none`,
  /** A name a binding or a formula reads, drawn as the reference it is: a pill, one click from what it names. */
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

  /** A checkbox in a label's place, at its end beside its own label; 24 tall with its 4 above and below. */
  checkbox: 'group block justify-self-end my-1 size-4 rounded border border-line-checkbox bg-field data-[checked]:bg-accent data-[checked]:border-accent data-[disabled]:opacity-60',
  checkboxIcon: 'stroke-on-accent opacity-0 group-data-[checked]:opacity-100',
  /** A checkbox's label in a value's place, its text where a value's text starts (inside the same 1px border). */
  checkLabel: 'flex items-center min-h-6 px-1.5 border border-transparent text-[0.8125rem]/5 text-ink cursor-pointer',
  /** The literals of an enum list, a checkbox each, in the value's place. */
  checkList: 'flex flex-col',
  checkItem: 'flex items-center gap-2 min-h-6 px-1.5',
  checkItemLabel: 'text-[0.8125rem]/5 text-ink cursor-pointer',

  arrayList: 'col-span-full flex flex-col gap-0.5',
  /** A list's items (an array's, a checklist's, the properties), across the panel under its label, a row each. */
  boxList: 'col-span-full flex flex-col gap-0.5',
  listRow: quietRow,

  dataFlowRow: 'flex items-center gap-1.5',
  /** A binding: the name it binds, a `reference`, and the part to edit, a field of code; nothing round the two. */
  bindRow: 'flex items-start gap-1',
  /** A flex box, so the pill sits at its 3px and not on a line of text; a long name is cut, which leaves the field room. */
  bindReference: 'flex mt-[3px] min-w-0 max-w-[55%] shrink-0',
  dataFlowBindInput: `flex-1 min-w-0 px-1.5 py-px font-mono text-xs/5 text-ink-strong resize-none [field-sizing:content] break-words placeholder:truncate ${quiet}`,
  dataFlowEquals: 'shrink-0 self-start py-0.5 px-0.5 font-mono text-xs/5 text-ink-faint select-none',
  /** Data a step reads or writes along an association the file gives no id, which no edit can name: dashed, as what is not edited here. */
  dataFlowValue: `flex-1 min-w-0 flex flex-wrap items-center gap-1 px-1.5 py-px rounded border border-dashed border-line-field font-mono italic text-xs/5 text-ink-muted break-words`,
  dataFlowText: 'min-w-0',

  /** A suggestion field alone, in a value's place. */
  stateRow: quietRow,
  stateNameInput: 'flex-1 min-w-0 px-1.5 py-0.5 bg-transparent border-0 font-sans text-[0.8125rem]/5 text-ink-strong placeholder-ink-faint focus:outline-none',
  stateTypeField: 'relative shrink-0 flex items-stretch w-[7rem] border-l border-line',
  /** A suggestion field alone in its row: the store a data store reference shows. */
  stateSuggestWide: 'relative flex-1 min-w-0 flex items-stretch',
  stateTypeInput: 'w-full min-w-0 pl-1.5 pr-5 py-0.5 bg-transparent border-0 font-mono text-xs/5 text-ink-muted placeholder-ink-faint placeholder:italic focus:outline-none',
  stateTypeChevronBtn: 'absolute top-0 right-0 h-full w-5 flex items-center justify-center text-ink-faint hover:text-ink-strong cursor-pointer',
  stateTypeChevron: `${ICONS.caretDown} shrink-0 text-[0.6875rem] text-ink-faint`,
  stateTypeOptions: `z-[240] w-max min-w-[var(--input-width)] max-w-[15rem] max-h-56 overflow-auto ${material.menu} ${space.list} focus:outline-none ${space.anchor}`,
  stateTypeOption: 'px-2.5 py-1.5 rounded-md font-mono text-sm text-ink truncate data-[focus]:bg-hovered data-[selected]:font-semibold cursor-pointer',
  stateTypeUntyped: `font-sans italic text-ink-muted`,
  stateTypeNew: `font-sans text-ink-muted`,
  /** A property the Parameters wired into the sub-process set: the value where a declared one's type sits, no remove. */
  stateLocked: 'flex items-center gap-1.5 min-h-6 rounded border border-dashed border-line-strong bg-sunken px-1.5 font-sans text-[0.8125rem]/5 text-ink-secondary cursor-not-allowed',
  stateLockedValue: `ml-auto truncate text-ink-muted`,
  stateRemoveBtn: 'shrink-0 w-6 flex items-center justify-center rounded text-ink-faint hover:text-ink-strong hover:bg-hovered cursor-pointer',
} as const;

/** The inspector's editors of code and of a schema's columns: the button that opens one, and what its dialog (`Modal`)
 *  holds, on the shared fields, cards and buttons. */
export const codeEditor = {
  /** Across the panel: the button names what it edits, so it takes no label of its own. */
  openButton: `${button.base} ${button.secondary} col-span-full w-full my-1`,
  /** What the button edits the value as, across the panel above it. */
  note: 'col-span-full px-1.5 text-[0.6875rem]/4 text-ink-muted',
  body: 'flex flex-col flex-1 min-h-0',
  label: `${dialog.label} block mb-1.5`,
  selectWrapper: 'relative',
  select: `w-full ${textField.select}`,
  selectChevron: `${ICONS.caretDown} ${textField.chevron}`,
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

/**
 * The inline inspector (`InlineInspector.tsx`): the inspector's own fields (`field`) as a compact property list, in a
 * grid of the same two columns as a section's (`inspector.sectionBody`), the labels' up to 6rem.
 */
export const inline = {
  fields: 'grid grid-cols-[fit-content(6rem)_minmax(0,1fr)] gap-x-1.5 gap-y-0.5 items-start p-1.5 max-h-[45vh] overflow-y-auto',
  more: `flex items-center justify-between gap-1 mx-1.5 mb-1 px-1 py-0.5 rounded text-xs text-ink-muted
         hover:text-ink-strong hover:bg-hovered cursor-pointer transition-colors`,
} as const;

/** The inspector's toggle, at the nav bar's end while editing: a simulation or a replay hides it with the inspector. */
export const toggle = {
  button: button.icon,
  /** Mirrored: the glyph draws its panel on the left, and the inspector stands on the right. */
  icon: 'text-xl -scale-x-100',
} as const;
