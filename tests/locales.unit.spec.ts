import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

import { DRAWN_PLACEHOLDER } from '@core/placeholder';

/**
 * Each app's words are written in English where they are used, `t('Last saved {when}', { when })` (src/i18n.ts), and
 * listed in its `src/locales/en.json`, which typecheck holds every `t` to; a translation is a file beside it. English
 * lists every text a translation may have, with the values each takes, and every text it lists is used; an attribute's
 * label (`attributes`) is read by the attribute's name, so it is left out of the second.
 */
const APPS = ['packages/modeler/src', 'packages/runtime-browser/src'];
const PLURAL = /_(zero|one|two|few|many|other)$/;

type Messages = { [key: string]: string | Messages };

const texts = (messages: Messages) =>
  new Map(Object.entries(messages).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
const names = (text: string) => [...text.matchAll(DRAWN_PLACEHOLDER)].map((m) => m[1]).sort();
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Messages;

/** The texts the sources hand `t`: its first argument, or each branch of a choice there. */
function used(dir: string, into = new Set<string>()): Set<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) { used(path, into); continue; }
    if (!/\.tsx?$/.test(entry)) continue;
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, entry.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const literals = (node: ts.Node): void => {
      if (ts.isStringLiteral(node)) into.add(node.text);
      else if (ts.isConditionalExpression(node)) { literals(node.whenTrue); literals(node.whenFalse); }
      else if (ts.isParenthesizedExpression(node)) literals(node.expression);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't' && node.arguments[0]) literals(node.arguments[0]);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return into;
}

for (const app of APPS) {
  const dir = join(process.cwd(), app, 'locales');
  const english = texts(read(join(dir, 'en.json')));
  const bases = new Set([...english.keys()].map((key) => key.replace(PLURAL, '')));

  test(`${app}: a translation holds only English's texts, each with English's values`, () => {
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json') && name !== 'en.json')) {
      for (const [key, text] of texts(read(join(dir, file)))) {
        const base = key.replace(PLURAL, '');
        expect(english.has(key) || bases.has(base), `${file}: "${key}" is not English's`).toBe(true);
        expect(names(text), `${file}: "${key}" takes other values than English`).toEqual(names(english.get(key) ?? english.get(`${base}_other`) ?? key));
      }
    }
  });

  test(`${app}: every text English lists is used`, () => {
    const inCode = used(join(process.cwd(), app));
    expect([...bases].filter((text) => !inCode.has(text))).toEqual([]);
  });
}
