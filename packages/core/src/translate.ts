/** A text a translation lacks is read in the next language, English last; `Intl.PluralRules` picks a count's form. */
import { DRAWN_PLACEHOLDER, drawnValue } from '@core/placeholder';

/** Sections (an app's attribute labels) sit beside the texts. */
export type Messages = { readonly [key: string]: string | Messages };

type PluralForm = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/** A count's forms are one key (`{count} changes_one` is `{count} changes`); a section is none. */
export type MessageKey<M> = {
  [K in keyof M & string]: M[K] extends string ? (K extends `${infer Base}_${PluralForm}` ? Base : K) : never;
}[keyof M & string];

function lookup(messages: Messages | undefined, key: string): string | undefined {
  const text = messages?.[key];
  return typeof text === 'string' ? text : undefined;
}

/** By language alone: `fr-CA` takes `fr`. */
export function languageOf(tags: readonly string[], available: readonly string[], fallback = 'en'): string {
  return tags.map((tag) => tag.split('-')[0].toLowerCase()).find((tag) => available.includes(tag)) ?? fallback;
}

/**
 * A value that is an object (an element the caller draws) makes the result a list of parts. A missing key or an
 * unfilled placeholder stays as written, so it shows.
 */
export function translate(
  languages: readonly (Messages | undefined)[],
  locale: string,
  key: string,
  values: Readonly<Record<string, unknown>> = {},
): string | unknown[] {
  const count = values.count;
  const forms = typeof count === 'number' ? [`${key}_${new Intl.PluralRules(locale).select(count)}`, `${key}_other`] : [];
  const text = languages.reduce<string | undefined>(
    (found, language) => found ?? [...forms, key].reduce<string | undefined>((hit, candidate) => hit ?? lookup(language, candidate), undefined),
    undefined,
  );
  if (text === undefined) return key;
  const parts: unknown[] = [];
  let at = 0;
  for (const match of text.matchAll(DRAWN_PLACEHOLDER)) {
    parts.push(text.slice(at, match.index));
    const value = values[match[1]];
    parts.push(typeof value === 'object' && value !== null ? value : drawnValue(value, !!match[2]) ?? match[0]);
    at = match.index + match[0].length;
  }
  parts.push(text.slice(at));
  return parts.every((part) => typeof part === 'string') ? parts.join('') : parts.filter((part) => part !== '');
}
