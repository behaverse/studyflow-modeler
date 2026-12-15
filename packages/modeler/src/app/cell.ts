/** A page-wide value and its followers; the open study's state is the editor's (`app/editor/port.ts`), never a cell's. */
import { useSyncExternalStore } from 'react';

export type Cell<T> = {
  get(): T;
  /** Setting the value it already has tells no one. */
  set(next: T): void;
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

export function useCell<T>(store: Cell<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
