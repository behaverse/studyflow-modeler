/**
 * A value the whole page shares, and those who follow it: what a page-wide store keeps its state in (the notices, the
 * view under the canvas, the settings as read). `set` is the one way to change it, and tells every follower; a
 * component follows it with `useCell`.
 *
 * What belongs to the open study is not kept this way: that is a field of the editor (`app/editor/port.ts`).
 */
import { useSyncExternalStore } from 'react';

export type Cell<T> = {
  get(): T;
  /** Changes the value and tells the followers. Setting the value it already has tells no one. */
  set(next: T): void;
  /** Hear each change; answers what stops the hearing. */
  subscribe(listener: () => void): () => void;
};

export function cell<T>(initial: T): Cell<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The value of `store`, read again as it changes. */
export function useCell<T>(store: Cell<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
