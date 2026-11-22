/**
 * The browser runner's words, for the participant and for whoever runs the study, written in English where they are
 * used, `t('Thank you for participating.')`, and listed in `locales/en.json`, which typecheck holds every `t` to. The
 * file is JSON with the English text as the key, a value's placeholder written as a study's texts write one (`{name}`,
 * `{share:%}`), and `_one`/`_other` keys for a count's forms (core/translate.ts, no library). A translation is a sibling
 * file (`fr.json`) listed in `LANGUAGES`, and a text it lacks is shown in English. The language is the first of the
 * browser's there is a file for.
 */
import { createElement, Fragment, type ReactNode } from 'react';
import { languageOf, translate, type MessageKey, type Messages } from '@core/translate';
import en from '@runner/locales/en.json';

const LANGUAGES: Readonly<Record<string, Messages>> = { en };

const locale = languageOf(typeof navigator === 'undefined' ? [] : navigator.languages, Object.keys(LANGUAGES));
const languages = [LANGUAGES[locale], en];

export type TextKey = MessageKey<typeof en>;

/** `text` in the page's language, with `values` written into it; with an element among them, the text's parts round it. */
export function t(text: TextKey, values?: Readonly<Record<string, string | number>>): string;
export function t(text: TextKey, values: Readonly<Record<string, ReactNode>>): ReactNode;
export function t(text: TextKey, values?: Readonly<Record<string, ReactNode>>): ReactNode {
  const shown = translate(languages, locale, text, values);
  return typeof shown === 'string' ? shown : createElement(Fragment, null, ...(shown as ReactNode[]));
}
