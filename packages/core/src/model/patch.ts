import { RESERVED_DOC_KEYS, type YamlDoc } from '@core/model/yaml/read';
import { isMapping, type Element, type StudyModel } from '@core/model/index';
import { EVENT_KINDS, fileKey, modelKey } from '@core/model/names';
import { expandInlineFlow, keyedMapToList } from '@core/model/spelling';
import { toLocalName } from '@core/naming';

type Node = Record<string, unknown>;

/** Opens a flow written `A -> B` into a mapping on the way; undefined where the tree spells `element` some other way. */
function nodeOf(doc: YamlDoc, model: StudyModel, element: Element): Node | undefined {
  const chain: Element[] = [];
  for (let at: Element | undefined = element; at; at = model.parentOf(at)) chain.unshift(at);
  const [root] = chain;
  if (!root?.id) return undefined;
  const listed = Array.isArray(doc.elements) ? doc.elements.find((entry) => isMapping(entry) && entry.id === root.id) : undefined;
  let node: unknown = !RESERVED_DOC_KEYS.has(root.id) && isMapping(doc[root.id]) ? doc[root.id] : listed ?? writtenInside(doc, root.id);
  for (let i = 1; i < chain.length && isMapping(node); i += 1) {
    const child = chain[i];
    const holder = model.holderOf(child);
    if (!holder) return undefined;
    const isMany = Array.isArray(chain[i - 1][holder.key]);
    const held: unknown = node[fileKey(model.metamodel, model.host(chain[i - 1]), holder.key)] ?? node[holder.key];
    if (!isMany) node = held;
    else if (Array.isArray(held)) node = held.find((entry) => isMapping(entry) && entry.id === child.id);
    else if (isMapping(held) && typeof child.id === 'string' && child.id in held) {
      if (!isMapping(held[child.id])) {
        const { id: _id, ...opened } = expandInlineFlow(keyedMapToList({ [child.id]: held[child.id] })[0]) as Node;
        held[child.id] = opened;
      }
      node = held[child.id];
    } else return undefined;
  }
  return isMapping(node) ? node : undefined;
}

/** A data store written inside its one reference (`model/stores.ts`) names its id there. */
function writtenInside(value: unknown, id: string): Node | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = writtenInside(item, id);
      if (found) return found;
    }
    return undefined;
  }
  if (!isMapping(value)) return undefined;
  if (value.id === id) return value;
  for (const item of Object.values(value)) {
    const found = writtenInside(item, id);
    if (found) return found;
  }
  return undefined;
}

/** `key` as the file writes it or by BPMN's name; an event's kind names its definitions. */
export function attributeOf(model: StudyModel, element: Element, key: string): { name: string; key: string } | undefined {
  const host = model.host(element);
  const local = toLocalName(key);
  if (model.property(element, local)) return { name: local, key };
  const name = modelKey(model.metamodel, host, key);
  if (name !== key && model.property(element, name)) return { name, key };
  if (model.property(element, 'eventDefinitions') && Object.values(EVENT_KINDS).some((kind) => kind.key === key)) return { name: 'eventDefinitions', key };
  return undefined;
}

function spellingsOf(model: StudyModel, element: Element, name: string): string[] {
  const kinds = name === 'eventDefinitions' ? Object.values(EVENT_KINDS).map((kind) => kind.key) : [];
  return [name, fileKey(model.metamodel, model.host(element), name), ...kinds];
}

/**
 * Takes out every other spelling of the property; `null` clears it. False when the tree does not spell `element` as a
 * mapping. Reading the tree back checks the value.
 */
export function patchDoc(doc: YamlDoc, model: StudyModel, element: Element, attribute: string, value: unknown): boolean {
  const node = nodeOf(doc, model, element);
  if (!node) return false;
  const name = attributeOf(model, element, attribute)?.name ?? attribute;
  for (const key of spellingsOf(model, element, name)) delete node[key];
  if (value !== null && value !== undefined) node[attribute] = value;
  return true;
}
