/**
 * Splices a run's state and records into the text it was given, so a line diff shows them alone. `yaml` gives node
 * positions, which js-yaml does not.
 */
import { isMap, isScalar, isSeq, parseDocument, type Document, type Node, type Pair, type Scalar, type YAMLMap, type YAMLSeq } from 'yaml';

import { PROV } from '@core/constants';
import { choreographyToProcessIn } from '@core/model/choreography';
import { StudyModel, isElement, type Element, type State, type Value } from '@core/model/index';
import type { Metamodel } from '@core/model/metamodel';
import { fileKey, modelKey } from '@core/model/names';
import { RESERVED_DOC_KEYS } from '@core/model/yaml/read';
import { spelledElement, writeStudy } from '@core/model/yaml/write';
import { documentText, readStudy } from '@core/model/yaml/text';

/** Entries sit under it by type; BPMN's `extensionElements` list holds them where their types interleave. */
const EXTENSIONS = 'extensions';
const ENTRY_LISTS = [EXTENSIONS, 'extensionElements'];

type Edit = { start: number; end: number; text: string };

/** `key` is set when its list is keyed by id. */
type Found = { map: YAMLMap; key?: Scalar };

/** `dropped` counts among the element's records alone, not all its entries. */
type Change = { dropped: number[]; added: Element[] };

/** Whether a key comes after the entries: documentation, a list of elements it holds. */
type Trailing = (key: string) => boolean;

const isRecord = (entry: unknown): boolean => isElement(entry) && entry.type === PROV.Activity;
const isRecordMap = (item: unknown): boolean => isMap(item) && item.get('type') === PROV.Activity;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const entriesOf = (element: Element): Value[] => (Array.isArray(element.extensionElements) ? element.extensionElements : []);
const keyIs = (pair: Pair, name: string): boolean => isScalar(pair.key) && String(pair.key.value) === name;

const lineStart = (text: string, offset: number): number => text.lastIndexOf('\n', offset - 1) + 1;
/** `offset` itself when a line starts there. */
const lineAfter = (text: string, offset: number): number => (offset === 0 || text[offset - 1] === '\n' ? offset : text.indexOf('\n', offset) + 1 || text.length);
const columnOf = (text: string, offset: number): number => offset - lineStart(text, offset);
/** Empty lines stay empty. */
const indented = (block: string, column: number): string => block.replace(/^(?=.)/gm, ' '.repeat(column));
/** The lines under `key`, at column 0. */
const heldText = (key: string, value: unknown): string => documentText({ [key]: value }).replace(/^.*\n/, '').replace(/^ {2}/gm, '');

/** As `parseStudy` reads it; warnings are dropped, since the run reported them. */
function studyOf(text: string, metamodel: Metamodel): StudyModel {
  const model = new StudyModel(readStudy(text, metamodel, () => {}), metamodel);
  choreographyToProcessIn(model);
  return model;
}

/**
 * Undefined when the run changed more than state and records, no record fits where the text spells a stamped element,
 * or the copy reads back otherwise.
 */
export function executedText(source: string, executed: StudyModel): string | undefined {
  const { metamodel } = executed;
  const text = source.endsWith('\n') ? source : `${source}\n`;
  const doc = parseDocument(text);
  const top = doc.contents;
  if (doc.errors.length > 0 || !isMap(top) || top.flow) return undefined;
  let registered: StudyModel;
  try {
    registered = studyOf(text, metamodel);
  } catch {
    return undefined;
  }

  const edits: Edit[] = [];
  for (const element of registered.elements()) {
    const ran = executed.get(element.id);
    const change = ran && changeIn(entriesOf(element), entriesOf(ran));
    if (!change) return undefined;
    if (change.dropped.length === 0 && change.added.length === 0) continue;
    const found = foundIn(top, registered, element);
    const added = change.added.map((entry) => spelledElement(metamodel, entry, PROV.Activity));
    const made = found && recordEdits(text, doc, found, change.dropped, added, trailingOf(registered, element));
    if (!made) return undefined;
    edits.push(...made);
  }
  const state = stateEdit(text, top, registered.study.state, executed.study.state);
  if (state) edits.push(state);

  const spliced = applied(text, edits);
  if (spliced === undefined) return undefined;
  try {
    return same(writeStudy(studyOf(spliced, metamodel).study, metamodel), writeStudy(executed.study, metamodel)) ? spliced : undefined;
  } catch {
    return undefined;
  }
}

