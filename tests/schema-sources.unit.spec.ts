import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { fromModdleYaml } from '@core/notation/moddlePackage';
import { readFolder, readSources, schemaPath, schemasFolder, sourceOrder } from '@modeler/app/schemaSources';

import { loadSchemaModels } from './schemas';

const FOLDER = 'https://schemas.test/studyflow/';

/** The shipped schemas' files, by the path the schemas repository keeps each at. */
function served(): Map<string, string> {
  const files = new Map<string, string>();
  const plugins = path.join(process.cwd(), 'plugins');
  for (const folder of readdirSync(plugins, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    for (const file of readdirSync(path.join(plugins, folder.name)).filter((name) => name.endsWith('.moddle.yaml'))) {
      const text = readFileSync(path.join(plugins, folder.name, file), 'utf8');
      files.set(new URL(schemaPath(fromModdleYaml(text).prefix), FOLDER).href, text);
    }
  }
  return files;
}

/** A fetch that answers from `files`, and for any other address what the dev server does: its page. */
function fetchFrom(files: Map<string, string>): typeof fetch {
  return async (input) => {
    const text = files.get(String(input));
    return text === undefined ? new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }) : new Response(text);
  };
}

test('the folder the schemas are read from is the one the Settings name, a GitHub folder read from its raw files', () => {
  const rows: [string, string][] = [
    ['https://github.com/behaverse/schemas/tree/main/studyflow/', 'https://raw.githubusercontent.com/behaverse/schemas/main/studyflow/'],
    ['https://github.com/behaverse/schemas/tree/main/studyflow/versions/v26.1210', 'https://raw.githubusercontent.com/behaverse/schemas/main/studyflow/versions/v26.1210/'],
    ['https://github.com/someone/fork/tree/draft/schemas', 'https://raw.githubusercontent.com/someone/fork/draft/schemas/'],
    // A repository's root is no folder of schemas, and nothing is assumed under it.
    ['https://github.com/behaverse/schemas', 'https://github.com/behaverse/schemas/'],
    ['https://raw.githubusercontent.com/behaverse/schemas/main/studyflow/versions/v26.1210/', 'https://raw.githubusercontent.com/behaverse/schemas/main/studyflow/versions/v26.1210/'],
    ['https://example.org/studyflow', 'https://example.org/studyflow/'],
    ['', 'https://raw.githubusercontent.com/behaverse/schemas/main/studyflow/'],
  ];
  for (const [url, folder] of rows) expect(schemasFolder(url), url).toBe(folder);
  expect(() => schemasFolder('not an address')).toThrow();
});

test('a folder gives the schemas it has that read as the packaged ones they stand for, and fails only when it gives none', async () => {
  const packaged = loadSchemaModels();
  const all = await readFolder(packaged, FOLDER, fetchFrom(served()));
  expect([...all.keys()]).toEqual(packaged.map((model) => model.prefix));

  const cognitive = new URL(schemaPath('cognitive'), FOLDER).href;
  const missing = served();
  missing.delete(cognitive);
  expect((await readFolder(packaged, FOLDER, fetchFrom(missing))).has('cognitive'), 'a file a server answers with its page').toBe(false);

  const renamed = served();
  renamed.set(cognitive, renamed.get(cognitive)!.replace(/^prefix: cognitive$/m, 'prefix: other'));
  expect((await readFolder(packaged, FOLDER, fetchFrom(renamed))).has('cognitive'), 'a file of another prefix').toBe(false);

  const moved = served();
  moved.set(cognitive, moved.get(cognitive)!.replace(/^uri: .*$/m, 'uri: https://example.org/cognitive'));
  expect((await readFolder(packaged, FOLDER, fetchFrom(moved))).has('cognitive'), 'a file of another namespace').toBe(false);

  const gone: typeof fetch = async () => new Response('', { status: 404, statusText: 'Not Found' });
  await expect(readFolder(packaged, FOLDER, gone), 'no file at all').rejects.toThrow(/404/);
  const offline: typeof fetch = async () => { throw new TypeError('Failed to fetch'); };
  await expect(readFolder(packaged, FOLDER, offline), 'no network').rejects.toThrow(/Failed to fetch/);
});

test('every source is read, and a schema comes from the highest that has it', async () => {
  const packaged = loadSchemaModels();
  const page = 'https://app.test/app.html';
  const url = 'https://github.com/behaverse/schemas/tree/main/studyflow/';
  const REMOTE = 'https://raw.githubusercontent.com/behaverse/schemas/main/studyflow/';
  const LOCAL = 'https://app.test/local-schemas/';
  const at = (folder: string, prefixes?: string[]) => [...served()]
    .filter(([file]) => !prefixes || prefixes.some((prefix) => file === new URL(schemaPath(prefix), FOLDER).href))
    .map(([file, text]) => [file.replace(FOLDER, folder), text] as const);
  // The local folder holds only an override of the cognitive schema; the remote one holds them all.
  const files = new Map([...at(REMOTE), ...at(LOCAL, ['cognitive'])]);

  const layered = await readSources(packaged, { order: ['local', 'remote', 'packaged'], url, page, local: true }, fetchFrom(files));
  expect(layered.from.cognitive, 'the local one overrides the remote one').toBe('local');
  expect(layered.from.studyflow, 'what the local folder lacks comes from the next source').toBe('remote');
  expect(layered.states.local).toEqual({ state: 'read', prefixes: ['cognitive'] });

  const remoteFirst = await readSources(packaged, { order: ['remote', 'local', 'packaged'], url, page, local: true }, fetchFrom(files));
  expect(remoteFirst.from.cognitive).toBe('remote');

  const packagedFirst = await readSources(packaged, { order: ['packaged', 'local', 'remote'], url, page, local: true }, fetchFrom(files));
  expect(packagedFirst.models, 'the packaged ones first override every other').toEqual(packaged);
  expect(new Set(Object.values(packagedFirst.from))).toEqual(new Set(['packaged']));

  const web = await readSources(packaged, { order: ['local', 'remote', 'packaged'], url, page, local: false }, fetchFrom(files));
  expect(web.states.local, 'outside `studyflow ui` the local folder is not read').toEqual({ state: 'skipped' });
  expect(web.from.cognitive).toBe('remote');

  const offline = await readSources(packaged, { order: ['local', 'remote', 'packaged'], url, page, local: true }, fetchFrom(new Map()));
  expect(offline.models).toEqual(packaged);
  expect([offline.states.local.state, offline.states.remote.state]).toEqual(['failed', 'failed']);
});

test('the order the Settings keep is made whole: every source once, a missing one at its default place', () => {
  expect(sourceOrder(['remote', 'packaged', 'local'])).toEqual(['remote', 'packaged', 'local']);
  expect(sourceOrder(['packaged', 'packaged', 'nowhere'])).toEqual(['local', 'remote', 'packaged']);
  expect(sourceOrder([])).toEqual(['local', 'remote', 'packaged']);
});
