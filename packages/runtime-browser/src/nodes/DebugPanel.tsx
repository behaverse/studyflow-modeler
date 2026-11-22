import type { DebugCard } from '@runner/debug';
import { NodePanel } from '@runner/nodes/NodePanel';
import { nodeStyles } from '@runner/nodes/styles';
import { t } from '@runner/i18n';

/** The stand-in debug shows where a task or questionnaire would have run. */
export function DebugPanel({ card, onContinue }: { card: DebugCard; onContinue: () => void }) {
  const entries = Object.entries(card.details);
  return (
    <NodePanel>
      <span className={nodeStyles.subtitle}>{t('would run · {kind}', { kind: card.kind })}</span>
      <h2 className={nodeStyles.title}>{card.name}</h2>
      {entries.length > 0 && (
        <dl className="text-sm text-ink-secondary grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {entries.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-ink-faint">{key}</dt>
              <dd className="font-mono break-all">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className={nodeStyles.actions}>
        <button type="button" className={nodeStyles.primaryButton} onClick={onContinue}>
          {t('Continue')}</button>
      </div>
    </NodePanel>
  );
}