/** A run only takes records out and adds records after the rest; any other change is undefined. */
function changeIn(before: Value[], after: Value[]): Change | undefined {
  const dropped: number[] = [];
  let kept = 0;
  let record = 0;
  for (const entry of before) {
    if (kept < after.length && same(entry, after[kept])) kept += 1;
    else if (isRecord(entry)) dropped.push(record);
    else return undefined;
    if (isRecord(entry)) record += 1;
  }
  const added = after.slice(kept);
  return added.every(isRecord) ? { dropped, added: added as Element[] } : undefined;
}

function trailingOf(model: StudyModel, element: Element): Trailing {
  const { metamodel } = model;
  const host = model.host(element);
  const own = metamodel.has(host) ? metamodel.descriptor(host).propertiesByName : {};
  return (key) => {
    const p = own[modelKey(metamodel, host, key)];
    return !!p?.isMany && !p.isReference && metamodel.has(p.type);
  };
}

/** Found as `patchDoc` finds it in the file's tree. */
function foundIn(top: YAMLMap, model: StudyModel, element: Element): Found | undefined {
  const chain: Element[] = [];
  for (let at: Element | undefined = element; at; at = model.parentOf(at)) chain.unshift(at);
  const [root, ...path] = chain;
  let found = (RESERVED_DOC_KEYS.has(root.id ?? '') ? undefined : heldIn(top, root.id)) ?? heldIn(top.get('elements', true), root.id);
  for (const child of path) {
    const holder = model.holderOf(child);
    if (!found || !holder?.parent) return undefined;
    const value = found.map.get(fileKey(model.metamodel, model.host(holder.parent), holder.key), true) ?? found.map.get(holder.key, true);
    found = Array.isArray(holder.parent[holder.key]) ? heldIn(value, child.id) : isMap(value) ? { map: value } : undefined;
  }
  return found;
}

/** `list` keyed by id, as the writer spells one, or plain. */
function heldIn(list: unknown, id: string | undefined): Found | undefined {
  if (id === undefined) return undefined;
  if (isMap(list)) {
    const pair = list.items.find((item) => keyIs(item, id));
    return pair && isMap(pair.value) ? { map: pair.value, key: pair.key as Scalar } : undefined;
  }
  const item = isSeq(list) ? list.items.find((each) => isMap(each) && String(each.get('id')) === id) : undefined;
  return isMap(item) ? { map: item } : undefined;
}

/** Any comment on its last line included. */
const endOf = (pair: Pair): number => ((pair.value as Node | null) ?? (pair.key as Node)).range![2];

/** `added` go after the element's records, else under `extensions` of their own before its `trailing` keys. Undefined
 * when the list they go to is not in block style. */
function recordEdits(text: string, doc: Document, { map, key }: Found, dropped: number[], added: Record<string, unknown>[], trailing: Trailing): Edit[] | undefined {
  const entries = map.items.find((item) => ENTRY_LISTS.some((name) => keyIs(item, name)));
  const held = entries?.value;
  // An element written in braces, or one whose entries are, is respelled as a block.
  if (map.flow || ((isMap(held) || isSeq(held)) && held.flow)) return [respelled(text, doc, map, key, dropped, added, trailing)];
  // BPMN's one list of entries takes the records among them, each with its type.
  if (isSeq(held)) return listEdits(text, held, held.items.filter(isRecordMap), dropped, added.map((record) => ({ type: PROV.Activity, ...record })), String((entries!.key as Scalar).value));
  const holder = isMap(held) ? held : map;
  const listed = map.items.find((item) => keyIs(item, PROV.Activity)) ?? holder.items.find((item) => keyIs(item, PROV.Activity));
  if (listed) {
    const list = listed.value;
    if (!isSeq(list) || list.flow) return undefined;
    if (added.length === 0 && dropped.length === list.items.length) {
      // Its last record gone, the list goes, and the `extensions` that held nothing else.
      const gone = holder !== map && holder.items.length === 1 && holder.items[0] === listed ? entries! : listed;
      return [{ start: lineStart(text, (gone.key as Node).range![0]), end: lineAfter(text, endOf(gone)), text: '' }];
    }
    return listEdits(text, list, list.items, dropped, added, PROV.Activity);
  }
  if (dropped.length > 0) return undefined;
  if (holder !== map) {
    // The element's `extensions` take a `prov:Activity` list after their last entry.
    const start = lineAfter(text, endOf(holder.items[holder.items.length - 1]));
    return [{ start, end: start, text: indented(heldText(EXTENSIONS, { [PROV.Activity]: added }), columnOf(text, (holder.items[0].key as Node).range![0])) }];
  }
  const before = map.items.find((item) => isScalar(item.key) && trailing(String(item.key.value)));
  const start = before ? lineStart(text, (before.key as Node).range![0]) : lineAfter(text, endOf(map.items[map.items.length - 1]));
  return [{ start, end: start, text: indented(documentText({ [EXTENSIONS]: { [PROV.Activity]: added } }), columnOf(text, (map.items[0].key as Node).range![0])) }];
}

