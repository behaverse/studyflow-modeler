/**
 * The modeler's words, written in English where they are used, `t('Last saved {when}', { when })`, and listed in
 * `locales/en.json`, which typecheck holds every `t` to. The file is JSON with the English text as the key, a value's
 * placeholder written as a study's texts write one (`{name}`, `{share:%}`), and `_one`/`_other` keys for a count's
 * forms (core/translate.ts, no library). A translation is a sibling file (`fr.json`) listed in `LANGUAGES`, and a text
 * it lacks is shown in English. The language is the first of the browser's there is a file for.
 */
import { createElement, Fragment, type ReactNode } from 'react';
import type { AttributeSpec } from '@core/notation';
import { toLocalName } from '@core/naming';
import { languageOf, translate, type MessageKey, type Messages } from '@core/translate';
import en from '@modeler/locales/en.json';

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

const ATTRIBUTE_LABELS: Readonly<Record<string, string>> = { ...en.attributes, ...(LANGUAGES[locale].attributes as Messages) };

function humanize(name: string): string {
  const spaced = name
    .replace(/[_-]+/g, ' ')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** An attribute's label: the one its schema gives it (`meta.label`), else the language file's for its name, else its name spaced. */
export function attributeLabel(key: string | AttributeSpec): string {
  if (typeof key !== 'string') return key.meta?.label ?? attributeLabel(key.ns?.name ?? key.name);
  if (key in ATTRIBUTE_LABELS) return ATTRIBUTE_LABELS[key];
  const localName = toLocalName(key);
  if (!localName) return key;
  if (localName !== key && localName in ATTRIBUTE_LABELS) return ATTRIBUTE_LABELS[localName];
  return humanize(localName);
}
