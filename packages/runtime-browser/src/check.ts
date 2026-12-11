/**
 * The check page (`check.html`): the modeler holds it in a hidden frame and asks, before Run, whether a run of the
 * study as it stands would reach its first screen (core's `runCheck`). It reads the study as `play` does, with the
 * screens the runner has, and answers the page that frames it, on its own origin; it shows nothing.
 */
import { MACHINE } from '@core/engine';
import type { Issue } from '@core/checks';
import { isRunCheckRequest, type RunCheckAnswer, type RunCheckReady } from '@core/runCheck';
import { loadNodes } from '@runner/nodes';
import { check, type Examined } from '@runner/play';

const asker = window.parent;
const { origin } = window.location;
// The screens, the built-in ones and the plugins', loaded once for the page.
const loading = loadNodes();

/** What the runner found, in the checks' own shape: a step it is about is an element, and what says no severity stops the run. */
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
