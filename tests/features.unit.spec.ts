import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

import type { FeatureModule } from '@modeler/app/feature';
import { resolveFeatures } from '@modeler/app/features';

/**
 * The features the app can do without: each a folder of `src/features/` whose `index.ts` declares it, listed once in
 * `features/index.ts` after the features it needs. Boot refuses a list out of order, but CI runs no browser, so the
 * list is read here as text, with the TypeScript compiler, as the locales spec reads `t()`.
 */

const MODELER = join(process.cwd(), 'packages/modeler/src');
const FEATURES = join(MODELER, 'features');
const SKILLS = join(process.cwd(), 'skills');

// The folders still wired the old way, each until its last part is read through the core's points; none of them can be
// switched off yet, so a need of one is not asked for. The list only shrinks.
const NOT_YET = [
  'checklist', 'contextPad', 'drawio', 'gallery', 'inspector', 'layout', 'linkml', 'manuscript', 'palette', 'provenance',
  'reporting', 'run', 'schedule', 'simulation',
];

const feature = (id: string, needs?: string[]): FeatureModule => ({ feature: { id, label: id, description: id, needs } });
const ABC = [feature('a'), feature('b', ['a']), feature('c', ['b']), feature('d')];

for (const [title, disabled, expected] of [
  ['every feature is on', [], ['a', 'b', 'c', 'd']],
  ['one switched off takes every feature that needs it, through the features between', ['a'], ['d']],
  ['one at the end takes nothing else', ['c'], ['a', 'b', 'd']],
  ['an id no feature has (one a later build dropped) changes nothing', ['gone'], ['a', 'b', 'c', 'd']],
] as const) {
  test(`resolved: ${title}`, () => {
    const states = resolveFeatures(ABC, disabled);
    expect(states.filter((state) => !state.off).map((state) => state.module.feature.id)).toEqual(expected);
  });
}

test('a feature off says why: switched off, or the first of its needs that is off', () => {
  const why = Object.fromEntries(resolveFeatures(ABC, ['a', 'c']).map((state) => [state.module.feature.id, state.off]));
  expect(why).toEqual({ a: { switchedOff: true }, b: { needs: 'a' }, c: { switchedOff: true }, d: undefined });
});

test('a list where a feature needs one not before it, or names one twice, is refused', () => {
  expect(() => resolveFeatures([feature('b', ['a']), feature('a')], [])).toThrow(/'b' needs 'a'/);
  expect(() => resolveFeatures([feature('a'), feature('a')], [])).toThrow(/Two features are named 'a'/);
});

const parse = (path: string) => ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const isFolder = (path: string) => statSync(path).isDirectory();
const filesOf = (dir: string): string[] => readdirSync(dir).flatMap((entry) => {
  const path = join(dir, entry);
  return isFolder(path) ? filesOf(path) : /\.tsx?$/.test(entry) ? [path] : [];
});
const unwrap = (node: ts.Expression): ts.Expression => (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ? unwrap(node.expression) : node);
const strings = (node: ts.Expression | undefined) =>
  node && ts.isArrayLiteralExpression(unwrap(node)) ? (unwrap(node) as ts.ArrayLiteralExpression).elements.filter(ts.isStringLiteral).map((e) => e.text) : [];

/** The folders `FEATURES` lists, in its order (`import * as x from './x/index.ts'`). */
function listed(): string[] {
  const source = parse(join(FEATURES, 'index.ts'));
  const folderOf = new Map<string, string>();
  let order: string[] = [];
  source.forEachChild((node) => {
    const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : undefined;
    if (bindings && ts.isNamespaceImport(bindings)) {
      const folder = (node as ts.ImportDeclaration & { moduleSpecifier: ts.StringLiteral }).moduleSpecifier.text.match(/^\.\/([^/]+)\/index(\.ts)?$/)?.[1];
      if (folder) folderOf.set(bindings.name.text, folder);
    }
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        const list = declaration.initializer && unwrap(declaration.initializer);
        if (ts.isIdentifier(declaration.name) && declaration.name.text === 'FEATURES' && list && ts.isArrayLiteralExpression(list)) {
          order = list.elements.map((element) => folderOf.get(element.getText()) ?? `(not an index: ${element.getText()})`);
        }
      }
    }
  });
  return order;
}

