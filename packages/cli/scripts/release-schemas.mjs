/**
 * `npm run release:schemas` — a release's schemas to behaverse/schemas, from this machine, when you choose: the release
 * in package.json, or the one given (`npm run release:schemas -- 26.10.1`).
 *
 * Reads the schemas from the release's tag, as it shipped them, each with the release's version (`npm run release`
 * wrote it), and commits them alone in a fresh clone of that repository's main: the family's files, and their snapshot
 * under `studyflow/versions/vYY.M.N/` (`schemas.mjs` says where each goes). Then pushes that commit on top of whatever
 * reached main meanwhile, tagged `studyflow-vYY.M.N`. A release whose schemas are there already is left as it is. Needs
 * `gh` logged in as an account that can push to behaverse/schemas.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareSchemas, pushSchemas, shippedSchemas, unversioned } from './schemas.mjs';

const cliDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(cliDir, '../..');
const workDir = resolve(cliDir, 'dist/release-schemas');
const repo = process.env.STUDYFLOW_REPO ?? 'behaverse/studyflow-modeler';
const schemasRepo = process.env.STUDYFLOW_SCHEMAS_REPO ?? 'behaverse/schemas';

const out = (command, args) => execFileSync(command, args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const fail = (message) => { console.error(message); process.exit(1); };

/* Preconditions, before anything is written. */
const canPush = (() => { try { return out('gh', ['api', `repos/${schemasRepo}`, '--jq', '.permissions.push']) === 'true'; } catch { return false; } })();
if (!canPush) fail(`gh is not logged in as an account that can push to ${schemasRepo} (\`gh auth login\`).`);
const version = process.argv.slice(2).find((arg) => /^\d{2}\.\d{1,2}\.\d+$/.test(arg))
  ?? JSON.parse(readFileSync(resolve(repoDir, 'package.json'), 'utf8')).version;
const tag = `v${version}`;
if (!out('git', ['tag', '-l', tag])) fail(`No tag ${tag} here (\`git fetch --tags\`).`);
// A release from before `npm run release` wrote its version into the schemas, whose plugins were not yet in
// `plugins/` either, has no schemas of its version to publish.
const before = `${tag} came out before a release wrote its version into the schemas, so it has none to publish: `
  + 'run `npm run release`, then `npm run release:schemas`.';
if (!out('git', ['ls-tree', '--name-only', tag, 'plugins/'])) fail(before);

/* The release's plugins, from its tag; their schemas, committed in a fresh clone; that commit, pushed. */
const tagged = resolve(workDir, 'tagged');
const clone = resolve(workDir, 'clone');
rmSync(workDir, { recursive: true, force: true });
mkdirSync(tagged, { recursive: true });
try {
  out('git', ['archive', '--output', resolve(workDir, 'plugins.tar'), tag, 'plugins']);
  out('tar', ['-xf', resolve(workDir, 'plugins.tar'), '-C', tagged]);
  const schemas = shippedSchemas(resolve(tagged, 'plugins'));
  if (unversioned(schemas, version).length > 0) fail(before);
  prepareSchemas({ schemas, version, url: `https://github.com/${schemasRepo}.git`, dir: clone, release: `https://github.com/${repo}/releases/tag/${tag}` });
  console.log(pushSchemas({ version, dir: clone })
    ? `${tag}'s schemas are in ${schemasRepo}, tagged studyflow-${tag}.`
    : `${tag}'s schemas were in ${schemasRepo} already.`);
} catch (err) {
  fail(`${tag}'s schemas are not published: ${err.message}`);
}
