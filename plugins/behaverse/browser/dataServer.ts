import { getApiKey, shouldRecordEvents } from '@plugins/behaverse/account';
import type { Session } from '@runner/session';
import type { LogFn } from '@runner/nodes/types';

export const DATA_SERVER_URL = 'https://data.behaverse.org/v1';

export type DataServerConfig = {
  baseUrl?: string;
  studyName?: string;
  apiKey?: string;
};

export type SessionHandle = {
  /** The run's own id, a UUID, which every record carries (BDM `session_uuid`). */
  runId: string;
  /** The data server's id for the run, which only its own address takes; none when nothing is stored. */
  serverId?: string;
};

type StartPayload = {
  agentId: string;
  groupName?: string;
};

type UpdatePayload = {
  status?: 'started' | 'completed' | 'canceled';
  completionCode?: string;
  variables?: Record<string, unknown>;
};

export function loadDataServerConfig(studyName?: string): DataServerConfig {
  return { baseUrl: DATA_SERVER_URL, apiKey: getApiKey(), studyName };
}

/** Whether to reach the server: read each time, so switching recording off stops what a run in progress uploads. */
function canConnect(config: DataServerConfig): config is Required<Pick<DataServerConfig, 'baseUrl' | 'studyName'>> & DataServerConfig {
  return !!config.baseUrl && !!config.studyName && shouldRecordEvents();
}

function buildHeaders(config: DataServerConfig, contentType?: string): HeadersInit {
  const headers: Record<string, string> = {};
  if (contentType) headers['Content-Type'] = contentType;
  if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`;
  return headers;
}

export async function createSession(
  config: DataServerConfig,
  payload: StartPayload,
): Promise<SessionHandle> {
  const runId = crypto.randomUUID();
  if (!canConnect(config)) return { runId };
  try {
    const response = await fetch(
      `${config.baseUrl}/studies/${encodeURIComponent(config.studyName!)}/sessions`,
      {
        method: 'POST',
        headers: buildHeaders(config, 'application/json'),
        body: JSON.stringify({
          agent_id: payload.agentId,
          group_name: payload.groupName,
        }),
      },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    const serverId = body?._id ?? body?.id;
    if (typeof serverId !== 'string' || !serverId) throw new Error('Server response missing session id.');
    return { runId, serverId };
  } catch {
    return { runId };
  }
}

export async function updateSession(
  config: DataServerConfig,
  handle: SessionHandle,
  payload: UpdatePayload,
): Promise<boolean> {
  if (!handle.serverId || !canConnect(config)) return false;
  try {
    const response = await fetch(
      `${config.baseUrl}/studies/${encodeURIComponent(config.studyName!)}/sessions/${encodeURIComponent(handle.serverId)}`,
      {
        method: 'PATCH',
        headers: buildHeaders(config, 'application/json'),
        body: JSON.stringify({
          status: payload.status,
          completion_code: payload.completionCode,
          variables: payload.variables,
        }),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

/** Closes out a run: PATCHes the session's status, its variables, and the code the end node handed out. Returns whether
 * the server took it. */
export async function finishSession(
  config: DataServerConfig,
  handle: SessionHandle | null,
  session: Session,
  status: 'completed' | 'canceled',
  log: LogFn,
): Promise<boolean> {
  if (!handle?.serverId) return false;
  const variables = session.getVariables();
  const completionCode = typeof variables['end.completionCode'] === 'string'
    ? (variables['end.completionCode'] as string)
    : undefined;
  // Recording switched off during the run: the end is left unsent on purpose, which is no failure.
  if (!canConnect(config)) {
    log('skip', `Saving is off, so session ${handle.serverId} stays marked started on the data server.`);
    return false;
  }
  // The run's UUID goes with its variables, so the server's session and the events that carry it can be joined.
  const ok = await updateSession(config, handle, { status, variables: { ...variables, session_uuid: handle.runId }, completionCode });
  log(ok ? 'info' : 'skip',
    ok
      ? `Session ${handle.serverId} is marked ${status} on the data server.`
      : `Could not save the final state of session ${handle.serverId}: the data server still has it as started.`);
  return ok;
}

export async function recordEvents(
  config: DataServerConfig,
  events: unknown[],
  agentId?: string,
): Promise<boolean> {
  if (!Array.isArray(events) || events.length === 0) return false;
  if (!canConnect(config)) return false;
  try {
    const base = `${config.baseUrl}/studies/${encodeURIComponent(config.studyName!)}/events`;
    const url = agentId ? `${base}?agent_id=${encodeURIComponent(agentId)}` : base;
    const response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(config, 'application/json'),
      body: JSON.stringify(events),
    });
    return response.ok;
  } catch {
    return false;
  }
}
