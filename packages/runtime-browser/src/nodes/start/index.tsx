import { useEffect, useState } from 'react';
import { readString, type FlowNode } from '@runner/flow';
import type { NodeProps } from '@runner/nodes/types';
import { NodePanel } from '@runner/nodes/NodePanel';
import { nodeStyles } from '@runner/nodes/styles';
import { defineNode } from '@runner/nodes/registry';
import { BPMN } from '@core/constants';
import { t } from '@runner/i18n';

declare module '@runner/jobs' {
  interface JobsByType {
    start: StartJob;
  }
}

type StartJob = {
  type: 'start';
  node: FlowNode;
  consentFormUri?: string;
  studyName?: string;
};

/** The consent form as read: its text, a PDF's address for the browser's own viewer, or why it is not there. */
type Form = { text: string } | { pdf: string } | { error: string };

function Start({ job, session, log, complete, abort }: NodeProps<StartJob>) {
  const [form, setForm] = useState<Form | null>(null);
  const title = job.studyName || 'Study';

  useEffect(() => {
    if (!job.consentFormUri) return;
    let cancelled = false;
    let pdf: string | undefined;
    fetch(job.consentFormUri)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.blob();
      })
      .then(async (blob) => {
        // A PDF is known by its first bytes, whatever type the server gives it; anything else reads as text.
        const isPdf = await blob.slice(0, 5).text() === '%PDF-';
        const text = isPdf ? '' : await blob.text();
        if (cancelled) return;
        if (!isPdf) setForm({ text });
        else setForm({ pdf: (pdf = URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'))) });
      })
      .catch((err) => {
        if (!cancelled) {
          setForm({ error: 'The consent form could not be loaded. Please contact the researcher before you continue.' });
          log('error', `Could not fetch consentFormUri '${job.consentFormUri}': ${err.message}`);
        }
      });
    return () => {
      cancelled = true;
      if (pdf) URL.revokeObjectURL(pdf);
    };
  }, [job.consentFormUri, log]);

  if (!job.consentFormUri) {
    return (
      <NodePanel>
        <h2 className={nodeStyles.title}>{title}</h2>
        <p className={nodeStyles.subtitle}>{t('Thank you for taking part. Press Begin when you are ready.')}</p>
        <div className={nodeStyles.actions}>
          <button type="button" className={nodeStyles.primaryButton} onClick={() => complete()}>
            {t('Begin')}</button>
        </div>
      </NodePanel>
    );
  }

  return (
    <NodePanel>
      <h2 className={nodeStyles.title}>{title}</h2>
      <p className={nodeStyles.subtitle}>{t('Informed consent')}</p>
      {form && 'error' in form ? (
        <p className={nodeStyles.body} role="alert">{form.error}</p>
      ) : (
        <>
          {form && 'pdf' in form
            ? <iframe src={form.pdf} title={t('Consent form')} className={nodeStyles.consentFrame} />
            : <div className={nodeStyles.consentBox}>{form?.text ?? t('Loading the consent form...')}</div>}
          <p className={nodeStyles.subtitle}>
            {t('Please read the form above, then choose whether to take part.')}</p>
        </>
      )}
      <div className={nodeStyles.actions}>
        <button
          type="button"
          className={nodeStyles.secondaryButton}
          onClick={() => {
            log('skip', 'Participant declined consent.');
            abort('consent-declined');
          }}
        >
          {t('Decline')}</button>
        <button
          type="button"
          className={nodeStyles.primaryButton}
          // Only a form that was read can be agreed to.
          disabled={!form || 'error' in form}
          onClick={() => {
            session.setVariable('start.consentGiven', true);
            complete();
          }}
        >
          {t('I consent')}</button>
      </div>
    </NodePanel>
  );
}

export const nodes = [defineNode({
  type: 'start',
  match: { bpmnType: BPMN.StartEvent },
  toJob: (node) => ({
    type: 'start',
    node,
    consentFormUri: readString(node, 'consentFormUri'),
    studyName: readString(node, 'name'),
  }),
  Component: Start,
})];
