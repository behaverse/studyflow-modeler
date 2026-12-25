import type { RunObserver } from '@runner/observers';
import { publishedNameOf, setRecordEvents, shouldRecordEvents } from '@plugins/behaverse/account';
import { createSession, finishSession, loadDataServerConfig, type DataServerConfig, type SessionHandle } from '@plugins/behaverse/browser/dataServer';
import { createEventRecorder, type EventRecorder } from '@plugins/behaverse/browser/events';
import { BEHAVERSE_TASK_TYPE } from '@plugins/behaverse/browser/types';

/** Records while the switch is on; offline, the run goes on and nothing is stored. */
let config: DataServerConfig = loadDataServerConfig();
let handle: SessionHandle | null = null;
let recorder: EventRecorder | null = null;
/** Whether the server took every batch of the run's events so far. */
let taken = true;

export const recording: RunObserver = {
  async start({ studyflow, agentId, log }) {
    // Never its id: every new study is `Study_1`, and the server finds a run's study by name alone, whoever published it.
    const studyName = publishedNameOf(studyflow.model);
    config = loadDataServerConfig(studyName);
    handle = await createSession(config, { agentId });
    log(
      handle.serverId ? 'info' : 'skip',
      handle.serverId
        ? `Connected to the Behaverse Data Server (session ${handle.serverId}); responses will be uploaded.`
        : studyName
          ? 'Not connected to the Behaverse server. Nothing is sent there.'
          : 'This study has no published name. Nothing is sent to the Behaverse server.',
    );
    if (!handle.serverId) return;
    taken = true;
    recorder = createEventRecorder({
      config,
      getAgentId: () => agentId,
      onFlush: (count, ok) => {
        taken &&= ok;
        log(
          ok ? 'info' : 'skip',
          ok ? `Uploaded ${count} event(s) to the data server.` : `Could not upload ${count} event(s) to the data server; they were dropped.`,
        );
      },
    });
    return { runId: handle.runId };
  },
  async finish({ session, status, log }) {
    // The last events go first: `taken` counts them too.
    await recorder?.flush();
    if (!await finishSession(config, handle, session, status, log) || !taken) return false;
    // A Behaverse task's answers went as its events.
    const lacking = session.getLeftOut().filter((id) => session.studyflow.flowNodes.get(id)?.extensionType !== BEHAVERSE_TASK_TYPE);
    if (lacking.length > 0) log('skip', `The data server lacks responses of ${lacking.join(', ')}: it gets only the last value of each of the study's variables.`);
    return lacking.length === 0;
  },
  async close() {
    await recorder?.flush();
    recorder?.stop();
    recorder = null;
  },
  toggle: { label: 'Save to Behaverse server', get: shouldRecordEvents, set: setRecordEvents },
};
