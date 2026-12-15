/** FEEL as feelin evaluates it, held to the subset packages/runtime-local/python/feel.py runs; tests/fixtures/feel.json
 * pins the two row by row. */
import { evaluate, parseExpression } from 'feelin';

type SyntaxNode = ReturnType<typeof parseExpression>['topNode'];

import { PLACEHOLDER } from '@core/placeholder';

export type FeelResult = { value: unknown; error?: string };

/** As in feel.py, `{Play.trials} > 3` reads as `Play.trials > 3`. */
export const cited = (expression: string): string => expression.replace(PLACEHOLDER, '$1');

/** A path counts by the name it starts from; the name of a function it calls counts too. */
export function namesIn(written: string): Set<string> {
  const expression = cited(written);
  const names = new Set<string>();
  parseExpression(expression, {}, undefined).iterate({
    enter(node) {
      if (node.type.name === 'VariableName') names.add(expression.slice(node.from, node.to));
    },
  });
  return names;
}

export type NameAt = {
  /** A path's first name. */
  name: string;
  /** Its span in the text as written: the path that follows it, and a `{name}` citation's braces, included. */
  from: number;
  to: number;
};

/** In reading order; a function's name is not one, nor a context's key (`statistic` in `{statistic: x}`). */
export function namesAt(written: string): NameAt[] {
  // The text feelin reads, citations unwrapped, with each offset's place in the text as written.
  let expression = '';
  const at: number[] = [];
  const citations: { name: [number, number]; whole: [number, number] }[] = [];
  let next = 0;
  const keep = (from: number, to: number) => {
    for (let i = from; i < to; i++) { expression += written[i]; at.push(i); }
  };
  for (const match of written.matchAll(PLACEHOLDER)) {
    const start = match.index + match[0].indexOf(match[1]);
    keep(next, match.index);
    keep(start, start + match[1].length);
    citations.push({ name: [start, start + match[1].length], whole: [match.index, match.index + match[0].length] });
    next = match.index + match[0].length;
  }
  keep(next, written.length);

  const found: NameAt[] = [];
  parseExpression(expression, {}, undefined).iterate({
    enter(node) {
      if (node.type.name !== 'VariableName') return;
      const parent = node.node.parent;
      if (parent?.type.name === 'FunctionInvocation' && parent.firstChild?.from === node.from) return;
      let end = node.to;
      for (let up = parent; up?.type.name === 'PathExpression' && up.from === node.from; up = up.parent) end = up.to;
      const span: [number, number] = [at[node.from], at[end - 1] + 1];
      const citation = citations.find(({ name }) => name[0] === span[0] && name[1] === span[1]);
      const [from, to] = citation?.whole ?? span;
      found.push({ name: expression.slice(node.from, node.to), from, to });
    },
  });
  return found;
}

/** Both evaluators have these (feelin and feel.py); docs/reference.qmd lists them under "Expressions". */
export const FUNCTIONS: ReadonlySet<string> = new Set(['not', 'contains', 'starts with', 'ends with', 'substring after', 'substring before', 'upper case',
  'lower case', 'string length', 'count', 'sum', 'min', 'max', 'mean', 'abs', 'is defined']);

/** Syntax feelin reads and feel.py leaves out, refused so a study runs the same in both. */
const BEYOND: Record<string, string> = {
  QuantifiedExpression: 'some/every … satisfies',
  ForExpression: 'for … return',
  InstanceOfExpression: 'instance of',
  FunctionDefinition: 'a function definition',
  DateTimeLiteral: 'a date or a time',
  Interval: 'a range ([a..b])',
  SimplePositiveUnaryTest: 'a unary test',
  between: 'between',
};

function insideFilter(node: { node: SyntaxNode; from: number }): boolean {
  for (let up = node.node.parent; up; up = up.parent) {
    const bracket = up.type.name === 'FilterExpression' ? up.getChild('[') : null;
    if (bracket && node.from >= bracket.to) return true;
  }
  return false;
}

