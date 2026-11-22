import { executeCommand } from '@modeler/commandBus';
import { offeredCommands, performCommand, shownCommand, type CommandContext } from '@modeler/commands/table';
import { ICONS } from '@modeler/icons';
import { getPaletteIconForBpmnType } from '@modeler/palette/groups';
import type { PaletteCommand } from '@modeler/commandPalette/types';
import type { Editor } from '@modeler/editor/port';
import { toLocalName } from '@core/naming';

/** Every shape and every named flow of the study, as a row that shows it: found by name, id or type. */
export function buildElementEntries(modeler: Editor): PaletteCommand[] {
  return modeler.study.list()
    .filter((record) => record.kind === 'node' || !!record.name?.trim())
    .map((record) => {
      const type = toLocalName(record.extension ?? record.type);
      return {
        id: `element-${record.id}`,
        group: 'Elements',
        label: record.name?.trim() || record.id,
        hint: type,
        icon: getPaletteIconForBpmnType(record.type) ?? ICONS.square,
        keywords: `${record.id} ${type}`,
        action: () => executeCommand(modeler, { type: 'GoToElement', id: record.id }),
      };
    });
}

/** The app's commands offered now (`commands/table.ts`), as the palette lists them. */
export function buildPaletteCommands(context: CommandContext): PaletteCommand[] {
  return offeredCommands(context).map((command) => ({
    ...shownCommand(command, context),
    group: command.group,
    shortcut: command.paletteKey,
    searchOnly: command.searchOnly,
    action: () => performCommand(context, command.id),
  }));
}