/** What an object literal in `path` declares for `id` and `needs`: a feature's `index.ts`, a skill's `modeler.ts`. */
function declared(path: string): { id?: string; needs: string[] } {
  let id: string | undefined;
  let needs: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
      if (node.name.text === 'id' && ts.isStringLiteral(node.initializer) && id === undefined) id = node.initializer.text;
      if (node.name.text === 'needs') needs = strings(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(path));
  return { id, needs };
}

const order = listed();
const needsOf = new Map(order.map((folder) => [folder, declared(join(FEATURES, folder, 'index.ts')).needs]));
const featureOf = (specifier: string) => specifier.match(/^@modeler\/features\/([^/]+)\//)?.[1];
const importsOf = (path: string) => {
  const found: string[] = [];
  parse(path).forEachChild((node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
  });
  return found;
};

test('every folder of features/ is listed once, under its own name, after the features it needs', () => {
  const folders = readdirSync(FEATURES).filter((entry) => isFolder(join(FEATURES, entry)));
  expect(folders.filter((folder) => !order.includes(folder) && !NOT_YET.includes(folder)), 'folders neither listed nor waiting').toEqual([]);
  expect(order.filter((folder) => NOT_YET.includes(folder)), 'listed, so off NOT_YET').toEqual([]);
  expect(new Set(order).size).toBe(order.length);
  for (const [at, folder] of order.entries()) {
    expect(declared(join(FEATURES, folder, 'index.ts')).id, `${folder}/index.ts names it`).toBe(folder);
    for (const need of needsOf.get(folder)!) expect(order.slice(0, at), `${folder} needs ${need}`).toContain(need);
  }
});

test('no skill is named as one of the app\'s features', () => {
  const skills = readdirSync(SKILLS).filter((entry) => existsSync(join(SKILLS, entry, 'SKILL.md')));
  const folders = readdirSync(FEATURES).filter((entry) => isFolder(join(FEATURES, entry)));
  expect(skills.filter((skill) => folders.includes(skill))).toEqual([]);
});

test('a feature, or a skill, imports another feature only when it needs it', () => {
  const asked: string[] = [];
  const check = (who: string, files: string[], needs: readonly string[]) => {
    for (const path of files) {
      for (const other of importsOf(path).map(featureOf)) {
        if (other && other !== who && !NOT_YET.includes(other) && !needs.includes(other)) asked.push(`${who} imports ${other}`);
      }
    }
  };
  for (const folder of order) check(folder, filesOf(join(FEATURES, folder)), needsOf.get(folder)!);
  for (const skill of readdirSync(SKILLS)) {
    const module = join(SKILLS, skill, 'modeler.ts');
    if (!existsSync(module)) continue;
    const folder = join(SKILLS, skill, 'modeler');
    check(skill, [module, ...(existsSync(folder) ? filesOf(folder) : [])], declared(module).needs);
  }
  expect([...new Set(asked)]).toEqual([]);
});

test('a feature sends only the commands of the core, its own, or those of a feature it needs', () => {
  const owner = new Map<string, string>();
  for (const path of filesOf(MODELER)) {
    const where = path.startsWith(FEATURES) ? path.slice(FEATURES.length + 1).split('/')[0] : 'core';
    for (const m of readFileSync(path, 'utf8').matchAll(/^export (?:async )?function run([A-Z]\w*)/gm)) owner.set(m[1], where);
  }
  const asked: string[] = [];
  for (const folder of order) {
    for (const path of filesOf(join(FEATURES, folder))) {
      for (const m of readFileSync(path, 'utf8').matchAll(/type: '([A-Z]\w*)'\s*[,}]/g)) {
        const of = owner.get(m[1]);
        if (of && of !== 'core' && of !== folder && !NOT_YET.includes(of) && !needsOf.get(folder)!.includes(of)) asked.push(`${folder} sends ${m[1]} (${of})`);
      }
    }
  }
  expect([...new Set(asked)]).toEqual([]);
});
