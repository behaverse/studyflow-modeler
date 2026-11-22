import { readString, type FlowNode } from '@runner/flow';
import type { NodeProps } from '@runner/nodes/types';
import { WaitPanel, type Waiting } from '@runner/nodes/WaitPanel';
import { nodeStyles } from '@runner/nodes/styles';
import { defineNode } from '@runner/nodes/registry';
import { BPMN } from '@core/constants';
import { t } from '@runner/i18n';

declare module '@runner/jobs' {
  interface JobsByType {
    timer: TimerJob;
  }
}

/** A timer event, shown while the walk waits for its time. */
type TimerJob = Waiting & {
  type: 'timer';
  node: FlowNode;
};

function Timer({ job }: NodeProps<TimerJob>) {
  return (
    <WaitPanel title={readString(job.node, 'name') || t('Please wait')} until={job.until}>
      <p className={nodeStyles.subtitle}>{t('The study goes on by itself when the time is up.')}</p>
    </WaitPanel>
  );
}

export const nodes = [defineNode({
  type: 'timer',
  match: { bpmnType: BPMN.IntermediateCatchEvent },
  toJob: (node) => ({ type: 'timer', node }),
  Component: Timer,
})];
