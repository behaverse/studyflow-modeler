import { expect, test } from '@playwright/test';

import type { SchemaInfo } from '@core/notation/manifest';
import type { FeatureModule } from '@modeler/app/feature';
import { resolveFeatures } from '@modeler/app/features';
import { pluginLines, type ShippedPlugin } from '@modeler/app/settings/pluginList';

/** Settings' Plugins list (the Advanced page): the shipped plugins, the installed ones and the app's own features, a
 * line each (`app/settings/pluginList.ts`). */

const schema = (prefix: string, required = false, description = ''): SchemaInfo => ({ prefix, name: prefix, description, required, uri: `http://example.org/${prefix}` });
const shipped = (name: string, schemas: SchemaInfo[] = []): ShippedPlugin => ({ name, description: `What ${name} gives. Use when a study has it.`, schemas });
const own = (id: string, needs?: string[]): FeatureModule => ({ feature: { id, description: `The ${id}.`, needs } });
/** What the plugin `name` adds to the app: a feature named after it. */
const part = (name: string, needs?: string[]): FeatureModule => ({ ...own(name, needs), plugin: { name, description: '', schemas: [] } });

test('Settings lists every plugin once, with the switch that is its own: a shipped plugin\'s vocabulary, an app feature\'s next load, and none where it is required, installed or unread', () => {
  const lines = pluginLines({
    shipped: [shipped('core', [schema('core', true), schema('trail', true)]), shipped('lab', [schema('lab')]), shipped('rig', [schema('rig', false, 'The steps a rig runs.')]), shipped('board'), shipped('runner')],
    failures: [{ sourceName: 'broken', message: 'its schema has no prefix' }],
    installed: [{ plugin: 'bench', description: 'A bench the lab built. Use it there.', prefix: 'bench', blurb: '' }, { plugin: 'bench', description: 'A bench the lab built. Use it there.', prefix: 'tools', blurb: 'The bench\'s tools.' }],
    // The person switched the inspector off, and with it goes what needs it; `runner` adds nothing to the app.
    features: resolveFeatures([own('inspector'), own('pad', ['inspector']), own('views'), part('lab'), part('board', ['inspector'])], ['inspector']),
    disabledSchemas: ['rig'],
    diagnostics: ['[tools Wrench] names no type', '[lab] has no icon'],
  });

  expect(lines.map(({ id, from, control, on }) => [id, from, control, on])).toEqual([
    ['broken', 'shipped', 'unread', false],
    ['core', 'shipped', 'required', true],
    ['lab', 'shipped', 'free', true],
    ['rig', 'shipped', 'free', false],
    // No schema to switch: listed for what it needs, and held, off while that is off.
    ['board', 'shipped', 'held', false],
    ['bench', 'installed', 'installed', true],
    ['inspector', 'app', 'free', false],
    ['pad', 'app', 'held', false],
    ['views', 'app', 'free', true],
  ]);

  const line = Object.fromEntries(lines.map((each) => [each.id, each]));
  expect(line.core.schemas, 'a plugin is one line, whatever schemas it brings').toEqual(['core', 'trail']);
  expect(line.bench.schemas).toEqual(['bench', 'tools']);
  expect([line.rig.description, line.bench.description], 'a plugin is described by the blurb of a schema it brings').toEqual(['The steps a rig runs.', 'The bench\'s tools.']);
  expect(line.lab.description, 'and where none has one, by the first sentence of what it says of itself').toBe('What lab gives.');
  expect(line.pad.needs).toEqual([{ id: 'inspector', off: true }]);
  expect(line.board.needs).toEqual([{ id: 'inspector', off: true }]);
  expect([line.broken.problem, line.lab.problem, line.bench.problem, line.rig.problem]).toEqual(['its schema has no prefix', '[lab] has no icon', '[tools Wrench] names no type', undefined]);
});
