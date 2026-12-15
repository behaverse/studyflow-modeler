/** A reference is an id, or a list of ids where the metamodel says many. */

import { BPMN } from '@core/constants.ts';
import { idOf, isElement, type Element, type StudyModel, type Value } from '@core/model/index.ts';
import { resolvePlaceholdersIn } from '@core/model/state.ts';

export function nameOf(element: Element | undefined): string {
  return typeof element?.name === 'string' ? element.name : '';
}

/**
 * `{placeholders}` resolved, and an unnamed store reference given its store's: what a caption is sized from. The
 * element keeps the name as written.
 */
export function drawnNameOf(model: StudyModel, element: Element | undefined): string {
  const store = element && !nameOf(element) && model.host(element) === BPMN.DataStoreReference ? model.get(idOf(element.dataStoreRef) ?? undefined) : undefined;
  return resolvePlaceholdersIn(model, nameOf(element) || nameOf(store), typeof element?.id === 'string' ? element.id : '');
}

export function listOf(element: Element | undefined, key: string): Element[] {
  const value = element?.[key];
  return Array.isArray(value) ? value.filter(isElement) : [];
}

/** The ids a reference holds: one, or a list (a data association's `sourceRef`). */
export function idsIn(value: Value | undefined): string[] {
  return (Array.isArray(value) ? value : value === undefined ? [] : [value]).map(idOf).filter((id): id is string => !!id);
}

/** The element `owner` refers to under `key`: the first, when it refers to many. */
export function refOf(model: StudyModel, owner: Element | undefined, key: string): Element | undefined {
  return model.get(idsIn(owner?.[key])[0]);
}

/** Refer `owner` under `key` to `target`, as one id or a list of one where the metamodel says many; none clears it. */
export function setRef(model: StudyModel, owner: Element, key: string, target: Element | undefined): void {
  const many = model.property(owner, key)?.isMany === true;
  if (!target?.id) delete owner[key];
  else owner[key] = many ? [target.id] : target.id;
}

/** Add `target` to the references `owner` holds under `key`, once. */
export function addRef(owner: Element, key: string, target: Element): void {
  const ids = idsIn(owner[key]);
  if (target.id && !ids.includes(target.id)) owner[key] = [...ids, target.id];
}

/** Take `target` out of the references `owner` holds under `key`; whether it was there. An emptied list goes. */
export function dropRef(owner: Element, key: string, target: Element): boolean {
  const ids = idsIn(owner[key]);
  if (!target.id || !ids.includes(target.id)) return false;
  const rest = ids.filter((id) => id !== target.id);
  if (rest.length > 0) owner[key] = rest;
  else delete owner[key];
  return true;
}

/** `props` is copied shallowly: a list in it, such as `eventDefinitions`, is shared with the caller. */
export function mint(type: string, props: Record<string, unknown> = {}): Element {
  return { type, ...(props as Record<string, Value>) };
}
