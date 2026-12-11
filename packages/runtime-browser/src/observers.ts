import type { LogFn } from '@runner/nodes/types';
import type { Session } from '@runner/session';

/**
 * A plugin that watches each run the page plays (a server that records it, say): its browser module exports it in
 * `observers`, beside its `nodes`. `start` may name the run: the id its record and its stamp then carry.
 */
export type RunObserver = {
  start(run: { studyId?: string; agentId: string; log: LogFn }): Promise<{ runId?: string } | void>;
  finish(run: { session: Session; status: 'completed' | 'canceled'; log: LogFn }): Promise<void>;
  /** After the run, however it ended: let go of what `start` took. */
  close?(): Promise<void>;
  /** A switch the runner shows beside its log. */
  toggle?: { label: string; get(): boolean; set(on: boolean): void };
};
