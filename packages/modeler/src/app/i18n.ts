/** A translation is a sibling of `locales/en.json` listed in `LANGUAGES`; a text it lacks shows in English. */
import { createElement, Fragment, type ReactNode } from 'react';
import type { AttributeSpec } from '@core/notation';
import { toLocalName } from '@core/naming';
import { languageOf, translate, type MessageKey, type Messages } from '@core/translate';
import en from '@modeler/locales/en.json';

const LANGUAGES: Readonly<Record<string, Messages>> = { en };

const locale = languageOf(typeof navigator === 'undefined' ? [] : navigator.languages, Object.keys(LANGUAGES));
const languages = [LANGUAGES[locale], en];

export type TextKey = MessageKey<typeof en>;

/** With an element among `values`, the text's parts are returned round it as a fragment. */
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

export function attributeLabel(key: string | AttributeSpec): string {
  if (typeof key !== 'string') return key.meta?.label ?? attributeLabel(key.ns?.name ?? key.name);
  if (key in ATTRIBUTE_LABELS) return ATTRIBUTE_LABELS[key];
  const localName = toLocalName(key);
  if (!localName) return key;
  if (localName !== key && localName in ATTRIBUTE_LABELS) return ATTRIBUTE_LABELS[localName];
  return humanize(localName);
}
