import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { Level, RunEvent } from '@core/engine';

/** ISO 8601 with milliseconds and the local offset, fine enough that the timeline's order is the log's. */
export function timelineTimestamp(moment: Date): string {
  const offset = -moment.getTimezoneOffset();
  const local = new Date(moment.getTime() + offset * 60_000).toISOString().slice(0, -1);
  const sign = offset < 0 ? '-' : '+';
  const pad = (value: number): string => String(Math.floor(Math.abs(value))).padStart(2, '0');
  return `${local}${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
}

export type LogDetail = { level?: Level };

const RANK: Record<Level, number> = { debug: 0, info: 1, warning: 2, error: 3 };

/** `events.jsonl` is appended, never rewritten, run after run; the study's counts and records are read off it.
 * `studyflow.log` is for a person, this run only. */
export class RunLog {
  private file = '';
  private events = '';
  private readonly quiet: boolean;
  private readonly debug: boolean;
  private readonly clock: () => number;

  constructor(quiet: boolean, debug: boolean, clock: () => number) {
    this.quiet = quiet;
    this.debug = debug;
    this.clock = clock;
  }

  /** Starts `studyflow.log` over in `directory`; a run that branches calls it again, since the checkout replaced the file. */
  start(directory: string): void {
    mkdirSync(directory, { recursive: true });
    this.file = path.join(directory, 'studyflow.log');
    this.events = path.join(directory, 'events.jsonl');
    writeFileSync(this.file, '');
    appendFileSync(this.events, '');
  }

  /** `trace`, a failure's stack, goes to the log file alone. */
  event = (event: string, message: string, { level = 'info' }: LogDetail = {}, trace?: string): void => {
    if (level === 'debug' && !this.debug) return;
    const now = new Date(this.clock());
    // 29 = 'conditionExpression.evaluated'.length, so every message starts in the same column.
    appendFileSync(this.file, `${now.toISOString().slice(11, 23)} ${level.toUpperCase().padEnd(5)} ${event.padEnd(29)} ${message}\n${trace ? `${trace}\n` : ''}`);
    if (!this.quiet && RANK[level] >= RANK.info) console.log(message);
  };

  record(event: RunEvent): void {
    appendFileSync(this.events, `${JSON.stringify(event)}\n`);
  }

  /** The events recorded so far, by the runs before this one too; a line a crash cut short is none. */
  recorded(): RunEvent[] {
    return readFileSync(this.events, 'utf8').split('\n').flatMap((line) => {
      try {
        return [JSON.parse(line) as RunEvent];
      } catch {
        return [];
      }
    });
  }
}
