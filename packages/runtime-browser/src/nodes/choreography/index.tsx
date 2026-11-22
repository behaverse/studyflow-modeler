import type { FlowNode } from '@runner/flow';
import type { NodeProps } from '@runner/nodes/types';
import { NodePanel } from '@runner/nodes/NodePanel';
import { BPMN } from '@core/constants';
import { bandsOf } from '@core/model/choreography';
import { documentationOf } from '@core/model/index';
import { readString } from '@runner/flow';
import { nodeStyles } from '@runner/nodes/styles';
import { defineNode } from '@runner/nodes/registry';
import { t } from '@runner/i18n';

declare module '@runner/jobs' {
  interface JobsByType {
    choreography: ChoreographyJob;
  }
}

type ChoreographyJob = {
  type: 'choreography';
  node: FlowNode;
  topParticipant: string;
  bottomParticipant: string;
  initiator: string;
};

function ParticipantRow({ name, initiates }: { name: string; initiates: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-medium text-ink-strong">{name}</span>
      {initiates && <span className="text-xs text-ink-faint">{t('initiates')}</span>}
    </div>
  );
}

function Choreography({ job, complete }: NodeProps<ChoreographyJob>) {
  const title = readString(job.node, 'name') || 'Interaction';
  const documentation = documentationOf(job.node.element) || '';

  return (
    <NodePanel>
      <h2 className={nodeStyles.title}>{title}</h2>
      <div className="flex flex-col gap-2" data-testid="choreography-participants">
        <ParticipantRow name={job.topParticipant} initiates={job.initiator !== 'bottom'} />
        <ParticipantRow name={job.bottomParticipant} initiates={job.initiator === 'bottom'} />
      </div>
      {documentation && <div className={nodeStyles.body}>{documentation}</div>}
      <div className={nodeStyles.actions}>
        <button type="button" className={nodeStyles.primaryButton} onClick={() => complete()}>
          {t('Continue')}</button>
      </div>
    </NodePanel>
  );
}

export const nodes = [defineNode({
  type: 'choreography',
  match: { bpmnType: BPMN.ChoreographyTask },
  toJob: (node) => {
    const { top, bottom, initiator } = bandsOf(node.model, node.element);
    return { type: 'choreography', node, topParticipant: top, bottomParticipant: bottom, initiator };
  },
  Component: Choreography,
})];
