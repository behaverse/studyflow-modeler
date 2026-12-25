import { useEffect, useMemo, useState } from 'react';
import { readString, type FlowNode } from '@runner/flow';
import type { NodeProps } from '@runner/nodes/types';
import { NodePanel } from '@runner/nodes/NodePanel';
import { nodeStyles } from '@runner/nodes/styles';
import { defineNode } from '@runner/nodes/registry';
import {
  readCompletionCodeType,
  resolveCompletionCode,
  substituteCompletionCode,
  type CompletionCodeType,
} from '@runner/nodes/end/completionCode';
import { BPMN } from '@core/constants';
import { closingWords, downloadLabel, isKept } from '@runner/answers';
import { t } from '@runner/i18n';

declare module '@runner/jobs' {
  interface JobsByType {
    end: EndJob;
  }
}

const REDIRECT_TIMEOUT = 5;  // seconds

type EndJob = {
  type: 'end';
  node: FlowNode;
  redirectTo?: string;
  completionCodeType: CompletionCodeType;
  completionCode?: string;
};

function End({ job, session, answers, download, log, complete }: NodeProps<EndJob>) {
  const code = useMemo(
    () => resolveCompletionCode(job.completionCodeType, job.completionCode, window.location.search),
    [job.completionCodeType, job.completionCode],
  );
  const redirectUrl = useMemo(
    () => (job.redirectTo ? substituteCompletionCode(job.redirectTo, code) : null),
    [job.redirectTo, code],
  );

  const [countdown, setCountdown] = useState(REDIRECT_TIMEOUT);
  const kept = isKept(answers);
  // Leaving the page loses the answers too, so the redirect waits until they are kept.
  const leaving = kept && !!redirectUrl;
  const label = downloadLabel(answers);

  useEffect(() => {
    if (code) {
      log('info', `Completion code: ${code}`);
      session.setVariable('end.completionCode', code);
    }
    if (redirectUrl) log('info', `Will redirect to: ${redirectUrl}`);
    // Done at once, so the run ends; the screen stays up for the participant.
    complete();
    // Each is fixed for the node's mount: the runner keys a node by its job and hands it stable callbacks.
  }, [code, redirectUrl, session, log, complete]);

  useEffect(() => {
    if (!leaving) return;
    if (countdown <= 0) {
      window.location.href = redirectUrl;
      return;
    }
    const timerId = window.setTimeout(() => setCountdown((current) => current - 1), 1000);
    return () => window.clearTimeout(timerId);
  }, [countdown, leaving, redirectUrl]);

  return (
    <NodePanel>
      <h2 className={nodeStyles.title}>{t('Study complete')}</h2>
      <p className={nodeStyles.subtitle} role="status">
        {t('Thank you for participating.')}{(!kept || (!code && !redirectUrl)) && <>{' '}{closingWords(answers)}</>}
      </p>

      {code && (
        <div className={nodeStyles.completionBox}>
          <div className={nodeStyles.completionLabel}>{t('Your completion code')}</div>
          <div className={nodeStyles.completionCode}>{code}</div>
          <p className={nodeStyles.subtitle}>
            {t('Copy this code back into the page that sent you here. You need it to be credited.')}</p>
        </div>
      )}

      {leaving && (
        <div className={nodeStyles.redirectInfo}>
          {t('We will send you back in {seconds}s to {url}', { seconds: countdown, url: <span className="break-all">{redirectUrl}</span> })}
        </div>
      )}

      {(label || leaving) && (
        <div className={nodeStyles.actions}>
          {label && (
            <button type="button" className={kept ? nodeStyles.secondaryButton : nodeStyles.primaryButton} onClick={download}>
              {label}</button>
          )}
          {leaving && (
            <button
              type="button"
              className={nodeStyles.primaryButton}
              // It shows up where the download was pressed: a double click there must not leave the page.
              disabled={countdown === REDIRECT_TIMEOUT}
              onClick={() => { window.location.href = redirectUrl; }}
            >
              {t('Go to Website')}</button>
          )}
        </div>
      )}
    </NodePanel>
  );
}

export const nodes = [defineNode({
  type: 'end',
  match: { bpmnType: BPMN.EndEvent },
  toJob: (node) => ({
    type: 'end',
    node,
    redirectTo: readString(node, 'redirectTo'),
    completionCodeType: readCompletionCodeType(node),
    completionCode: readString(node, 'completionCode'),
  }),
  Component: End,
})];
