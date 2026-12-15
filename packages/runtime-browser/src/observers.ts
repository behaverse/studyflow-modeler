import type { LogFn } from '@runner/nodes/types';
import type { Session } from '@runner/session';

/** Watches each run the page plays (a server that records it, say); the `runId` that `start` returns names the run. */
export type RunObserver = {
  start(run: { studyId?: string; agentId: string; log: LogFn }): Promise<{ runId?: string } | void>;
  finish(run: { session: Session; status: 'completed' | 'canceled'; log: LogFn }): Promise<void>;
  /** After the run, however it ended: let go of what `start` took. */
  close?(): Promise<void>;
  /** A switch the runner shows beside its log. */
  toggle?: { label: string; get(): boolean; set(on: boolean): void };
};