/** Undefined when a record `dropped` names is not there. */
function listEdits(text: string, list: YAMLSeq, records: unknown[], dropped: number[], added: Record<string, unknown>[], key: string): Edit[] | undefined {
  if (dropped.some((index) => !records[index])) return undefined;
  const edits = dropped.map((index): Edit => ({ start: lineStart(text, (records[index] as Node).range![0]), end: lineAfter(text, (records[index] as Node).range![2]), text: '' }));
  if (added.length > 0) {
    const start = lineAfter(text, list.range![2]);
    edits.push({ start, end: start, text: indented(heldText(key, added), columnOf(text, list.range![0])) });
  }
  return edits;
}

/** An element written in braces becomes a block to take its records. */
function respelled(text: string, doc: Document, map: YAMLMap, key: Scalar | undefined, dropped: number[], added: Record<string, unknown>[], trailing: Trailing): Edit {
  const block = heldText('element', withRecords(map.toJS(doc) as Record<string, unknown>, dropped, added, trailing)).replace(/\n$/, '');
  // Keyed by its id, the block starts on the line after the key; in a plain list, after the dash.
  if (key) return { start: text.indexOf(':', key.range![1]) + 1, end: map.range![1], text: `\n${indented(block, columnOf(text, key.range![0]) + 2)}` };
  const column = columnOf(text, map.range![0]);
  return { start: map.range![0], end: map.range![1], text: indented(block, column).slice(column) };
}

/** Puts the records where {@link recordEdits} does. */
function withRecords(body: Record<string, unknown>, dropped: number[], added: Record<string, unknown>[], trailing: Trailing): Record<string, unknown> {
  const kept = (list: unknown[], counted: (entry: unknown) => boolean): unknown[] => {
    let record = -1;
    return list.filter((entry) => !(counted(entry) && dropped.includes(++record)));
  };
  const own = body[PROV.Activity];
  if (Array.isArray(own)) return { ...body, [PROV.Activity]: [...kept(own, () => true), ...added] };
  const name = ENTRY_LISTS.find((candidate) => candidate in body);
  const held = name === undefined ? undefined : body[name];
  if (Array.isArray(held)) return { ...body, [name!]: [...kept(held, isRecord), ...added.map((record) => ({ type: PROV.Activity, ...record }))] };
  if (held && typeof held === 'object') {
    const records = (held as Record<string, unknown>)[PROV.Activity];
    const listed = Array.isArray(records) ? records : records === undefined ? [] : [records];
    return { ...body, [name!]: { ...(held as Record<string, unknown>), [PROV.Activity]: [...kept(listed, () => true), ...added] } };
  }
  const entries = Object.entries(body);
  const at = entries.findIndex(([key]) => trailing(key));
  entries.splice(at < 0 ? entries.length : at, 0, [EXTENSIONS, { [PROV.Activity]: added }]);
  return Object.fromEntries(entries);
}

/** At the end of the file, after a blank line, when it holds no state. */
function stateEdit(text: string, top: YAMLMap, before: State | undefined, after: State | undefined): Edit | undefined {
  if (same(before ?? {}, after ?? {})) return undefined;
  const block = after && Object.keys(after).length > 0 ? documentText({ state: after }) : '';
  const pair = top.items.find((item) => keyIs(item, 'state'));
  if (!pair) return { start: text.length, end: text.length, text: block && `\n${block}` };
  return { start: lineStart(text, (pair.key as Node).range![0]), end: lineAfter(text, endOf(pair)), text: block };
}

/** Undefined when two edits overlap. */
function applied(text: string, edits: Edit[]): string | undefined {
  let out = '';
  let at = 0;
  for (const edit of edits.toSorted((a, b) => a.start - b.start)) {
    if (edit.start < at) return undefined;
    out += text.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + text.slice(at);
}
