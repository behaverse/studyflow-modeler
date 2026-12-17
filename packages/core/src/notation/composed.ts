import { PLACEHOLDER } from '@core/placeholder';

/**
 * An attribute its siblings spell (`meta.composedOf`), as a URI template (RFC 6570): the `implementation`
 * `behaverse://assessment-{runtime}{@release}` is what a `runtime` and a `release` make. The whole is the one kept.
 */
export type Composed = {
  /** Local names, as its parts'. */
  name: string;
  template: string;
  /** In the template's order, where a part says more of the one before it. */
  parts: readonly Part[];
};

/** `values` are an enumeration's. */
export type Part = { name: string; values?: readonly string[]; default?: string };

export type Parts = Record<string, string | undefined>;

/**
 * RFC 6570's operators (its appendix A), and `@`, which it reserves for later: what goes before a value, whether the
 * value's name does too, and whether the value may hold reserved characters.
 */
const OPERATORS: Record<string, { first: string; named: boolean; reserved: boolean }> = {
  '': { first: '', named: false, reserved: false },
  '+': { first: '', named: false, reserved: true },
  '#': { first: '#', named: false, reserved: true },
  '.': { first: '.', named: false, reserved: false },
  '/': { first: '/', named: false, reserved: false },
  ';': { first: ';', named: true, reserved: false },
  '?': { first: '?', named: true, reserved: false },
  '&': { first: '&', named: true, reserved: false },
  '@': { first: '@', named: false, reserved: false },
};

/** One variable an expression, without the RFC's lists and modifiers. */
const EXPRESSION = /\{([+#./;?&@]?)([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)\}/g;

const UNRESERVED = '(?:[A-Za-z0-9\\-._~]|%[0-9A-Fa-f]{2})';
const RESERVED = "[:/?#\\[\\]@!$&'()*+,;=]";

/** The names a template cites, in order. */
export function citedIn(template: string): string[] {
  return [...template.matchAll(EXPRESSION)].map(([, , name]) => name);
}

/** Undefined while a part with nothing before it (`{runtime}`) is unset: the RFC would leave a hole there. */
export function compose({ template }: Composed, parts: Parts): string | undefined {
  let complete = true;
  const whole = template.replace(EXPRESSION, (_written, operator: string, name: string) => {
    const { first, named } = OPERATORS[operator];
    const value = parts[name];
    if (!value) complete &&= first !== '';
    return value ? `${first}${named ? `${name}=` : ''}${value}` : '';
  });
  return complete ? whole : undefined;
}

/** Empty for a whole the template does not read, as another plugin's `implementation`. */
export function partsOf({ template, parts }: Composed, whole: unknown): Parts {
  const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let source = '';
  let at = 0;
  for (const { 0: written, 1: operator, 2: name, index } of template.matchAll(EXPRESSION)) {
    const { first, named, reserved } = OPERATORS[operator];
    const values = parts.find((part) => part.name === name)?.values;
    // Values are written as they are, so one the RFC would encode does not read back; a `{placeholder}` waits for the run.
    const value = values ? [...values.map(literal), PLACEHOLDER.source].join('|')
      : `(?:${reserved ? `${UNRESERVED}|${RESERVED}` : UNRESERVED})+?|${PLACEHOLDER.source}`;
    const part = `${literal(first)}${named ? `${literal(name)}=` : ''}(?<${name}>${value})`;
    source += literal(template.slice(at, index)) + (first ? `(?:${part})?` : part);
    at = index + written.length;
  }
  source += literal(template.slice(at));
  return { ...new RegExp(`^${source}$`, 'u').exec(String(whole ?? ''))?.groups };
}

/** A part says more of the one before it (a release is of one build), so it goes when that one changes. */
export function recompose(composed: Composed, held: Parts, changes: Parts): string | undefined {
  const next: Parts = {};
  let changed = false;
  for (const { name } of composed.parts) {
    next[name] = name in changes ? changes[name] : changed ? undefined : held[name];
    changed ||= next[name] !== held[name];
  }
  return compose(composed, next);
}
