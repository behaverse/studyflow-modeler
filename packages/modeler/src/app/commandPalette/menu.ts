import { executeCommand } from '@modeler/app/editor/bus';
import { offeredCommands, performCommand, shownCommand, type CommandContext } from '@modeler/app/commands/table';
import { ICONS } from '@modeler/app/icons';
import { elementGlyph } from '@modeler/app/draw/icons';
import type { PaletteCommand } from '@modeler/app/commandPalette/types';
import type { Editor } from '@modeler/app/editor/port';
import { elementLabel, typeLabel } from '@modeler/app/elementLabel';

/** Every shape and every named flow of the study, as a row that shows it, in the glyph the canvas draws on it: found by
 * name, id or type, and named as a person reads it, its type beside its name. */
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
        action: () => executeCommand(modeler, { type: 'GoToElement', id: record.id }),
      };
    });
}

/** The app's commands offered now (`app/commands/table.ts`), as the palette lists them. */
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
