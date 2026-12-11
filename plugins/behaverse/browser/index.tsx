import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { FlowNode } from '@runner/flow';
import type { LogFn, NodeProps } from '@runner/nodes/types';
import type { Studyflow } from '@runner/studyflow';
import {
  BEHAVERSE_RUNTIME_URL,
  BEHAVERSE_TASK_TYPE,
  buildBehaverseIframeSrc,
  type BehaverseTaskPayload,
  type Manifest,
} from '@plugins/behaverse/browser/types';
import { runOnUnity, waitForReady } from '@plugins/behaverse/browser/unityRuntime';
import { TrialTally } from '@plugins/behaverse/browser/blocks';
import { EVENT } from '@plugins/behaverse/browser/events';
import { getBehaverseTaskPayload, playsBand, readsOf, withRunIdentity } from '@plugins/behaverse/browser/parser';
import { fetchManifest, validateBehaverseNode } from '@plugins/behaverse/browser/validation';
import { defineNode } from '@runner/nodes/registry';
// A run is recorded on the Behaverse Data Server when its runner's switch says so.
import { recording } from '@plugins/behaverse/browser/recording';

/** The Unity stage: the task's iframe, under a cover until Unity says it is ready. */
const stage = {
  root: 'relative flex-1 bg-runner-stage h-full w-full',
  iframe: 'absolute inset-0 w-full h-full border-0',
  cover: 'absolute inset-0 flex items-center justify-center bg-runner-stage/85 text-on-stage text-sm transition-opacity duration-300',
  coverHidden: 'opacity-0 pointer-events-none',
  coverShown: 'opacity-100',
};

declare module '@runner/jobs' {
  interface JobsByType {
    behaverse: BehaverseJob;
  }
}

const STAGE_REVEAL_DELAY_MS = 1000;

type BehaverseJob = {
  type: 'behaverse';
  node: FlowNode;
  payload: BehaverseTaskPayload;
};

function behaverseToJob(node: FlowNode): BehaverseJob | null {
  const payload = getBehaverseTaskPayload(node);
  return payload ? { type: 'behaverse', node, payload } : null;
}

function Behaverse({ job, session, log, complete, abort }: NodeProps<BehaverseJob>) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [stageReady, setStageReady] = useState(false);
  const [statusLine, setStatusLine] = useState('Loading the task...');

  useEffect(() => {
    let cancelled = false;
    let reveal: ReturnType<typeof setTimeout> | undefined;
    // The build's records of its trials, tallied as they arrive, so the result carries what each block came to.
    const tally = new TrialTally();
    const onEvent = (event: MessageEvent): void => {
      const data = event.data as { type?: string; detail?: unknown } | undefined;
      if (data?.type === EVENT) tally.record(data.detail);
    };
    window.addEventListener('message', onEvent);
    const src = buildBehaverseIframeSrc();
    if (iframeRef.current) {
      // Fresh Unity instance per task: Application.Quit tears down the AssessmentRuntime.
      iframeRef.current.src = src;
    }

    (async () => {
      try {
        const unity = await waitForReady(() => iframeRef.current);
        if (cancelled) return;
        setStatusLine('Starting the task...');
        reveal = setTimeout(() => setStageReady(true), STAGE_REVEAL_DELAY_MS);

        log('task', `Running ${job.payload.scene} / ${job.payload.timeline}.`);
        const result = await runOnUnity(
          unity,
          withRunIdentity(job.payload, session),
          () => iframeRef.current?.contentWindow ?? null,
          // flushSync so per-trial LLM logs paint before the synchronous unity.SendMessage in unityRuntime.ts.
          (kind, message) => flushSync(() => log(kind, message)),
        );
        if (cancelled) return;
        log(
          result.IsCompleted ? 'ok' : 'error',
          `${result.IsCompleted ? 'Completed' : 'Stopped before the end:'} ${result.TaskId} / ${result.TimelineId}.`,
        );
        if (result.IsCompleted) {
          const blocks = tally.counts();
          session.answer({ ...result, trials: blocks.reduce((sum, block) => sum + block.answered, 0), blocks });
          complete();
        }
        else abort(`task-aborted:${result.TaskId}`);
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        log('error', `Behaverse task '${job.node.id}' failed: ${message}`);
        // The build stops with its task, as its window closes in a local run.
        clearTimeout(reveal);
        if (iframeRef.current) iframeRef.current.src = 'about:blank';
        setStageReady(false);
        setStatusLine('The task failed.');
        abort(message);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(reveal);
      window.removeEventListener('message', onEvent);
    };
    // Each is fixed for the node's mount: the runner keys a node by its job and hands it stable callbacks.
  }, [job, session, log, complete, abort]);

  return (
    <div className={stage.root}>
      <iframe
        ref={iframeRef}
        title="Behaverse Assessment"
        className={stage.iframe}
        allow="autoplay; fullscreen"
      />
      <div
        className={`${stage.cover} ${
          stageReady ? stage.coverHidden : stage.coverShown
        }`}
      >
        <span>{statusLine}</span>
      </div>
    </div>
  );
}

/** The Unity build's manifest, which the validator checks instruments and timelines against; without it, nothing is checked. */
async function prepare(studyflow: Studyflow, log: LogFn): Promise<Manifest | undefined> {
  const needed = [...studyflow.flowNodes.values()].some((node) => node.extensionType === BEHAVERSE_TASK_TYPE);
  if (!needed) {
    log('info', 'No Behaverse task in this study.');
    return undefined;
  }
  try {
    return await fetchManifest(BEHAVERSE_RUNTIME_URL);
  } catch (err) {
    log('skip', `Could not load the Behaverse Unity build (${err instanceof Error ? err.message : String(err)}). `);
    return undefined;
  }
}

/** The run, recorded on the Behaverse Data Server while "Record events" is on. */
export const observers = [recording];

export const nodes = [defineNode<BehaverseJob, Manifest>({
  type: 'behaverse',
  match: { extensionType: BEHAVERSE_TASK_TYPE },
  // Boots a Unity build; debug shows the task's name instead.
  heavy: true,
  toJob: behaverseToJob,
  Component: Behaverse,
  playsBand,
  reads: readsOf,
  // A completed task's result is what the build reports and what each block came to.
  answers: true,
  prepare,
  validateNode: (node, _studyflow, manifest) => manifest ? validateBehaverseNode(node, manifest) : [],
})];
