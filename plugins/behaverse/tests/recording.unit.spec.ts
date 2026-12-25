import { expect, test } from '@playwright/test';

import type { Session } from '@runner/session';
import type { Studyflow } from '@runner/studyflow';
import { setApiKey, setRecordEvents } from '@plugins/behaverse/account';
import { createSession, DATA_SERVER_URL, finishSession, loadDataServerConfig } from '@plugins/behaverse/browser/dataServer';
import { createEventRecorder, EVENT } from '@plugins/behaverse/browser/events';
import { recording as observer } from '@plugins/behaverse/browser/recording';
import { inPage, posted } from '@plugins/behaverse/tests/page';
import { studyModel } from '@tests/schemas';

const KEY = 'test-key-not-real';
const STUDY = `${DATA_SERVER_URL}/studies/pilot%20study`;
const auth = `Bearer ${KEY}`;
/** More than a batch: the 64th event sends the batch, and the end of the run the rest. */
const EVENTS = Array.from({ length: 65 }, (_, trial) => ({ trial }));
const VARIABLES = { 'end.completionCode': 'C0DE', score: 3 };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A new study's file, with `line` on its root. */
const studyWith = (line = ''): Studyflow => ({
  model: studyModel(`id: pilot
schemas:
  studyflow: https://w3id.org/studyflow/core
Study_1:
  type: Process
  elements:
    Start: { type: StartEvent }
${line}`),
}) as unknown as Studyflow;
const PUBLISHED = studyWith('  publishedName: pilot study\n');

test('a recorded run is a session for its agent, the task\'s events in batches, and its end with its variables and code; recording off, the server is sent nothing', async () => {
  const CASES: {
    label: string;
    recording: 'on' | 'off' | 'switched off once the run has started';
    sent: { method: string; url: string; authorization: string; body: unknown }[];
    flushed: [count: number, ok: boolean][];
    logged: string[];
  }[] = [
    {
      label: 'recorded',
      recording: 'on',
      sent: [
        { method: 'POST', url: `${STUDY}/sessions`, authorization: auth, body: { agent_id: 'agent-1' } },
        { method: 'POST', url: `${STUDY}/events?agent_id=agent-1`, authorization: auth, body: EVENTS.slice(0, 64) },
        { method: 'POST', url: `${STUDY}/events?agent_id=agent-1`, authorization: auth, body: EVENTS.slice(64) },
        { method: 'PATCH', url: `${STUDY}/sessions/s1`, authorization: auth, body: { status: 'completed', completion_code: 'C0DE', variables: { ...VARIABLES, session_uuid: expect.stringMatching(UUID) } } },
      ],
      flushed: [[64, true], [1, true]],
      logged: ['info: Session s1 is marked completed on the data server.'],
    },
    // No session on the server, so no recorder either, and nothing to say at the end.
    { label: 'not recorded', recording: 'off', sent: [], flushed: [], logged: [] },
    {
      label: 'switched off once the run has started, it stops at once: the events are dropped, and the end is not sent',
      recording: 'switched off once the run has started',
      sent: [{ method: 'POST', url: `${STUDY}/sessions`, authorization: auth, body: { agent_id: 'agent-1' } }],
      flushed: [[64, false], [1, false]],
      logged: ['skip: Saving is off, so session s1 stays marked started on the data server.'],
    },
  ];

  const fetchBefore = globalThis.fetch;
  try {
    await inPage(async (page) => {
      setApiKey(KEY);
      for (const { label, recording, sent, flushed, logged } of CASES) {
        const requests: typeof sent = [];
        globalThis.fetch = (async (url: string, init: RequestInit) => {
          const { Authorization: authorization } = init.headers as Record<string, string>;
          requests.push({ method: init.method!, url, authorization, body: JSON.parse(String(init.body)) });
          return url.endsWith('/sessions') ? new Response(JSON.stringify({ _id: 's1' })) : new Response(null, { status: 204 });
        }) as typeof fetch;
        const flushes: [number, boolean][] = [];
        const log: string[] = [];

        setRecordEvents(recording !== 'off');
        const config = loadDataServerConfig('pilot study');
        const handle = await createSession(config, { agentId: 'agent-1' });
        expect(handle.serverId, label).toBe(recording === 'off' ? undefined : 's1');
        if (recording === 'switched off once the run has started') setRecordEvents(false);
        if (handle.serverId) {
          const recorder = createEventRecorder({ config, getAgentId: () => 'agent-1', onFlush: (count, ok) => flushes.push([count, ok]) });
          for (const detail of EVENTS) await posted(page, { type: EVENT, detail });
          await posted(page, { type: 'studyflow:TaskCompleted', detail: {} });
          await recorder.flush();
          recorder.stop();
          // Stopped, it takes no more.
          await posted(page, { type: EVENT, detail: { trial: 65 } });
          await recorder.flush();
        }
        await finishSession(config, handle, { getVariables: () => VARIABLES } as unknown as Session, 'completed', (kind, message) => log.push(`${kind}: ${message}`));

        expect(requests, label).toEqual(sent);
        expect(flushes, label).toEqual(flushed);
        expect(log, label).toEqual(logged);
      }
    });
  } finally {
    globalThis.fetch = fetchBefore;
  }
});

