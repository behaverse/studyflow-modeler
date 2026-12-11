/**
 * Plugins installed beside the CLI rather than shipped in it: `studyflow plugin add <git-url | folder>` puts one in
 * `$STUDYFLOW_HOME/plugins/<name>` (`~/.studyflow/plugins`), where `validate`, `convert`, `mcp` and `run` find it: its
 * schema joins the shipped ones, and the local runtime finds its runner there as it finds a shipped plugin's. Each
 * function here takes that folder (`home`), which the entry works out (`home.ts`).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { parsePluginManifest, readPlugins, type Plugin } from '@core/notation/plugin';
import type { ServedSchema } from '@core/served';

export type InstalledPlugin = Plugin & { folder: string };

/** Every plugin installed in `home`, each read from its `SKILL.md` and its schema. */
export function installedPlugins(home: string): InstalledPlugin[] {
  if (!existsSync(home)) return [];
  return readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(home, entry.name, 'SKILL.md')))
    .map((entry) => readPlugin(path.join(home, entry.name)))
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

/** The plugin in `folder`, read as every plugin is (`readPlugins`); one that does not read is refused, with what is wrong. */
function readPlugin(folder: string): InstalledPlugin {
  const file = (name: string): string | undefined => (existsSync(path.join(folder, name)) ? readFileSync(path.join(folder, name), 'utf8') : undefined);
  const { plugins, failures } = readPlugins({ [path.basename(folder)]: file('SKILL.md') ?? '' }, (_folder, schema) => file(schema));
  if (failures.length > 0) throw new Error(failures.map(({ sourceName, message }) => `${sourceName}: ${message}`).join('; '));
  return { folder, ...plugins[0] };
}

/** Install the plugin at `source`, a folder or a git URL, in `home` under the name its `SKILL.md` gives; a plugin of that name is replaced. */
export function addPlugin(source: string, home: string): InstalledPlugin {
  const local = existsSync(source);
  const staging = local ? path.resolve(source) : path.join(mkdtempSync(path.join(tmpdir(), 'studyflow-plugin-')), 'plugin');
  if (!local) execFileSync('git', ['clone', '--depth', '1', source, staging], { stdio: 'pipe' });
  const manifest = parsePluginManifest(readFileSync(path.join(staging, 'SKILL.md'), 'utf8'));
  const target = path.join(home, manifest.name);
  rmSync(target, { recursive: true, force: true });
  cpSync(staging, target, { recursive: true, filter: (file) => path.basename(file) !== '.git' });
  if (!local) rmSync(path.dirname(staging), { recursive: true, force: true });
  return readPlugin(target);
}

export function removePlugin(name: string, home: string): boolean {
  const target = path.join(home, name);
  if (!existsSync(target)) return false;
  rmSync(target, { recursive: true, force: true });
  return true;
}

/** Each installed plugin's schema as its text, for the desktop app, which loads it beside the shipped ones. */
export function installedSchemas(home: string): ServedSchema[] {
  return installedPlugins(home).flatMap(({ folder, manifest }) => manifest.schemas.map((schema) => (
    { plugin: manifest.name, description: manifest.description, schema: `${manifest.name}/${schema}`, source: readFileSync(path.join(folder, schema), 'utf8') })));
}
