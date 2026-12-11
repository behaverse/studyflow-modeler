import { expect, test } from '@playwright/test';

import { parsePluginManifest, readPlugins } from '@core/notation/plugin';

const SHELL = `---
name: shell
description: "Shell commands as steps."
metadata:
  runtimes:
    local: "uv run --script local.py"
---
Body.
`;

/** `studyflow plugin add` reads a manifest before its folder is named, so there is no folder to check yet. */
test('a manifest parses without a folder, and is checked against one when given', () => {
  expect(parsePluginManifest(SHELL).name).toBe('shell');
  expect(parsePluginManifest(SHELL, 'shell').runtimes).toEqual({ local: 'uv run --script local.py' });
  expect(() => parsePluginManifest(SHELL, 'reachy')).toThrow(/shell/);
  expect(() => parsePluginManifest(SHELL.replace('name: shell', 'name: Shell'))).toThrow(/Shell/);
});

test('a plugin may ship several schemas, each with a prefix of its own', () => {
  const manifest = (schema: string) => parsePluginManifest(`---\nname: studyflow\ndescription: "The core."\nmetadata:\n  schema: "${schema}"\n---\n`);
  expect(manifest('studyflow.moddle.yaml, prov.moddle.yaml').schemas).toEqual(['studyflow.moddle.yaml', 'prov.moddle.yaml']);
  expect(manifest('studyflow.moddle.yaml').schemas).toEqual(['studyflow.moddle.yaml']);
  expect(parsePluginManifest(SHELL).schemas).toEqual([]);
});

test('plugins are read with the schemas they declare, and what does not read is said rather than thrown', () => {
  const plugin = (name: string, schema?: string) => `---\nname: ${name}\ndescription: "A plugin."\n${schema ? `metadata:\n  schema: "${schema}"\n` : ''}---\n`;
  const files: Record<string, string> = { 'lab/lab.moddle.yaml': 'name: Lab\nprefix: lab\nuri: http://example.test/lab\n', 'kit/kit.moddle.yaml': 'name: Kit\n' };
  const { plugins, failures } = readPlugins(
    { lab: plugin('lab', 'lab.moddle.yaml'), kit: plugin('kit', 'kit.moddle.yaml, gone.moddle.yaml'), shell: SHELL, misnamed: plugin('other') },
    (folder, file) => files[`${folder}/${file}`],
  );
  // In the order of their names; a plugin whose manifest does not read is left out, and so is a schema that does not.
  expect(plugins.map(({ manifest, schemas }) => [manifest.name, schemas.map((schema) => schema.prefix)])).toEqual([['kit', []], ['lab', ['lab']], ['shell', []]]);
  expect(failures.map(({ sourceName }) => sourceName)).toEqual(['kit/kit.moddle.yaml', 'kit/gone.moddle.yaml', 'misnamed/SKILL.md']);
  expect(failures[1].message).toMatch(/no such file/);
});
