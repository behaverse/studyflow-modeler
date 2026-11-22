/**
 * The editor's command bus, held as `Editor.commands`. A command is a message `{ type, ... }` that the one handler of
 * its type runs: boot makes each `runX` of the core's modules (`app/bus.ts`) and of each feature's `bus` the handler of
 * `X`, and anything holding the bus may send one, the canvas's events among them (`app/editor/mount.ts`). It carries
 * nothing else: what the canvas and the study have to say, they say to whoever subscribes to them.
 *
 * This module imports nothing but types, so a module that sends a command loads where the handlers' modules cannot
 * (the unit specs, which run without Vite).
 */

import type { CommandResult, ControllerCommand } from '@modeler/features/index.ts';

/** A command: its `type`, and whatever its handler reads. */
export type Command = { type: string } & Record<string, unknown>;

/** What runs the commands of one type; what it returns is the command's result. */
export type CommandHandler = (command: any) => unknown;

export class CommandBus {
  private readonly handlers = new Map<string, CommandHandler>();

  /** Make `run` the handler of the commands of `type`. A type has one handler. */
  handle(type: string, run: CommandHandler): void {
    if (this.handlers.has(type)) throw new Error(`Command '${type}' already has a handler`);
    this.handlers.set(type, run);
  }

  /** Run `command` with its type's handler, and answer with what the handler returns. */
  async send<R = unknown>(command: Command): Promise<R> {
    const run = this.handlers.get(command.type);
    if (!run) throw new Error(`Command '${command.type}' has no handler`);
    return (await run(command)) as R;
  }

  /** Drop every handler (on teardown). */
  clear(): void {
    this.handlers.clear();
  }
}

/** Sends `command` on the editor's bus, which runs it with its type's handler and answers with the result. */
export async function executeCommand<C extends ControllerCommand>(editor: { commands: CommandBus }, command: C): Promise<CommandResult<C>> {
  return editor.commands.send<CommandResult<C>>(command);
}