/** Why the expression is not FEEL, or not the FEEL both runtimes run, or undefined when it is. */
export function feelSyntaxError(written: string): string | undefined {
  const expression = cited(written);
  // feelin's parser recovers from Python and JavaScript idioms without an error node; name them outright.
  const code = expression.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const idiom = code.match(/==|&&|\|\||'|!(?!=)/);
  if (idiom) return `not FEEL: ${JSON.stringify(idiom[0])} (FEEL writes = , and, or, not(x), "text")`;
  if (/\[\s*0\s*\]/.test(code)) return 'not FEEL: [0] (a FEEL list starts at 1)';
  const method = code.match(/\.\s*[A-Za-z_]\w*\s*\(/);
  if (method) return `not FEEL: ${JSON.stringify(method[0])} calls a method; FEEL calls functions by name (count(x), upper case(s))`;
  let error: string | undefined;
  const text = (node: { from: number; to: number }): string => expression.slice(node.from, node.to).trim();
  parseExpression(expression, {}, undefined).iterate({
    enter(node) {
      if (error) return false;
      if (node.type.isError) {
        error = `not FEEL at ${node.from}: ${JSON.stringify(expression.slice(node.from, node.from + 12) || expression)}`;
      } else if (BEYOND[node.type.name]) {
        error = `uses ${BEYOND[node.type.name]}, which the FEEL a study runs everywhere leaves out`;
      } else if (node.type.name === 'ArithOp' && text(node) === '**') {
        error = 'uses x ** y, which the FEEL a study runs everywhere leaves out';
      } else if (node.type.name === 'FunctionInvocation' && insideFilter(node)) {
        error = 'calls a function inside a filter\'s condition, which the FEEL a study runs everywhere leaves out: filter first, then call it on the list (count(xs[item > 1]))';
      } else if (node.type.name === 'FunctionInvocation') {
        const name = text(node.node.firstChild ?? node);
        if (!FUNCTIONS.has(name)) error = `calls the function ${JSON.stringify(name)}, which the FEEL a study runs everywhere leaves out (it has ${[...FUNCTIONS].join(', ')})`;
      }
      return undefined;
    },
  });
  return error;
}

const ORDERED = '__ordered';
const DEFINED = '__defined';
const RELATIONS = new Set(['<', '<=', '>', '>=']);

/** DMN orders a number with a number and a string with a string, else null; feelin says false, so `not(1 < "b")` would hold. */
function ordered(left: unknown, relation: string, right: unknown): boolean | null {
  const kind = typeof left;
  if (left === null || right === null || kind !== typeof right || (kind !== 'number' && kind !== 'string')) return null;
  const [a, b] = [left as number | string, right as number | string];
  return relation === '<' ? a < b : relation === '<=' ? a <= b : relation === '>' ? a > b : a >= b;
}

function defined(value: unknown): boolean {
  return value !== null && value !== undefined;
}

/** The name a path, an index or a name starts from; none for any other expression. */
function rootName(node: SyntaxNode, expression: string): string | undefined {
  let root: SyntaxNode | null = node;
  while (root && (root.type.name === 'PathExpression' || root.type.name === 'FilterExpression')) root = root.firstChild;
  return root?.type.name === 'VariableName' ? expression.slice(root.from, root.to) : undefined;
}

/** `is defined(x)`, which feelin lacks, reads as in feel.py: a name when a scope declares it, a path when it reaches a value. */
function forFeelin(expression: string, declared: Set<string>): string {
  const spell = (node: SyntaxNode): string => {
    // A filter's condition stays as written: feelin loses the item's scope inside `ordered`, and null drops an item as false does.
    if (node.type.name === 'FilterExpression' && node.firstChild) {
      return spell(node.firstChild) + expression.slice(node.firstChild.to, node.to);
    }
    const [left, operator, right] = [node.firstChild, node.firstChild?.nextSibling, node.lastChild];
    const relation = operator && expression.slice(operator.from, operator.to);
    if (node.type.name === 'Comparison' && operator?.type.name === 'CompareOp' && left && right && RELATIONS.has(relation!)) {
      return `${ORDERED}(${spell(left)}, "${relation}", ${spell(right)})`;
    }
    const argument = node.getChild('PositionalParameters')?.firstChild;
    if (node.type.name === 'FunctionInvocation' && left && expression.slice(left.from, left.to) === 'is defined' && argument && !argument.nextSibling) {
      const root = rootName(argument, expression);
      if (root !== undefined && !declared.has(root)) return 'false';
      return argument.type.name === 'VariableName' ? 'true' : `${DEFINED}(${spell(argument)})`;
    }
    let text = '';
    let at = node.from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      text += expression.slice(at, child.from) + spell(child);
      at = child.to;
    }
    return text + expression.slice(at, node.to);
  };
  return spell(parseExpression(expression, {}, undefined).topNode);
}

/** An expression that is not FEEL, or names something no scope declares, is an error. */
export function evaluateFeel(written: string, context: Record<string, unknown>): FeelResult {
  const expression = cited(written);
  const syntax = feelSyntaxError(expression);
  if (syntax) return { value: null, error: syntax };
  try {
    // A name a scope declares but has not written is null, not missing.
    const declared = Object.fromEntries(Object.entries(context).map(([name, value]) => [name, value === undefined ? null : value]));
    const { value, warnings } = evaluate(forFeelin(expression, new Set(Object.keys(declared))), { ...declared, [ORDERED]: ordered, [DEFINED]: defined });
    const missing = warnings.find((warning) => warning.type === 'NO_VARIABLE_FOUND');
    if (missing) {
      const name = /'([^']+)'/.exec(missing.message)?.[1] ?? missing.message;
      return { value: null, error: `'${name}' is not declared by any scope in this run` };
    }
    return { value: value ?? null };
  } catch (error) {
    return { value: null, error: (error as Error).message };
  }
}
