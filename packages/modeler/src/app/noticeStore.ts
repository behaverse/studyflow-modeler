/** House rule: dialog-scoped failures render inline in their dialog; everything else goes through `notify()`, never `alert()`. */

import { cell, useCell } from '@modeler/app/cell';

export type NoticeKind = 'error' | 'warning' | 'info';

export type Notice = {
  id: number;
  kind: NoticeKind;
  text: string;
};

const AUTO_DISMISS_MS = 8000;

/** The notices showing, oldest first, and how many were ever made: the next one's id, which no other notice has. */
const state = cell<{ made: number; showing: readonly Notice[] }>({ made: 0, showing: [] });

/** An error, or a notice passed `keep`, stays until the user dismisses it; any other clears itself after a few seconds. */
export function notify(kind: NoticeKind, text: string, { keep = false } = {}): void {
  const { made, showing } = state.get();
  const notice: Notice = { id: made + 1, kind, text };
  state.set({ made: notice.id, showing: [...showing, notice] });
  if (kind !== 'error' && !keep) setTimeout(() => dismissNotice(notice.id), AUTO_DISMISS_MS);
}

export function dismissNotice(id: number): void {
  const { made, showing } = state.get();
  if (!showing.some((notice) => notice.id === id)) return;
  state.set({ made, showing: showing.filter((notice) => notice.id !== id) });
}

/** The notices showing, read again as one comes or goes. */
export function useNotices(): readonly Notice[] {
  return useCell(state).showing;
}
