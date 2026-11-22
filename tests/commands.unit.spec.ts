import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/** No registry catches an undispatched handler; a declaration ends in `;`, a dispatch in a comma or brace. */

const SRC = join(process.cwd(), 'packages');
const MODELER = join(SRC, 'modeler/src');
const FEATURES = join(MODELER, 'features');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (entry === 'node_modules') return [];
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(path) ? [path] : [];
  });
}

const sources = walk(SRC).map((path) => ({ path, text: readFileSync(path, 'utf8') }));
const exportsHandlers = (text: string) => /^export (?:async )?function run[A-Z]/m.test(text);
const modulePath = (specifier: string, from: string) => specifier.startsWith('@modeler/')
  ? join(MODELER, `${specifier.slice('@modeler/'.length).replace(/\.ts$/, '')}.ts`)
  : join(dirname(from), `${specifier.replace(/\.ts$/, '')}.ts`);

// A module joins the bus by being listed in the core's `CORE_BUS`, or by being a feature's `bus`. Neither list can be
// imported here (`app/diagram/commands.ts` carries a `?raw` import), so both are read as text.
const coreBus = readFileSync(join(MODELER, 'app/bus.ts'), 'utf8');
const imported = new Map(
  [...coreBus.matchAll(/^import \* as (\w+) from '(@modeler\/[\w/]+)';$/gm)].map((m) => [m[1], modulePath(m[2], '')]),
);
const coreFiles = (coreBus.match(/export const CORE_BUS = \[([^\]]*)\]/)?.[1] ?? '')
  .split(',').map((name) => name.trim()).filter(Boolean)
  .flatMap((name) => imported.get(name) ?? []);
const featureBusFiles = readdirSync(FEATURES).flatMap((name) => {
  const index = join(FEATURES, name, 'index.ts');
  if (!existsSync(index)) return [];
  const bus = readFileSync(index, 'utf8').match(/^export \* as bus from '([^']+)';$/m);
  return bus ? [modulePath(bus[1], index)] : [];
});
const busFiles = [...coreFiles, ...featureBusFiles];
const busModules = sources.filter(({ path }) => busFiles.includes(path));

const handlers = busModules.flatMap(({ path, text }) =>
  [...text.matchAll(/^export (?:async )?function (run[A-Z]\w*)/gm)].map((m) => ({
    name: m[1].replace(/^run/, ''),
    path: path.replace(SRC, 'packages'),
  }))
);

const dispatchesOf = (text: string) => [...text.matchAll(/type: '([A-Z]\w*)'\s*[,}]/g)].map((m) => m[1]);
const dispatched = new Set(sources.flatMap(({ text }) => dispatchesOf(text)));

const declared = new Set(
  busModules.flatMap(({ text }) => [...text.matchAll(/type: '([A-Z]\w*)'\s*;/g)].map((m) => m[1]))
);

test('every module that exports a command handler is connected: listed in CORE_BUS, or a feature\'s bus', () => {
  const unlisted = sources
    .filter(({ path, text }) => path.startsWith(MODELER) && exportsHandlers(text) && !busFiles.includes(path))
    .map(({ path }) => path.replace(SRC, 'packages'));

  expect(unlisted, 'modules exporting run<Name> that nothing connects').toEqual([]);
});

test('every exported command handler is dispatched somewhere', () => {
  expect(handlers.length, 'the scan finds the handlers CORE_BUS and the features\' bus give').toBeGreaterThan(20);
  const dead = handlers
    .filter(({ name }) => !dispatched.has(name))
    .map(({ name, path }) => `run${name} (${path})`);

  expect(dead, 'handlers nothing dispatches — delete them, or wire them up').toEqual([]);
});

test('every declared command type has a handler of the same name', () => {
  const names = new Set(handlers.map((h) => h.name));
  const orphans = [...declared].filter((name) => !names.has(name));

  expect(orphans, 'command types with no matching run<Name> handler').toEqual([]);
});

// The core's sends of a feature's commands, each until that feature gives the command's way in itself. The list only
// shrinks: a feature switched off takes its handlers with it, and a send nothing handles throws.
const CORE_SENDS_STILL = [
  'app/commands/table.ts: AutoLayout',
  'app/commands/table.ts: PauseSimulation',
  'app/commands/table.ts: StepSimulation',
  'app/commands/table.ts: ToggleSimulation',
  'app/editor/mount.ts: OpenAddMenu',
  'app/editor/mount.ts: OpenAppendMenu',
  'app/editor/mount.ts: OpenInsertMenu',
];

test('the core sends no command a feature handles', () => {
  const featureHandles = new Set(handlers.filter(({ path }) => path.includes('/src/features/')).map(({ name }) => name));
  const sends = sources
    .filter(({ path }) => path.startsWith(join(MODELER, 'app')))
    .flatMap(({ path, text }) => dispatchesOf(text).filter((name) => featureHandles.has(name)).map((name) => `${relative(MODELER, path)}: ${name}`));

  expect([...new Set(sends)].sort()).toEqual(CORE_SENDS_STILL);
});
