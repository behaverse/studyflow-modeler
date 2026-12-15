import type { ElementRecord } from '@canvas/index.ts';
import { eventDefinitionTypeOf } from '@core/element';
import type { Editor } from '@modeler/app/editor/port';
import { newShape } from '@modeler/app/shape/add';
import { t } from '@modeler/app/i18n';
import { addEntries, byKind } from '@modeler/features/palette/catalog';
import type { PopupMenuItem, PopupMenuModel } from '@modeler/features/palette/popup/PopupMenu';

/** Leaves out the element's own type, which would change nothing, and templates, which add more than one element. */
export function replaceMenu({ study, canvas }: Editor, source: ElementRecord): PopupMenuModel {
  const currentDefinition = eventDefinitionTypeOf(study.element(source.id));
  const offered = addEntries(study.model.metamodel.catalog).filter((entry) => (
    !entry.template
    && !(entry.bpmnType === source.type && entry.extensionType === source.extension
      && eventDefinitionTypeOf(entry.attributes as never) === currentDefinition)
    && study.can('replace', { id: source.id, type: entry.bpmnType }).ok
  ));
  return {
    title: t('Change Element'),
    width: 260,
    sections: byKind(offered).map(({ kind, entries }) => ({
      id: kind,
      name: kind,
      items: entries.map((entry): PopupMenuItem => ({
        id: entry.id,
        label: entry.label,
        icon: entry.icon,
        keywords: entry.keywords,
        ...(entry.plugin ? { tag: entry.plugin.name } : {}),
        title: t('Change to {label}', { label: entry.label }),
        // Retyped in place, keeping its name, position and flows, and selected under its new id.
        onSelect: () => {
          const { id } = study.replace({ id: source.id, ...newShape(entry) });
          if (id !== undefined) canvas.select(id);
        },
      })),
    })),
    emptyText: t('Nothing can replace this element'),
  };
}
