/**
 * Words read from a language file: JSON with the English text as the key, `"Last saved {when}": "Zuletzt gespeichert
 * {when}"`, a value written into a text by a placeholder as a study's texts write one (`{name}`, `{share:%}`;
 * core/placeholder.ts), and a count's forms as keys of their own (`{count} changes_one`, `{count} changes_other`),
 * picked by the language's plural rules (`Intl.PluralRules`). No library: a translation lists the texts it has, and
 * one it lacks is read in the next language, English last.
 */
import { DRAWN_PLACEHOLDER, drawnValue } from '@core/placeholder';

/** A language file: a text for each English text, and sections (an app's attribute labels) beside them. */
export type Messages = { readonly [key: string]: string | Messages };

type PluralForm = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/** The texts of a language file, a count's forms as one (`{count} changes_one` is `{count} changes`); a section is none. */
export type MessageKey<M> = {
  [K in keyof M & string]: M[K] extends string ? (K extends `${infer Base}_${PluralForm}` ? Base : K) : never;
}[keyof M & string];

function lookup(messages: Messages | undefined, key: string): string | undefined {
  const text = messages?.[key];
  return typeof text === 'string' ? text : undefined;
}

/** The first of `tags` (a browser's languages, `fr-CA`) there is a file for, by its language alone; else `fallback`. */
export function languageOf(tags: readonly string[], available: readonly string[], fallback = 'en'): string {
  return tags.map((tag) => tag.split('-')[0].toLowerCase()).find((tag) => available.includes(tag)) ?? fallback;
}

/**
 * The text `key` names, in the first of `languages` that has it, with `values` drawn into its placeholders as a view
 * draws a study's (a number after `:%` as a percentage); a key with a count's forms takes the one `values.count` calls
 * for in `locale`. A value that is no text, number or truth (an element the caller draws) comes back in its place among
 * the text's parts; with none, the text comes back whole. A key no language has comes back as itself, and a placeholder
 * no value fills stays as written, so either shows where it is.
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
