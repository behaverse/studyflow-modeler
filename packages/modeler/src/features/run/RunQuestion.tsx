import { useEffect, useRef } from 'react';
import { useModeler } from '@modeler/app/useModeler';
import { ProblemRows } from '@modeler/app/composer/ProblemRows';
import { dismissRunQuestion, recheckRunQuestion, startRun, useRunQuestion } from '@modeler/features/run/run';
import { composer as s } from '@modeler/app/composer/styles';
import { run as r } from '@modeler/features/run/styles';
import { t } from '@modeler/app/i18n';

/**
 * Run's question, over the composer's right end, whichever face it shows: the checklist, then Cancel or Run anyway.
 * A fix reads the checks again, so a plan fixed in the card can run from it. It goes on a press outside it or on Esc,
 * which it takes, so the selection stays.
 */
export function RunQuestion() {
  const modeler = useModeler();
  const issues = useRunQuestion();
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!issues) return undefined;
    const onDown = (e: PointerEvent) => { if (!card.current?.contains(e.target as Node)) dismissRunQuestion(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      dismissRunQuestion();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [issues]);

  if (!issues) return null;
  const ready = issues.length === 0;
  return (
    <div ref={card} className={r.card} role="dialog" aria-label={t('Before you run')} data-testid="run-problems">
      <div className={s.problemsHeader}>{ready ? t('Ready to run') : t('Before you run')}</div>
      <ProblemRows issues={issues} onPick={dismissRunQuestion} onFixed={() => recheckRunQuestion(modeler)} />
      <div className={r.footer}>
        <button type="button" className={r.cancel} onClick={dismissRunQuestion}>{t('Cancel')}</button>
        <button type="button" className={r.runAnyway} onClick={() => { void startRun(modeler); }}>{ready ? t('Run') : t('Run anyway')}</button>
      </div>
    </div>
  );
}
