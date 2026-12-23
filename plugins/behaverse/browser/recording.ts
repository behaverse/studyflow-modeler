import type { RunObserver } from '@runner/observers';
import { setRecordEvents, shouldRecordEvents } from '@plugins/behaverse/account';
import { createSession, finishSession, loadDataServerConfig, type DataServerConfig, type SessionHandle } from '@plugins/behaverse/browser/dataServer';
import { createEventRecorder, type EventRecorder } from '@plugins/behaverse/browser/events';

/** Records while the switch is on; offline, the run goes on and nothing is stored. */
let config: DataServerConfig = loadDataServerConfig();
let handle: SessionHandle | null = null;
let recorder: EventRecorder | null = null;

export const recording: RunObserver = {
  async start({ studyId, agentId, log }) {
    config = loadDataServerConfig(studyId);
    handle = await createSession(config, { agentId });
    log(
      handle.serverId ? 'info' : 'skip',
      handle.serverId
        ? `Connected to the Behaverse Data Server (session ${handle.serverId}); responses will be uploaded.`
        : 'Not connected to the Behaverse server. Nothing is sent there.',
    );
    if (handle.serverId) {
      recorder = createEventRecorder({
        config,
        getAgentId: () => agentId,
        onFlush: (count, ok) => log(
          ok ? 'info' : 'skip',
          ok ? `Uploaded ${count} event(s) to the data server.` : `Could not upload ${count} event(s) to the data server; they were dropped.`,
        ),
      });
    }
    return { runId: handle.runId };
  },
  finish: ({ session, status, log }) => finishSession(config, handle, session, status, log),
  async close() {
    await recorder?.flush();
    recorder?.stop();
    recorder = null;
  },
  toggle: { label: 'Save to Behaverse server', get: shouldRecordEvents, set: setRecordEvents },
};
