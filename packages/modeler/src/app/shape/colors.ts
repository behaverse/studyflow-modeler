/**
 * The studyflow element palette: six colours, defined once.
 *
 * The `color-picker` popup's swatch grid and the inspector's colour fields render from this one list, so the two
 * cannot drift.
 *
 * `study/color.ts::normalizeColor` in the canvas accepts `#rgb`, `#rrggbb` and `rgb(r,g,b)` and throws on anything
 * else, so never put a CSS colour name here. `undefined` clears the colour (the canvas's `setColor` reads falsy as
 * "remove").
 */

import { INK } from '@canvas/index.ts';
import { t } from '@modeler/app/i18n';

export type ElementColor = {
  label: string;
  fill: string | undefined;
  stroke: string | undefined;
};

export const ELEMENT_COLORS: ElementColor[] = [
  { label: t('Default'), fill: undefined, stroke: undefined },
  { label: t('Blue'),    fill: '#DDE8FA', stroke: '#728CB9' },
  { label: t('Orange'),  fill: '#FBE7CF', stroke: '#CE9D35' },
  { label: t('Green'),   fill: '#D9E7D6', stroke: '#8CB26E' },
  { label: t('Red'),     fill: '#F1D0CD', stroke: '#AC5A54' },
  { label: t('Purple'),  fill: '#DFD5E6', stroke: '#9174A3' },
];

/** The canvas's ink, for text set black on a coloured element, whose text otherwise takes its stroke. */
export const BLACK_TEXT = INK.text;

/** The colours the "Default" swatch shows: what the canvas draws an element in when it has none of its own. */
export const DEFAULT_FILL = INK.fill;
export const DEFAULT_STROKE = INK.stroke;
