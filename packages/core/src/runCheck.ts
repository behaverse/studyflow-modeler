/**
 * Before Run, the modeler asks the runtime's check page, in a hidden frame, whether a run would start, so Run opens no
 * tab the runner turns away.
 */
import type { Issue } from '@core/checks';

/** Relative to the page that asks. */
export const RUN_CHECK_PAGE = './run/check.html';

/** The link parameter for the participant's number, from 1: Run asks for it where each participant's group goes by it. */
export const PARTICIPANT = 'participant';

/** The page is listening. */
export type RunCheckReady = { studyflow: 'run-check-ready' };

/** `parameters` open the study as a link's would; `id` comes back with the answer. */
export type RunCheckRequest = { studyflow: 'run-check'; id: number; xml: string; parameters?: Record<string, string> };

/**
 * `unbound` names only the opening link gives, which Run asks for: the study is not checked while one it declares is
 * missing. An unreadable study answers one error.
 */
export type RunCheckAnswer = { studyflow: 'run-checked'; id: number; unbound: string[]; issues: Issue[] };

const says = (data: unknown, what: string): boolean =>
  typeof data === 'object' && data !== null && (data as { studyflow?: unknown }).studyflow === what;

export const isRunCheckReady = (data: unknown): data is RunCheckReady => says(data, 'run-check-ready');
export const isRunCheckRequest = (data: unknown): data is RunCheckRequest => says(data, 'run-check');
export const isRunCheckAnswer = (data: unknown): data is RunCheckAnswer => says(data, 'run-checked');