test('a recorded run\'s end says whether the server has all of it, and a run that is not recorded is none of the observer\'s', async () => {
  const CASES: [label: string, refused: (url: string) => boolean, leftOut: string[], whole: boolean][] = [
    ['a batch of events is refused', (url) => url.includes('/events'), [], false],
    ['the end is refused', (url) => url.endsWith('/sessions/s1'), [], false],
    ['all of it is taken', () => false, [], true],
    ['an answer is not among the variables sent', () => false, ['Practice', 'Diary'], false],
    ['only a Behaverse task\'s is not, and its events were taken', () => false, ['Practice'], true],
  ];
  const run = { studyflow: PUBLISHED, agentId: 'agent-1', log: () => undefined };
  const flowNodes = new Map([['Practice', { extensionType: 'behaverse:Task' }], ['Diary', { extensionType: 'cognitive:Questionnaire' }]]);

  const fetchBefore = globalThis.fetch;
  try {
    await inPage(async (page) => {
      setRecordEvents(true);
      for (const [label, refused, leftOut, whole] of CASES) {
        const session = { getVariables: () => VARIABLES, getLeftOut: () => leftOut, studyflow: { flowNodes } } as unknown as Session;
        globalThis.fetch = (async (url: string) => new Response(JSON.stringify({ _id: 's1' }), { status: refused(url) ? 500 : 200 })) as typeof fetch;
        await observer.start(run);
        await posted(page, { type: EVENT, detail: { trial: 0 } });
        expect(await observer.finish({ ...run, session, status: 'completed' }), label).toBe(whole);
        await observer.close?.();
      }
      setRecordEvents(false);
      expect(await observer.start(run)).toBeUndefined();
    });
  } finally {
    globalThis.fetch = fetchBefore;
  }
});

test('a recorded run is named by a UUID, which its records carry as their session, and not by the data server\'s id for it', async () => {
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ _id: '6941c0ffee6941c0ffee6941' }))) as typeof fetch;
  try {
    await inPage(async () => {
      setRecordEvents(true);
      const log: string[] = [];
      const started = await observer.start({ studyflow: PUBLISHED, agentId: 'agent-1', log: (_kind, message) => log.push(message) });
      await observer.close?.();
      expect(log).toEqual([expect.stringContaining('session 6941c0ffee6941c0ffee6941')]);
      expect(started).toEqual({ runId: expect.stringMatching(UUID) });
    });
  } finally {
    globalThis.fetch = fetchBefore;
  }
});

test('a run starts its session under the name its study was published with, and a run of a study with none, whatever its id, is sent nowhere', async () => {
  const CASES: [label: string, studyflow: Studyflow, sent: string[], logged: string][] = [
    ['published', PUBLISHED, [`${STUDY}/sessions`], 'Connected to the Behaverse Data Server'],
    ['not published', studyWith(), [], 'This study has no published name.'],
  ];
  const fetchBefore = globalThis.fetch;
  try {
    await inPage(async () => {
      setRecordEvents(true);
      for (const [label, studyflow, sent, logged] of CASES) {
        const urls: string[] = [];
        globalThis.fetch = (async (url: string) => {
          urls.push(url);
          return new Response(JSON.stringify({ _id: 's1' }));
        }) as typeof fetch;
        const log: string[] = [];
        await observer.start({ studyflow, agentId: 'agent-1', log: (_kind, message) => log.push(message) });
        await observer.close?.();
        expect(urls, label).toEqual(sent);
        expect(log, label).toEqual([expect.stringContaining(logged)]);
      }
    });
  } finally {
    globalThis.fetch = fetchBefore;
  }
});
