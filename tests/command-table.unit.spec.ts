import { expect, test } from '@playwright/test';

import { APP_MENU, COMMANDS, commandById, commandForKey, shownCommand, type CommandContext } from '@modeler/app/commands/table';
import { paletteRows, targetsOf, type PaletteCommand, type PaletteRow } from '@modeler/app/commandPalette/types';
import { SIMULATION_COMMANDS } from '@modeler/features/simulation/table';

/** The state a key is pressed in; nothing a key resolution reaches is called. */
function contextOf(state: Partial<CommandContext>): CommandContext {
  return { isSimulating: false, isPaused: false, documents: [], ...state } as CommandContext;
}

function press(key: string, { mod = false, shift = false } = {}) {
  return { key, metaKey: mod, ctrlKey: false, altKey: false, shiftKey: shift };
}

const LINKED = { fileName: 'study.studyflow.yaml' };

const KEYS: [string, Partial<CommandContext>, ReturnType<typeof press>, string | undefined][] = [
  ['⌘S writes into the file the study was opened from or linked to', LINKED, press('s', { mod: true }), 'save'],
  ['⌘S asks where to save while there is no such file', {}, press('s', { mod: true }), 'save-as'],
  ['⌘⇧S asks, a file linked or not', LINKED, press('S', { mod: true, shift: true }), 'save-as'],
  ['Space holds or resumes a simulation', { isSimulating: true }, press(' '), 'simulation-pause'],
  ['→ steps a simulation', { isSimulating: true, isPaused: true }, press('ArrowRight'), 'simulation-step'],
  ['Space and → are the page\'s own while nothing simulates', {}, press(' '), undefined],
];

for (const [title, state, event, id] of KEYS) {
  test(`keys: ${title}`, () => {
    expect(commandForKey([...COMMANDS, ...SIMULATION_COMMANDS], contextOf(state), event)?.id).toBe(id);
  });
}

test('a command\'s keys are what a menu writes for it, a cap each and no joiner between them', () => {
  for (const command of [...COMMANDS, ...SIMULATION_COMMANDS].filter(({ keys }) => keys?.length)) {
    const { hint, keys } = shownCommand(command, contextOf({}));
    expect(keys, command.id).toHaveLength(1 + Number(Boolean(command.keys![0].mod)) + Number(Boolean(command.keys![0].shift)));
    // `Ctrl+⇧S` off a Mac: the cap says `Ctrl`, and the row's gap stands for the plus.
    expect(keys!.join(''), command.id).toBe(hint!.replace('+', ''));
  }
});

test('the app menu names commands the table holds', () => {
  for (const id of APP_MENU.flat()) expect(() => commandById(id)).not.toThrow();
});

test('the palette lists a family of commands on one row until something is typed: its own command, then its choices', () => {
  const SHOW = { id: 'show', label: 'Show', icon: '' };
  const LAYOUT = { id: 'layout', label: 'Auto Layout', icon: '' };
  const command = (id: string, more: Partial<PaletteCommand> = {}): PaletteCommand => ({ id, group: 'View', label: id, icon: '', action: () => undefined, ...more });
  const commands = [
    command('zoom'),
    command('layout', { family: LAYOUT }),
    command('layout-across', { family: LAYOUT, choice: 'Horizontal' }),
    command('schedule', { family: SHOW, choice: 'Schedule' }),
    command('other'),
    command('checklist', { family: SHOW, choice: 'Checklist' }),
  ];
  // What a press can run in each row, in the order the arrow keys walk it.
  const walked = (rows: PaletteRow[]) => rows.map((row) => `${row.label}: ${targetsOf(row).map(({ id }) => id).join(' ')}`);
  // A family stands where the first of its commands does; one with no command of its own is its choices alone.
  expect(walked(paletteRows(commands, true))).toEqual(['zoom: zoom', 'Auto Layout: layout layout-across', 'Show: schedule checklist', 'other: other']);
  // Searched, every command is found under its own name.
  expect(walked(paletteRows(commands, false))).toEqual(commands.map(({ id }) => `${id}: ${id}`));
});
