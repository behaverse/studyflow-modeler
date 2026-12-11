import { button, divider, material, sectionLabel, space, textField } from '@modeler/app/ui/styles';

/** Run's question, on the shared menu, fields and buttons. */
export const run = {
  /** Over the composer's right end, where Run sits. */
  card: `absolute bottom-full right-0 mb-1.5 z-[240] w-80 max-h-96 overflow-y-auto ${space.list} ${material.menu}`,
  /** The values the study expects of its link: a name and a field each, the names as wide as the longest. */
  fields: 'grid grid-cols-[fit-content(9rem)_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 px-2.5 pt-0.5 pb-2.5',
  fieldName: 'min-w-0 break-words text-xs text-ink-muted',
  fieldInput: `min-w-0 ${textField.input}`,
  /** What the runner refuses of the study with those values, under the fields. */
  stopped: `${sectionLabel} ${space.listLabel} border-t ${divider.edge}`,
  footer: `flex justify-end gap-1.5 px-1.5 pt-2 pb-0.5 mt-1 border-t ${divider.edge}`,
  cancel: `${button.base} ${button.secondary}`,
  runAnyway: `${button.base} ${button.primary}`,
} as const;
