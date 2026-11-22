/**
 * The bus commands the core connects: each module listed here makes its `runX` the handler of bus command `X`. Boot
 * connects them and the `bus` of each feature that is on (`connectBus`); a view sends one with `executeCommand`
 * (`app/editor/bus.ts`). The canvas cannot import the app, so it reaches an app command this way: the editor sends
 * `OpenAppendMenu`, `OpenAddMenu` and `OpenInsertMenu` for it (`app/editor/mount.ts`).
 */

import * as add from '@modeler/app/shape/add';
import * as diagram from '@modeler/app/diagram/commands';
import * as saveDiagram from '@modeler/app/diagram/save';
import * as exportDiagram from '@modeler/app/export/commands';
import * as review from '@modeler/app/review/commands';
import * as shape from '@modeler/app/shape/commands';
// A feature's commands are connected from here until the feature gives them as its own `bus`.
import * as inspector from '@modeler/features/inspector/commands';
import * as layout from '@modeler/features/layout/commands';
import * as palette from '@modeler/features/palette/commands';
import * as popup from '@modeler/features/palette/popup/commands';
import * as provenance from '@modeler/features/provenance/commands';
import * as run from '@modeler/features/run/commands';
import * as simulation from '@modeler/features/simulation/commands';
import type { Editor } from '@modeler/app/editor/port';

export const CORE_BUS = [
  add, diagram, exportDiagram, inspector, layout, palette, popup, provenance, review, run, saveDiagram, shape, simulation,
] as const;

/**
 * Makes every `runX` of `modules` the handler of the commands of type `X`, so `commands.send({ type: 'X' })` runs it.
 * Called once, at boot. The editor's `destroy()` clears the bus, and these handlers with it.
 */
export function connectBus(editor: Editor, modules: readonly object[]): void {
  for (const module of modules) {
    for (const name of Object.keys(module)) {
      if (!name.startsWith('run')) continue;
      editor.commands.handle(name.slice(3), (command: unknown) => (module as any)[name](editor, command));
    }
  }
}
