/** The modeler frames this page, hidden, and asks before Run whether a run would reach its first screen (core's
 * `runCheck`). */
import { MACHINE } from '@core/engine';
import type { Issue } from '@core/checks';
import { isRunCheckRequest, type RunCheckAnswer, type RunCheckReady } from '@core/runCheck';
import { loadNodes } from '@runner/nodes';
import { check, type Examined } from '@runner/play';

const asker = window.parent;
const { origin } = window.location;
const loading = loadNodes();

/** In the checks' own shape: no severity is an error. */
const answered = ({ unbound, issues }: Examined): Pick<RunCheckAnswer, 'unbound' | 'issues'> => ({
  unbound,
  issues: issues.map(({ nodeId, severity, message }): Issue => ({ severity: severity ?? 'error', elementId: nodeId, message })),
});

/** A study the runner cannot read: the run would stop on its message. */
const unread = (err: unknown): Pick<RunCheckAnswer, 'unbound' | 'issues'> => ({
  unbound: [],
  issues: [{ severity: 'error', message: err instanceof Error ? err.message : String(err) }],
});

window.addEventListener('message', (event) => {
  if (event.origin !== origin || event.source !== asker || !isRunCheckRequest(event.data)) return;
  const { id, xml, parameters = {} } = event.data;
  // Run opens the study with the values its card was given, none where the study expects none.
  void check(xml, { parameters, loading, machine: MACHINE }).then(answered, unread).then((found) => {
    asker.postMessage({ studyflow: 'run-checked', id, ...found } satisfies RunCheckAnswer, origin);
  });
});

asker.postMessage({ studyflow: 'run-check-ready' } satisfies RunCheckReady, origin);
