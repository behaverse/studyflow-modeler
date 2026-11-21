import * as app from '@modeler/app/commands';
import * as diagram from '@modeler/diagram/commands';
import * as saveDiagram from '@modeler/diagram/save';
import * as exportDiagram from '@modeler/export/commands';
import * as inspector from '@modeler/inspector/commands';
import * as layout from '@modeler/layout/commands';
import * as palette from '@modeler/palette/commands';
import * as popup from '@modeler/popup/commands';
import * as provenance from '@modeler/provenance/commands';
import * as review from '@modeler/review/commands';
import * as shape from '@modeler/shape/commands';
import * as simulation from '@modeler/simulation/commands';
import type { Editor } from '@modeler/editor/port';

/* A command joins the bus by being listed here; command type `X` dispatches to `runX`. */
const FEATURES = [
  app, diagram, exportDiagram, inspector, layout, palette, popup, provenance, review, saveDiagram, shape, simulation,
] as const;

type UnionToIntersection<U> =
  (U extends unknown ? (u: U) => void : never) extends (i: infer I) => void ? I : never;

type Handlers = UnionToIntersection<(typeof FEATURES)[number]>;

type RunKey = Extract<keyof Handlers, `run${string}`>;

export type ControllerCommand = { [K in RunKey]: Parameters<Handlers[K]>[1] }[RunKey];

type CommandResult<C extends ControllerCommand> = {
  [K in RunKey]: C extends Parameters<Handlers[K]>[1] ? Awaited<ReturnType<Handlers[K]>> : never;
}[RunKey];

/** Sends `command` on the editor's bus, which runs it with its type's handler and answers with the result. */
export async function executeCommand<C extends ControllerCommand>(modeler: Editor, command: C): Promise<CommandResult<C>> {
  return modeler.commands.send<CommandResult<C>>(command);
}

/**
 * Makes every `runX` the handler of the commands of type `X`, so `commands.send({ type: 'X' })` runs it. The canvas
 * cannot import `@modeler/*`, so it reaches an app command this way: the editor sends `OpenAppendMenu`, `OpenAddMenu`
 * and `OpenInsertMenu` for it (`editor/mount.ts`).
 *
 * Called once at boot (`app/boot.ts`). The editor's `destroy()` clears the bus, and these handlers with it.
 */
export function connectCommandBus(modeler: Editor): void {
  for (const feature of FEATURES) {
    for (const name of Object.keys(feature)) {
      if (!name.startsWith('run')) continue;
      modeler.commands.handle(name.slice(3), (command: unknown) => (feature as any)[name](modeler, command));
    }
  }
}
