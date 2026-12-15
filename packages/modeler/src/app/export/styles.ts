import { choice, dialog as d, divider, textField } from '@modeler/app/ui/styles';

/** The Save dialog's look, which a plugin's destination panel wears too. */
export const saveDialog = {
  row: 'flex items-center gap-3',
  rowLabel: `text-sm font-medium text-ink-secondary shrink-0 w-16`,
  selectBox: 'relative flex-1 min-w-0',
  /** A number among words: the TIFF's width on paper, and its dots per inch. */
  numberField: `w-20 text-right ${textField.input}`,
  inline: 'flex-1 flex flex-wrap items-center gap-2 text-sm text-ink-secondary',

  segmented: `flex-1 ${choice.track}`,

  fields: `mt-4 pt-4 border-t ${divider.edge} space-y-4`,
  footer: `${d.footer} justify-between`,
  filename: `font-mono text-xs text-ink-muted truncate`,
  primaryBtn: d.primaryBtn,
  error: `${d.error} mt-2`,
  status: 'text-xs text-ink-muted mt-2',
} as const;
