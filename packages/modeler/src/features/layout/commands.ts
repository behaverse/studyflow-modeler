/**
 * Auto Layout: the study laid out afresh in one of the canvas's formats (`study.layout`). This module is all of it in
 * the modeler: the formats as the palette lists them, and the command that runs one.
 */
import type { LayoutFormat } from '@canvas/index.ts';
import { notify } from '@modeler/app/noticeStore';
import type { Editor } from '@modeler/app/editor/port';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';

/** The formats, in the order the palette lists them: each part whichever way reads best, then the flow across the page,
 *  and down it. `choice` names a format among the others, on the one row the unsearched palette gives them. */
export const LAYOUT_FORMATS: readonly { format: LayoutFormat; label: string; choice?: string; icon: string; keywords: string }[] = [
  { format: 'mixed', label: t('Auto Layout'), icon: ICONS.layout, keywords: 'tidy arrange clean up mixed readable best fit wrap lines' },
  { format: 'horizontal', label: t('Auto Layout: Horizontal'), choice: t('Horizontal'), icon: ICONS.layoutHorizontal, keywords: 'tidy arrange clean up across left to right' },
  { format: 'vertical', label: t('Auto Layout: Vertical'), choice: t('Vertical'), icon: ICONS.layoutVertical, keywords: 'tidy arrange clean up down top to bottom' },
];

export type AutoLayoutCommand = {
  type: 'AutoLayout';
  format: LayoutFormat;
};

/** Lay the study out afresh in `format`, as one edit, and fit it. A format the study cannot take says why. */
export function runAutoLayout(modeler: Editor, command: AutoLayoutCommand): void {
  const result = modeler.study.layout({ format: command.format });
  const { label } = LAYOUT_FORMATS.find(({ format }) => format === command.format)!;
  if (!result.ok) notify('warning', t('{label} did not run: {reason}.', { label, reason: result.reason ?? '' }));
  else modeler.canvas.zoom('fit');
}
