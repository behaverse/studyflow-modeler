import { useContext, useEffect, useMemo } from 'react';
import type { FontPatch, TextAlign } from '@canvas/index.ts';
import { eventDefinitionTypeOf } from '@core/element';
import { toLocalName } from '@core/naming';
import { humanizeLabel } from '@core/notation';
import { useCell } from '@modeler/app/cell';
import { ModeContext } from '@modeler/app/contexts';
import { useModeler } from '@modeler/app/useModeler';
import { executeCommand } from '@modeler/commandBus';
import { useRevision } from '@modeler/app/editor/hooks';
import { ADD_HERE_MENU, APPEND_MENU, COLOR_MENU, INSERT_MENU, REPLACE_MENU, closePopupMenu, openMenu, type PopupMenuId } from '@modeler/features/palette/popupMenus';
import { ICONS } from '@modeler/app/icons';
import { addEntries, byKind } from '@modeler/features/palette/catalog';
import { usePinned } from '@modeler/features/palette/pins';
import { BLACK_TEXT, ELEMENT_COLORS, DEFAULT_FILL, DEFAULT_STROKE } from '@modeler/app/shape/colors';
import { addMenu } from '@modeler/features/palette/popup/addMenu';
import { PopupMenu, type PopupMenuModel, type PopupMenuItem } from '@modeler/features/palette/popup/PopupMenu';
import { t } from '@modeler/app/i18n';


const ALIGNMENTS: { align: TextAlign; glyph: string; label: string }[] = [
  { align: 'left', glyph: ICONS.alignLeft, label: t('Align left') },
  { align: 'center', glyph: ICONS.alignCenter, label: t('Align center') },
  { align: 'right', glyph: ICONS.alignRight, label: t('Align right') },
];

/** A caption's ink: black and the element palette's own strokes. With none picked, text takes the element's stroke. */
const INKS: { label: string; color: string }[] = [
  { label: t('Black'), color: BLACK_TEXT },
  ...ELEMENT_COLORS.flatMap((color) => (color.stroke ? [{ label: color.label, color: color.stroke }] : [])),
];

/** The Add panel's openers in place. It adds only where the tools show: not while a simulation, a replay or a review holds the study. */
const ADDS: readonly PopupMenuId[] = [ADD_HERE_MENU, APPEND_MENU, INSERT_MENU];

