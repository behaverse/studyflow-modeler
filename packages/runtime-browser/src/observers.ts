import type { LogFn } from '@runner/nodes/types';
import type { Session } from '@runner/session';

/** Watches each run the page plays (a server that records it, say). */
export type RunObserver = {
  /** Nothing for a run it does not record, which it then hears no more of; a `runId` names the run. */
  start(run: { studyId?: string; agentId: string; log: LogFn }): Promise<{ runId?: string } | void>;
  /** Whether all it records of the run was sent; if not, the page asks the participant to download the answers. */
  finish(run: { session: Session; status: 'completed' | 'canceled'; log: LogFn }): Promise<boolean>;
  /** After the run, however it ended: let go of what `start` took. */
  close?(): Promise<void>;
  /** A switch the runner shows beside its log. */
  toggle?: { label: string; get(): boolean; set(on: boolean): void };
};
