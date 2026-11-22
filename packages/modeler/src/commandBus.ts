import * as add from '@modeler/app/shape/add';
import * as diagram from '@modeler/app/diagram/commands';
import * as saveDiagram from '@modeler/app/diagram/save';
import * as exportDiagram from '@modeler/app/export/commands';
import * as inspector from '@modeler/features/inspector/commands';
import * as layout from '@modeler/features/layout/commands';
import * as palette from '@modeler/features/palette/commands';
import * as popup from '@modeler/features/palette/popup/commands';
import * as provenance from '@modeler/features/provenance/commands';
import * as review from '@modeler/app/review/commands';
import * as run from '@modeler/features/run/commands';
import * as shape from '@modeler/app/shape/commands';
import * as simulation from '@modeler/features/simulation/commands';
import type { Editor } from '@modeler/app/editor/port';

/* A command joins the bus by being listed here; command type `X` dispatches to `runX`. */
const FEATURES = [
  add, diagram, exportDiagram, inspector, layout, palette, popup, provenance, review, run, saveDiagram, shape, simulation,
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
 * and `OpenInsertMenu` for it (`app/editor/mount.ts`).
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
