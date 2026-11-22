import { expect, test } from '@playwright/test';

import { APP_MENU, COMMANDS, commandById, commandForKey, type CommandContext } from '@modeler/app/commands/table';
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

test('the app menu names commands the table holds', () => {
  for (const id of APP_MENU.flat()) expect(() => commandById(id)).not.toThrow();
});
