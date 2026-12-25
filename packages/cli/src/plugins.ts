/* An installed plugin's schema joins the shipped ones, and the local runtime finds its runner as it finds a shipped one's. */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { parsePluginManifest, readPlugins, type Plugin } from '@core/notation/plugin';
import type { ServedSchema } from '@core/served';

export type InstalledPlugin = Plugin & { folder: string };

export function installedPlugins(home: string): InstalledPlugin[] {
  if (!existsSync(home)) return [];
  return readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(home, entry.name, 'SKILL.md')))
    .map((entry) => readPlugin(path.join(home, entry.name)))
    .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

function readPlugin(folder: string): InstalledPlugin {
  const file = (name: string): string | undefined => (existsSync(path.join(folder, name)) ? readFileSync(path.join(folder, name), 'utf8') : undefined);
  const { plugins, failures } = readPlugins({ [path.basename(folder)]: file('SKILL.md') ?? '' }, (_folder, schema) => file(schema));
  if (failures.length > 0) throw new Error(failures.map(({ sourceName, message }) => `${sourceName}: ${message}`).join('; '));
  return { folder, ...plugins[0] };
}

/** `source` is a folder or a git URL; it takes the name its `SKILL.md` gives, replacing a plugin of that name. */
export function addPlugin(source: string, home: string): InstalledPlugin {
  const local = existsSync(source);
  const staging = local ? path.resolve(source) : path.join(mkdtempSync(path.join(tmpdir(), 'studyflow-plugin-')), 'plugin');
  if (!local) execFileSync('git', ['clone', '--depth', '1', source, staging], { stdio: 'pipe' });
  const manifest = parsePluginManifest(readFileSync(path.join(staging, 'SKILL.md'), 'utf8'));
  const target = path.join(home, manifest.name);
  // Copied before the installed one goes, which may be the source itself, or hold it.
  const copy = path.join(mkdtempSync(path.join(tmpdir(), 'studyflow-plugin-')), manifest.name);
  cpSync(staging, copy, { recursive: true, filter: (file) => path.basename(file) !== '.git' });
  rmSync(target, { recursive: true, force: true });
  cpSync(copy, target, { recursive: true });
  rmSync(path.dirname(copy), { recursive: true, force: true });
  if (!local) rmSync(path.dirname(staging), { recursive: true, force: true });
  return readPlugin(target);
}

/** Only what the folder lists by that very name: a path, or the empty name of an unset variable, would delete more. */
export function removePlugin(name: string, home: string): boolean {
  if (!existsSync(home) || !readdirSync(home).includes(name)) return false;
  rmSync(path.join(home, name), { recursive: true, force: true });
  return true;
}

/** For the desktop app, which loads them beside the shipped ones. */
export function installedSchemas(home: string): ServedSchema[] {
  return installedPlugins(home).flatMap(({ folder, manifest }) => manifest.schemas.map((schema) => (
    { plugin: manifest.name, description: manifest.description, schema: `${manifest.name}/${schema}`, source: readFileSync(path.join(folder, schema), 'utf8') })));
}
