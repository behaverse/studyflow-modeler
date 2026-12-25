import { useEffect, useRef, useState } from 'react';
import { readString, type FlowNode } from '@runner/flow';
import type { NodeProps } from '@runner/nodes/types';
import { defineNode } from '@runner/nodes/registry';
import { timelineOf, trialOf, type JsPsychTrial } from '@plugins/jspsych/browser/trial';

declare module '@runner/jobs' {
  interface JobsByType {
    jspsych: JsPsychJob;
  }
}

type JsPsychJob = { type: 'jspsych'; node: FlowNode; trial: JsPsychTrial };

type JsPsychModule = {
  initJsPsych(options: { display_element: HTMLElement; on_finish: () => void; on_data_update: (row: unknown) => void }): {
    run(timeline: unknown[]): Promise<void>;
    timelineVariable(name: string): unknown;
    data: { get(): { values(): Record<string, unknown>[] } };
  };
};

const loaded = new Map<string, Promise<void>>();

/** A script or stylesheet, added to the page once. */
function load(url: string): Promise<void> {
  if (!loaded.has(url)) {
    loaded.set(url, new Promise<void>((resolve, reject) => {
      const tag = url.endsWith('.css') ? Object.assign(document.createElement('link'), { rel: 'stylesheet', href: url }) : Object.assign(document.createElement('script'), { src: url });
      tag.onload = () => resolve();
      tag.onerror = () => { loaded.delete(url); reject(new Error(`could not load ${url}`)); };
      document.head.append(tag);
    }));
  }
  return loaded.get(url)!;
}

function JsPsych({ job, session, log, complete, abort }: NodeProps<JsPsychJob>) {
  const stage = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Loading jsPsych...');

  useEffect(() => {
    let cancelled = false;
    const { trial } = job;
    (async () => {
      try {
        await Promise.all([load(trial.core.css), load(trial.core.script)]);
        await load(trial.script);
        if (cancelled || !stage.current) return;
        const globals = window as unknown as Record<string, unknown>;
        const { initJsPsych } = globals.jsPsychModule as JsPsychModule;
        const plugin = globals[trial.global];
        if (!plugin) throw new Error(`the ${trial.plugin} plugin set no ${trial.global}`);
        setStatus('');
        const jsPsych = initJsPsych({
          display_element: stage.current,
          on_finish: () => undefined,
          // Kept as each trial ends, as a step cut off gives no result; jsPsych plays on once its screen is dropped.
          on_data_update: (row) => { if (!cancelled) session.record(job.node.id, row); },
        });
        log('task', `jsPsych ${trial.version}: ${trial.plugin}`);
        await jsPsych.run([timelineOf(plugin, job.node.parameters, (name) => jsPsych.timelineVariable(name))]);
        if (cancelled) return;
        session.answer(jsPsych.data.get().values());
        complete();
      } catch (error) {
        if (!cancelled) abort(`jsPsych: ${(error as Error).message}`);
      }
    })();
    return () => { cancelled = true; };
  }, [job, session, log, complete, abort]);

  // jsPsych draws in the page's own ink, so its trials get the page it is written for, not the stage's black.
  return (
    <div className="relative flex-1 h-full w-full bg-runner-sheet text-runner-stimulus-ink">
      {status && <p className="absolute inset-0 flex items-center justify-center text-ink-faint text-sm">{status}</p>}
      <div ref={stage} className="h-full w-full" />
    </div>
  );
}

export const nodes = [defineNode({
  type: 'jspsych',
  heavy: true,
  match: { scheme: 'jspsych' },
  toJob: (node) => {
    const trial = trialOf(readString(node, 'implementation'));
    return 'error' in trial ? null : { type: 'jspsych', node, trial };
  },
  Component: JsPsych,
  // The trials' data, one row a trial.
  answers: true,
  validateNode: (node) => {
    const trial = trialOf(readString(node, 'implementation'));
    return 'error' in trial ? [{ nodeId: node.id, message: trial.error }] : [];
  },
})];
