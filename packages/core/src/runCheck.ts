/**
 * What the modeler asks the browser runtime before Run: would a run of this study, opened as Run opens it, reach its
 * first screen? The runtime's check page reads the study as a run does and answers what a run would decide, so Run
 * opens no tab on a study the runner then turns away. The page sits in a hidden frame of the modeler's, on its own
 * origin, and the two speak these messages (`postMessage`); neither app imports the other.
 */
import type { Issue } from '@core/checks';

/** The check page, from the page that asks: beside the runner, at `<site>/run/check.html`. */
export const RUN_CHECK_PAGE = './run/check.html';

/** The page is listening. */
export type RunCheckReady = { studyflow: 'run-check-ready' };

/** A study to check, as BPMN XML, opened with `parameters` as a link's would be, none when left out; its `id` comes
 *  back with the answer. */
export type RunCheckRequest = { studyflow: 'run-check'; id: number; xml: string; parameters?: Record<string, string> };

/**
 * What the runner says of the study. `unbound` are the names it declares and nothing binds: the link that opens it
 * gives them, so Run asks for them, and the checks are not read while one is missing. `issues` are what the checks
 * found: an `error` stops the run, a `warning` does not. A study the runner cannot read at all answers one error,
 * saying why.
 */
export type RunCheckAnswer = { studyflow: 'run-checked'; id: number; unbound: string[]; issues: Issue[] };

const says = (data: unknown, what: string): boolean =>
  typeof data === 'object' && data !== null && (data as { studyflow?: unknown }).studyflow === what;

export const isRunCheckReady = (data: unknown): data is RunCheckReady => says(data, 'run-check-ready');
export const isRunCheckRequest = (data: unknown): data is RunCheckRequest => says(data, 'run-check');
export const isRunCheckAnswer = (data: unknown): data is RunCheckAnswer => says(data, 'run-checked');
