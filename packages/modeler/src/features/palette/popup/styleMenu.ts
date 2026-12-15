import { INK, type FontPatch, type TextAlign } from '@canvas/index.ts';
import type { Editor } from '@modeler/app/editor/port';
import { ICONS } from '@modeler/app/icons';
import { t } from '@modeler/app/i18n';
import type { PopupMenuItem, PopupMenuModel } from '@modeler/features/palette/popup/PopupMenu';

/** The canvas reads `#rgb`, `#rrggbb` or `rgb(r,g,b)`, never a CSS name; `undefined` clears a colour. */
export const ELEMENT_COLORS: { label: string; fill: string | undefined; stroke: string | undefined }[] = [
  { label: t('Default'), fill: undefined, stroke: undefined },
  { label: t('Blue'),    fill: '#DDE8FA', stroke: '#728CB9' },
  { label: t('Orange'),  fill: '#FBE7CF', stroke: '#CE9D35' },
  { label: t('Green'),   fill: '#D9E7D6', stroke: '#8CB26E' },
  { label: t('Red'),     fill: '#F1D0CD', stroke: '#AC5A54' },
  { label: t('Purple'),  fill: '#DFD5E6', stroke: '#9174A3' },
];

const ALIGNMENTS: { align: TextAlign; glyph: string; label: string }[] = [
  { align: 'left', glyph: ICONS.alignLeft, label: t('Align Left') },
  { align: 'center', glyph: ICONS.alignCenter, label: t('Align Center') },
  { align: 'right', glyph: ICONS.alignRight, label: t('Align Right') },
];

/** With none picked, a caption takes the element's stroke. */
const INKS: { label: string; color: string }[] = [
  { label: t('Black'), color: INK.text },
  ...ELEMENT_COLORS.flatMap((color) => (color.stroke ? [{ label: color.label, color: color.stroke }] : [])),
];

/** Each toggle stays open over its edit, and picking what an element already has puts back its default. */
export function styleMenu({ study }: Editor, ids: readonly string[]): PopupMenuModel {
  // A caption is styled through the element it names, as `study.style` resolves a label; read it back the same way.
  const first = ids[0] === undefined ? undefined : study.get(ids[0]);
  const styled = first?.kind === 'label' && first.owner !== undefined ? study.get(first.owner) : first;
  const font = styled?.font;
  const setFont = (patch: FontPatch): void => { study.style({ ids: [...ids], font: patch }); };
  // A connection carries only a stroke, so that is the half of a swatch it is set to.
  const painted = styled?.kind === 'edge' ? styled.stroke : styled?.fill;
  const paintOf = (color: { fill?: string; stroke?: string }): string | undefined =>
    (styled?.kind === 'edge' ? color.stroke : color.fill)?.toLowerCase();
  const toggle = (id: string, label: string, glyph: string, on: boolean, patch: FontPatch): PopupMenuItem =>
    ({ id, label, glyph, pressed: on, keepOpen: true, onSelect: () => setFont(patch) });

  return {
    title: t('Style'),
    width: 220,
    variant: 'swatches',
    emptyText: t('Select an element first'),
    sections: ids.length === 0 ? [] : [
      {
        id: 'element-colors',
        name: t('Element'),
        items: ELEMENT_COLORS.map((color): PopupMenuItem => ({
          id: `${color.label.toLowerCase()}-color`,
          label: color.label,
          swatch: { fill: color.fill ?? INK.fill, stroke: color.stroke ?? INK.stroke },
          pressed: (painted ?? undefined) === paintOf(color),
          keepOpen: true,
          // A caption paints in its owner's colour, so colouring a label colours the element it names.
          onSelect: () => { study.style({ ids: [...ids], ...color }); },
        })),
      },
      {
        id: 'text-style',
        name: t('Text'),
        items: [
          ...ALIGNMENTS.map(({ align, glyph, label }) =>
            toggle(`align-${align}`, label, glyph, font?.align === align, { align: font?.align === align ? null : align })),
          toggle('bold', t('Bold'), ICONS.textBold, !!font?.bold, { bold: !font?.bold }),
          toggle('italic', t('Italic'), ICONS.textItalic, !!font?.italic, { italic: !font?.italic }),
        ],
      },
      {
        id: 'text-colors',
        name: t('Text Color'),
        items: INKS.map(({ label, color }): PopupMenuItem => ({
          id: `${label.toLowerCase()}-text-color`,
          label,
          swatch: { fill: color, stroke: color },
          pressed: font?.color === color.toLowerCase(),
          keepOpen: true,
          onSelect: () => setFont({ color: font?.color === color.toLowerCase() ? null : color }),
        })),
      },
    ],
  };
}
