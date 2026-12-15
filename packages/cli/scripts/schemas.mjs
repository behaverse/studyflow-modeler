/**
 * Studyflow's schemas: every one a plugin ships, the core's included. `npm run release` gives each the release's
 * version, one for the app and its schemas (`release.mjs`). `npm run release:schemas` publishes a release's to the
 * `studyflow` family of behaverse/schemas, which mirrors them (its studyflow/README.md; `release-schemas.mjs`): the core
 * as `studyflow/studyflow.moddle.yaml`, any other as `studyflow/plugins/<name>.moddle.yaml`, named for its namespace
 * `https://w3id.org/studyflow/<name>`, and the set again under `studyflow/versions/v<version>/`, which is never changed
 * after. The commit, `chore(studyflow): release <version>`, touches nothing else, and its tag is `studyflow-v<version>`,
 * as that repository tags a family's release.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { load } from 'js-yaml';

/** The family's folder in the schemas repository. */
const FAMILY = 'studyflow';
/** A Studyflow schema's namespace; the last segment names its file in the family, and the core's is `core`. */
const NAMESPACE = /^https:\/\/w3id\.org\/studyflow\/([a-z0-9-]+)$/;
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
/** A schema's own version: its top-level key, so at the start of a line. */
const VERSION = /^version:.*$/m;

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

/**
 * The schemas the plugins in `pluginsDir` ship: those each `SKILL.md` names under `metadata.schema` (comma-separated, as
 * `core/notation/plugin.ts` reads it), each with its path, its name (`<plugin>/<file>`) and its text.
 */
export function shippedSchemas(pluginsDir) {
  return readdirSync(pluginsDir).sort().flatMap((folder) => {
    const manifest = join(pluginsDir, folder, 'SKILL.md');
    if (!existsSync(manifest)) return [];
    const declared = load(readFileSync(manifest, 'utf8').match(FRONT_MATTER)?.[1] ?? '')?.metadata?.schema;
    const files = declared === undefined ? [] : String(declared).split(',').map((file) => file.trim()).filter(Boolean);
    return files.map((file) => ({ path: join(pluginsDir, folder, file), name: `${folder}/${file}`, text: readFileSync(join(pluginsDir, folder, file), 'utf8') }));
  });
}

/** The schemas, each with `version` as its own, quoted (YAML reads an unquoted `26.12` as a number). */
export function withVersion(schemas, version) {
  return schemas.map((schema) => {
    if (!VERSION.test(schema.text)) throw new Error(`${schema.name}: no top-level \`version:\` to set`);
    return { ...schema, text: schema.text.replace(VERSION, `version: '${version}'`) };
  });
}

/** The names of the schemas that do not say `version`, as a release's schemas all do once `npm run release` wrote it. */
export function unversioned(schemas, version) {
  return schemas.filter(({ text }) => load(text).version !== version).map(({ name }) => name);
}

/** Where a schema goes in the family, by its namespace: one that is not a Studyflow namespace has no place there. */
function placeOf({ name, text }) {
  const { uri } = load(text);
  const segment = NAMESPACE.exec(String(uri))?.[1];
  if (!segment) throw new Error(`${name}: its namespace, ${uri}, is not https://w3id.org/studyflow/<name>, so the schemas repository has no place for it`);
  return segment === 'core' ? `${FAMILY}.moddle.yaml` : `plugins/${segment}.moddle.yaml`;
}

/**
 * Clone `url`'s main into `dir` and commit the schemas there, as the family's files and as the snapshot of `version`,
 * without pushing; `release` is the page of the Studyflow release they come from, for the message. Each schema must say
 * `version`, or the snapshot would not be what its name says. A snapshot that is there already is never changed: with
 * these very files there is nothing to commit, and with others it is a mistake.
 */
export function prepareSchemas({ schemas, version, url, dir, release }) {
  const other = unversioned(schemas, version);
  if (other.length > 0) throw new Error(`not versioned ${version}: ${other.join(', ')}`);
  const placed = schemas.map((schema) => ({ target: placeOf(schema), text: schema.text }));
  rmSync(dir, { recursive: true, force: true });
  git(['clone', '--quiet', '--branch', 'main', url, dir]);
  const family = join(dir, FAMILY);
  const snapshot = join(family, 'versions', `v${version}`);
  if (existsSync(snapshot)) {
    if (placed.every(({ target, text }) => existsSync(join(snapshot, target)) && readFileSync(join(snapshot, target), 'utf8') === text)) return;
    throw new Error(`${url} has ${FAMILY}/versions/v${version} already, with other files, and a snapshot is never changed`);
  }
  // The family's files are the release's: a schema no longer shipped leaves the family, and stays in the snapshots.
  const plugins = join(family, 'plugins');
  for (const file of existsSync(plugins) ? readdirSync(plugins) : []) if (file.endsWith('.moddle.yaml')) rmSync(join(plugins, file));
  for (const { target, text } of placed) {
    for (const base of [family, snapshot]) {
      mkdirSync(dirname(join(base, target)), { recursive: true });
      writeFileSync(join(base, target), text);
    }
  }
  git(['add', '--all', '--', `${FAMILY}/${FAMILY}.moddle.yaml`, `${FAMILY}/plugins`, `${FAMILY}/versions/v${version}`], dir);
  git(['commit', '--quiet', '--message', `chore(${FAMILY}): release ${version}`, '--message',
    `Studyflow ${version}'s schemas, the core's and each plugin's, as its release ships them (${release}), and their snapshot in ${FAMILY}/versions/v${version}/.`], dir);
}

/**
 * Push the commit `prepareSchemas` made in `dir`, rebased on whatever reached main since the clone, with its tag
 * `studyflow-v<version>`. False when there is none, as the schemas were published already.
 */
export function pushSchemas({ version, dir }) {
  if (git(['rev-list', '--count', 'origin/main..HEAD'], dir) === '0') return false;
  git(['pull', '--quiet', '--rebase', 'origin', 'main'], dir);
  const tag = `${FAMILY}-v${version}`;
  git(['tag', '--annotate', tag, '--message', `${FAMILY} v${version}`], dir);
  git(['push', '--quiet', '--atomic', 'origin', 'main', tag], dir);
  return true;
}
