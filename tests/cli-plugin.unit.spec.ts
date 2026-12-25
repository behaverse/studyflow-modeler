import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

test('an installed plugin\'s vocabulary is read by validate, and removing it takes away that plugin alone', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'studyflow-plugin-'));
  execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/vite/bin/vite.js'), 'build', 'packages/cli', '--outDir', path.join(dir, 'bin'), '--logLevel', 'error'], { stdio: 'pipe' });
  const env = { ...process.env, STUDYFLOW_HOME: path.join(dir, 'home') };
  const studyflow = (...args: string[]) => spawnSync(process.execPath, [path.join(dir, 'bin', 'studyflow.mjs'), ...args], { encoding: 'utf8', env });

  const plugin = path.join(dir, 'lab');
  mkdirSync(plugin);
  writeFileSync(path.join(plugin, 'SKILL.md'), `---
name: lab
description: "A lab's probe step. Use when a study probes."
metadata:
  schema: "lab.moddle.yaml"
  schemes: "lab"
---
The lab's vocabulary.
`);
  writeFileSync(path.join(plugin, 'lab.moddle.yaml'), `name: Lab
prefix: lab
uri: http://example.org/schemas/lab
xml:
  tagAlias: lowerCase
version: '26.9.1'
types:
  - name: Probe
    description: A probe step.
    superClass:
      - bpmn:Task
    properties:
      - name: depth
        description: How deep it probes.
        type: Integer
        isAttr: true
`);
  const study = path.join(dir, 'probe.studyflow.yaml');
  writeFileSync(study, `id: probe
definitions:
  targetNamespace: http://bpmn.io/schema/bpmn
Study:
  type: Process
  flowElements:
    Start:
      type: StartEvent
    Probe:
      type: Task
      extensionElements:
        - type: lab:Probe
          depth: 3
    End:
      type: EndEvent
    F1: Start -> Probe
    F2: Probe -> End
`);

  expect(studyflow('plugin', 'add', plugin).status).toBe(0);
  expect(studyflow('plugin', 'list').stdout).toMatch(/^lab {2}lab:/m);
  const known = studyflow('validate', study);
  expect(known.status).toBe(0);
  expect(known.stderr, 'the schema is the installed plugin\'s').toBe('');

  // Only a name the plugins folder lists is removed: no path, nor an empty one (an unset variable). A plugin added from
  // its own folder stays.
  const plugins = path.join(dir, 'home', 'plugins');
  const remove = (name: string) => {
    const { status, stdout, stderr } = studyflow('plugin', 'remove', name);
    return [status, stdout + stderr];
  };
  for (const name of ['..', '.', '', '../plugins/lab']) expect(remove(name), name).toEqual([1, `No plugin ${name} in ${plugins}.\n`]);
  expect(studyflow('plugin', 'add', path.join(plugins, 'lab')).status).toBe(0);
  expect(studyflow('plugin', 'list').stdout).toMatch(/^lab {2}lab:/m);

  // One that does not read goes too: its schema is missing, or its SKILL.md.
  mkdirSync(path.join(plugins, 'broken'));
  writeFileSync(path.join(plugins, 'broken', 'SKILL.md'), '---\nname: broken\ndescription: "A plugin."\nmetadata:\n  schema: "gone.moddle.yaml"\n---\n');
  mkdirSync(path.join(plugins, 'bare'));
  for (const name of ['broken', 'bare', 'lab']) expect(remove(name)).toEqual([0, `Removed ${name} from ${plugins}\n`]);
  const unknown = studyflow('validate', study);
  expect(unknown.stderr).toMatch(/unknown type <lab:Probe>/);
  expect(unknown.status).toBe(1);
});
