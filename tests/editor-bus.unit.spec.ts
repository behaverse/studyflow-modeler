import { expect, test } from '@playwright/test';

import { CommandBus } from '@modeler/app/editor/bus';

test('a command is run by the one handler of its type, whose answer is the command\'s', async () => {
  const bus = new CommandBus();
  bus.handle('Undo', async (command: { type: string }) => `ran ${command.type}`);

  expect(await bus.send<string>({ type: 'Undo' })).toBe('ran Undo');
  await expect(bus.send({ type: 'Nope' }), 'no handler').rejects.toThrow(/no handler/);
  // Two features exporting one `runX` is a mistake found as the bus is connected, not when the command is sent.
  expect(() => bus.handle('Undo', () => undefined), 'a second handler').toThrow(/already has a handler/);
});