export function PopupMenus() {
  const modeler = useModeler();
  const open = useCell(openMenu);
  /** Followed so the Add panel's pins show a click at once. */
  const pinned = usePinned();
  const { mode } = useContext(ModeContext);
  // An Add panel asked for outside editing is not shown, and is let go; so is one open as editing stops.
  const refused = open !== null && mode !== 'edit' && ADDS.includes(open.id);
  useEffect(() => {
    if (refused) closePopupMenu();
  }, [refused]);
  /** The style menu stays open over an edit, so its toggles read the font again with the study. */
  const revision = useRevision(modeler);

  // A drill-down, and any replacement of the document (a load, an undo, a redo), invalidates the snapshotted selection.
  useEffect(() => {
    const stops = [
      modeler.canvas.on('scope', closePopupMenu),
      modeler.study.on('change', ({ cause }) => { if (cause !== 'edit') closePopupMenu(); }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [modeler]);

  const menu = useMemo<PopupMenuModel | null>(() => {
    if (!open) return null;
    const { id: providerId, position, options, ids } = open;
    const { study } = modeler;

    if (providerId === COLOR_MENU) {
      // A caption is styled through the element it names, which is what `SetFont`
      // and `SetColor` both resolve a label to; read the state back the same way.
      const first = ids[0] === undefined ? undefined : study.get(ids[0]);
      const styled = first?.kind === 'label' && first.owner !== undefined ? study.get(first.owner) : first;
      const font = styled?.font;
      const setFont = (patch: FontPatch): void => {
        executeCommand(modeler, { type: 'SetFont', ids: [...ids], font: patch });
      };
      const empty = ids.length === 0;
      // A connection carries only a stroke, so that is the half of a swatch it is set to.
      const painted = styled?.kind === 'edge' ? styled?.stroke : styled?.fill;
      const paintOf = (color: { fill?: string; stroke?: string }): string | undefined =>
        (styled?.kind === 'edge' ? color.stroke : color.fill)?.toLowerCase();
      return {
        title: options?.title ?? t('Style'),
        width: options?.width ?? 220,
        variant: 'swatches',
        emptyText: 'Select an element first',
        sections: empty ? [] : [
          {
            id: 'element-colors',
            name: t('Element'),
            items: ELEMENT_COLORS.map((color): PopupMenuItem => ({
              id: `${color.label.toLowerCase()}-color`,
              label: color.label,
              swatch: { fill: color.fill ?? DEFAULT_FILL, stroke: color.stroke ?? DEFAULT_STROKE },
              pressed: (painted ?? undefined) === paintOf(color),
              keepOpen: true,
              onSelect: () => {
                // The swatches are the app's only route to `SetColor`; the handler
                // reaches the diagram through the `Editor` facade like every other.
                executeCommand(modeler, { type: 'SetColor', ids: [...ids], color });
              },
            })),
          },
          {
            id: 'text-style',
            name: t('Text'),
            items: [
              ...ALIGNMENTS.map(({ align, glyph, label }): PopupMenuItem => ({
                id: `align-${align}`,
                label: label,
                glyph,
                pressed: font?.align === align,
                keepOpen: true,
                // Picking the alignment it already has puts it back to the element's own default.
                onSelect: () => setFont({ align: font?.align === align ? null : align }),
              })),
              {
                id: 'bold',
                label: t('Bold'),
                glyph: ICONS.textBold,
                pressed: !!font?.bold,
                keepOpen: true,
                onSelect: () => setFont({ bold: !font?.bold }),
              },
              {
                id: 'italic',
                label: t('Italic'),
                glyph: ICONS.textItalic,
                pressed: !!font?.italic,
                keepOpen: true,
                onSelect: () => setFont({ italic: !font?.italic }),
              },
            ],
          },
          {
            id: 'text-colors',
            name: t('Text color'),
            items: INKS.map(({ label, color }): PopupMenuItem => ({
              id: `${label.toLowerCase()}-text-color`,
              label,
              swatch: { fill: color, stroke: color },
              pressed: font?.color === color.toLowerCase(),
              keepOpen: true,
              // Picking the ink it already has puts it back to the element's stroke.
              onSelect: () => setFont({ color: font?.color === color.toLowerCase() ? null : color }),
            })),
          },
        ],
      };
    }

    if (providerId === ADD_HERE_MENU) return addMenu(modeler, { kind: 'point', at: position.cursor }, pinned, position);
    if (providerId === INSERT_MENU) {
      const flow = options?.subject === undefined ? undefined : study.get(options.subject);
      if (flow?.kind !== 'edge' || flow.source === undefined || flow.target === undefined) return null;
      const nameOf = (id: string): string => {
        const record = study.get(id);
        return record?.name?.trim() || humanizeLabel(toLocalName(record?.extension ?? record?.type ?? id));
      };
      return addMenu(modeler, { kind: 'flow', id: flow.id, from: flow.source, between: [nameOf(flow.source), nameOf(flow.target)] }, pinned, position);
    }

    const isReplace = providerId === REPLACE_MENU;
    const source = ids[0] === undefined ? undefined : study.get(ids[0]);
    if (!source) {
      return {
        title: options?.title ?? t(isReplace ? 'Change element' : 'Append element'),
        width: options?.width ?? 260,
        sections: [],
        emptyText: 'Select an element first',
      };
    }

    if (!isReplace) {
      const name = source.name?.trim() || humanizeLabel(toLocalName(source.extension ?? source.type));
      return addMenu(modeler, { kind: 'element', id: source.id, name }, pinned, position);
    }

    // The Add panel's elements, filed the same way, trimmed to what the editor accepts in this element's place, and
    // without the element's own type, which would change nothing.
    const currentDefinition = eventDefinitionTypeOf(study.element(source.id));
    const offered = addEntries(study.model.metamodel.catalog).filter((entry) => (
      !entry.template
      && !(entry.bpmnType === source.type && entry.extensionType === source.extension
        && eventDefinitionTypeOf(entry.attributes as never) === currentDefinition)
      && study.can('replace', { id: source.id, type: entry.bpmnType }).ok
    ));
    return {
      title: options?.title ?? t('Change element'),
      width: options?.width ?? 260,
      search: options?.search,
      sections: byKind(offered).map(({ kind, entries }) => ({
        id: kind,
        name: kind,
        items: entries.map((entry): PopupMenuItem => ({
          id: entry.id,
          label: entry.label,
          icon: entry.icon,
          keywords: entry.keywords,
          ...(entry.skill ? { tag: entry.skill.name } : {}),
          title: t('Change to {label}', { label: entry.label }),
          onSelect: () => {
            executeCommand(modeler, {
              type: 'ReplaceElement',
              id: source.id,
              bpmnType: entry.bpmnType,
              extensionType: entry.extensionType,
              attributes: entry.attributes,
            });
          },
        })),
      })),
      emptyText: 'Nothing can replace this element',
    };
    // `revision` is read for its dependency alone: it re-runs the build so the style
    // menu's toggles show the font the last click wrote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, modeler, revision, pinned]);

  if (!open || refused || !menu) return null;
  return <PopupMenu anchor={open.position} menu={menu} onClose={closePopupMenu} />;
}
