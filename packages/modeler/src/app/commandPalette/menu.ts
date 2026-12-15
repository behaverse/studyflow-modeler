import { goToElement } from '@modeler/app/shape/goToElement';
import { offeredCommands, performCommand, shownCommand, type CommandContext } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { elementGlyph } from '@modeler/app/draw/icons';
import type { PaletteCommand } from '@modeler/app/commandPalette/types';
import type { Editor } from '@modeler/app/editor/port';
import { elementLabel, typeLabel } from '@modeler/app/elementLabel';

export function buildElementEntries(modeler: Editor): PaletteCommand[] {
  const { catalog } = modeler.study.model.metamodel;
  return modeler.study.list()
    .filter((record) => record.kind === 'node' || !!record.name?.trim())
    .map((record) => {
      const type = record.extension ?? record.type;
      const named = !!record.name?.trim();
      const element = modeler.study.element(record.id);
      return {
        id: `element-${record.id}`,
        group: 'Elements',
        label: elementLabel(record.name, type),
        hint: named ? typeLabel(type) : undefined,
        icon: element ? elementGlyph(catalog, element) : ICONS.square,
        keywords: `${record.id} ${type} ${typeLabel(type)}`,
        action: () => goToElement(modeler, record.id),
      };
    });
}

export function buildPaletteCommands(context: CommandContext): PaletteCommand[] {
  return offeredCommands(context).map((command) => ({
    ...shownCommand(command, context),
    group: command.group,
    shortcut: command.paletteKey,
    searchOnly: command.searchOnly,
    family: command.family,
    choice: command.choice,
    action: () => performCommand(context, command.id),
  }));
}
