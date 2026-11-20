import type { Host } from '@core/engine/host';

/** One step's record: what ran, when, how it ended, and whatever the walk or its runner noted about it. */
export type Entry = Record<string, unknown> & {
  node: string;
  name: string;
  type: string;
  startedAt: string;
  status: string;
  durationMs?: number;
};

/** The steps of one run, in the order they began, timed by the host's clock and stopwatch. */
export class Steps {
  status: 'ok' | 'error' = 'ok';
  entries: Entry[] = [];
  private readonly host: Pick<Host, 'clock' | 'stopwatch'>;
  /** The stopwatch's reading as each step still running began. */
  private readonly began = new Map<Entry, number>();

  constructor(host: Pick<Host, 'clock' | 'stopwatch'>) {
    this.host = host;
  }

  begin(node: string, name: string, type: string): Entry {
    const entry: Entry = { node, name, type, startedAt: new Date(this.host.clock()).toISOString(), status: 'ok' };
    this.began.set(entry, this.host.stopwatch());
    this.entries.push(entry);
    return entry;
  }

  /** Closes the entry; a duration its runner reported replaces the walk's own, which includes the hand-off. */
  end(entry: Entry): void {
    const started = this.began.get(entry);
    if (started !== undefined) entry.durationMs = Math.round((this.host.stopwatch() - started) * 10) / 10;
    this.began.delete(entry);
    const reported = entry._runnerMs;
    delete entry._runnerMs;
    if (typeof reported === 'number') entry.durationMs = reported;
  }

  fail(entry: Entry, error: unknown): void {
    entry.status = 'error';
    const failure = error instanceof Error ? error : new Error(String(error));
    entry.error = {
      type: failure.name,
      message: failure.message.slice(0, 400),
      traceback: (failure.stack ?? '').split('\n').slice(0, 6),
    };
    this.status = 'error';
    delete entry._runnerMs;
    if (this.began.has(entry)) this.end(entry);
  }
}
