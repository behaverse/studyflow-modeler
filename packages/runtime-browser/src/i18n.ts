/** A translation is a sibling of `locales/en.json` listed in `LANGUAGES`; a text it lacks is shown in English. */
import { createElement, Fragment, type ReactNode } from 'react';
import { languageOf, translate, type MessageKey, type Messages } from '@core/translate';
import en from '@runner/locales/en.json';

const LANGUAGES: Readonly<Record<string, Messages>> = { en };

const locale = languageOf(typeof navigator === 'undefined' ? [] : navigator.languages, Object.keys(LANGUAGES));
const languages = [LANGUAGES[locale], en];

export type TextKey = MessageKey<typeof en>;

/** With an element among `values`, the result is the text's parts around it. */
export function t(text: TextKey, values?: Readonly<Record<string, string | number>>): string;
export function t(text: TextKey, values: Readonly<Record<string, ReactNode>>): ReactNode;
export function t(text: TextKey, values?: Readonly<Record<string, ReactNode>>): ReactNode {
  const shown = translate(languages, locale, text, values);
  return typeof shown === 'string' ? shown : createElement(Fragment, null, ...(shown as ReactNode[]));
}
